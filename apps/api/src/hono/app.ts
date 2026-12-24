import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ServerConfig } from '../config.ts';
import type { TokenVerifier } from '../middleware/authJwt.ts';
import { buildOpenApiSpec } from '../routes/openapi.ts';
import type { BookshelfStore } from '../services/bookshelfStore.ts';
import type { CalendarFeedFetcher, GoogleCalendarApiDeps } from '../services/calendarFeed.ts';
import type { CheckinStore } from '../services/checkinStore.ts';
import type { ExtrasStore } from '../services/extrasStore.ts';
import type { PursuitsStore } from '../services/pursuitsStore.ts';
import { createHonoPursuitsRouter } from './routes/pursuits.ts';
import type { FinanceStore } from '../services/financeStore.ts';
import type { GrowthStore } from '../services/growthStore.ts';
import type { LifeStore } from '../services/lifeStore.ts';
import type { NotesSecurityStore } from '../services/notesStore.ts';
import type { PhaseFStore } from '../services/phaseFStore.ts';
import type { PushSender } from '../services/pushSender.ts';
import type { ReminderStore } from '../services/reminderStore.ts';
import {
  createAdaptiveBodyLimitMiddleware,
  createHonoAuthMiddleware,
  createNormalizeEmptyJsonMiddleware,
} from './middleware.ts';
import { createBookCatalog, createHardcover, createOpenLibrary, type BookCatalog } from '../services/bookSearch.ts';
import { AI_DAILY_LIMIT_PER_ACCOUNT, createAiDailyQuota, createHonoRateLimiters } from './rateLimit.ts';
import { InMemoryUsageStore, SupabaseUsageStore, type UsageStore } from '../services/usageStore.ts';
import { getManilaDateString } from '@chestlist/domain/dates';
import { createHonoAiRouter } from './routes/ai.ts';
import { createHonoBookshelfRouter } from './routes/bookshelf.ts';
import { createHonoCheckinsRouter } from './routes/checkins.ts';
import { createHonoCompanionRouter } from './routes/companion.ts';
import { createHonoCompassRouter } from './routes/compass.ts';
import {
  createHonoEnergyCycleRouter,
  type HuaweiScreenshotExtractor,
} from './routes/energyCycle.ts';
import {
  createDefaultReceiptReader,
  isReceiptReaderConfigured,
  type ReceiptReader,
} from '../services/receiptReader.ts';
import { createHonoExtrasRouter } from './routes/extras.ts';
import { createHonoFinancesRouter } from './routes/finances.ts';
import { createHonoHabitsRouter } from './routes/habits.ts';
import { createHonoHuaweiRouter, type HuaweiCloudClient } from './routes/huawei.ts';
import { createHonoIntervalsRouter, type IntervalsClient } from './routes/intervals.ts';
import { createHonoNotesRouter, type PasswordVerifier } from './routes/notes.ts';
import { createHonoPlannerRouter } from './routes/planner.ts';
import { createHonoRemindersRouter } from './routes/reminders.ts';
import { createHonoSpotifyAuthRouter } from './routes/spotifyAuth.ts';
import { createHonoSecurityMiddleware, SCALAR_DOCS_CSP } from './security.ts';

export type DatabaseReadinessCheck = () => Promise<boolean>;

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface CreateHonoAppOptions {
  config: ServerConfig;
  financeStore: FinanceStore;
  notesStore: NotesSecurityStore;
  bookshelfStore: BookshelfStore;
  phaseFStore: PhaseFStore;
  extrasStore: ExtrasStore;
  pursuitsStore: PursuitsStore;
  /** Book search and descriptions (ADR-065); injected in tests, Open Library otherwise. */
  bookCatalog?: BookCatalog;
  reminderStore: ReminderStore;
  pushSender: PushSender;
  checkinStore: CheckinStore;
  lifeStore: LifeStore;
  growthStore: GrowthStore;
  verifyToken: TokenVerifier;
  verifyPassword?: PasswordVerifier;
  checkDatabase?: DatabaseReadinessCheck;
  calendarFeedFetcher?: CalendarFeedFetcher;
  googleCalendarApi?: GoogleCalendarApiDeps | null;
  huaweiScreenshotExtractor?: HuaweiScreenshotExtractor;
  /** Grocery receipt reader (ADR-063); injected in tests. */
  receiptReader?: ReceiptReader;
  huaweiCloudClient?: HuaweiCloudClient;
  intervalsClient?: IntervalsClient;
  remindersNow?: () => Date;
  nowFn?: () => number;
  enableRateLimits?: boolean;
  enforceAiAuth?: boolean;
  /** Per-account daily AI counters (ADR-059); defaults to Supabase when configured. */
  usageStore?: UsageStore;
  /** Override the daily AI limit per account (tests). */
  aiDailyLimit?: number;
}

function createDefaultDatabaseCheck(config: ServerConfig): DatabaseReadinessCheck {
  return async () => {
    const apiKey = config.supabaseServiceRoleKey || config.supabaseAnonKey;
    if (!config.supabaseUrl || !apiKey) {
      return false;
    }

    try {
      const baseUrl = config.supabaseUrl.replace(/\/+$/, '');
      const response = await fetch(`${baseUrl}/rest/v1/categories?select=id&limit=1`, {
        method: 'GET',
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(4000),
      });
      return response.ok;
    } catch {
      return false;
    }
  };
}

const SCALAR_DOCS_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Chestlist API Reference</title>
    <style>
      body { margin: 0; background: #F4ECE8; color: #2B211E; font-family: system-ui, sans-serif; }
      header { padding: 14px 20px; border-bottom: 1px solid rgba(43,33,30,0.12); background: #FAF7F5; display: flex; justify-content: space-between; align-items: center; }
      header a { color: #A54E35; font-weight: 700; text-decoration: none; }
    </style>
  </head>
  <body>
    <header>
      <strong>Chestlist OpenAPI 3.1 Reference (Hono + Zod)</strong>
      <a href="/api/openapi.json">Raw openapi.json</a>
    </header>
    <script id="api-reference" data-url="/api/openapi.json"></script>
    <script
      src="https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.89.0/dist/browser/standalone.js"
      integrity="sha384-xe2T/vWpnA8/GyHv6E94/qAF/Ajwj9UzVI2Q5fRon0voFzu5RRIIc+3+XDsFp5zB"
      crossorigin="anonymous"
    ></script>
  </body>
</html>`;

export function createHonoApp(options: CreateHonoAppOptions) {
  const {
    config,
    financeStore,
    notesStore,
    bookshelfStore,
    phaseFStore,
    extrasStore,
    pursuitsStore,
    reminderStore,
    pushSender,
    checkinStore,
    lifeStore,
    growthStore,
    verifyToken,
    verifyPassword,
    remindersNow,
    nowFn,
  } = options;
  const verifyDb = options.checkDatabase ?? createDefaultDatabaseCheck(config);
  const openApiSpec = buildOpenApiSpec();

  const { apiLimiter, aiLimiter, pinLimiter } = createHonoRateLimiters(
    options.enableRateLimits ?? config.nodeEnv !== 'test',
    config.isProd,
    config.trustProxy
  );

  const devDemoEnabled = !config.isProd && process.env.VITE_ENABLE_DEMO_MODE === 'true';
  const shouldProtectAi =
    options.enforceAiAuth ??
    (config.isProd || (!devDemoEnabled && Boolean(config.supabaseUrl && config.supabaseAnonKey)));

  const usageStore: UsageStore =
    options.usageStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseUsageStore(config)
      : new InMemoryUsageStore());
  const aiQuota = createAiDailyQuota(
    usageStore,
    options.aiDailyLimit ?? AI_DAILY_LIMIT_PER_ACCOUNT,
    () => getManilaDateString()
  );

  const spotifyAuthRouter = createHonoSpotifyAuthRouter(config);
  const financesRouter = createHonoFinancesRouter({ store: financeStore, verifyToken });
  const companionRouter = createHonoCompanionRouter({ store: phaseFStore, verifyToken });
  const extrasRouter = createHonoExtrasRouter({ store: extrasStore, verifyToken });
  const pursuitsRouter = createHonoPursuitsRouter({
    store: pursuitsStore,
    verifyToken,
    bookCatalog:
      options.bookCatalog ??
      createBookCatalog(
        createOpenLibrary({ appUrl: config.appUrl }),
        config.hardcoverApiToken ? createHardcover({ token: config.hardcoverApiToken, appUrl: config.appUrl }) : null
      ),
  });
  const remindersRouter = createHonoRemindersRouter({
    store: reminderStore,
    sender: pushSender,
    checkinStore,
    lifeStore,
    phaseFStore,
    verifyToken,
    now: remindersNow,
  });
  const habitsRouter = createHonoHabitsRouter({ growthStore, lifeStore, verifyToken });
  const compassRouter = createHonoCompassRouter({ growthStore, verifyToken });
  const checkinsRouter = createHonoCheckinsRouter({
    checkinStore,
    lifeStore,
    phaseFStore,
    growthStore,
    verifyToken,
  });
  const notesRouter = createHonoNotesRouter({
    config,
    store: notesStore,
    verifyToken,
    pinLimiter,
    verifyPassword,
    nowFn,
  });
  const bookshelfRouter = createHonoBookshelfRouter({ store: bookshelfStore, verifyToken });
  const energyCycleRouter = createHonoEnergyCycleRouter({
    config,
    store: lifeStore,
    verifyToken,
    aiLimiter,
    aiQuota,
    huaweiScreenshotExtractor: options.huaweiScreenshotExtractor,
    rewardStore: phaseFStore,
    checkinStore,
  });
  const huaweiRouter = createHonoHuaweiRouter({
    config,
    phaseFStore,
    lifeStore,
    verifyToken,
    huaweiClient: options.huaweiCloudClient,
  });
  const intervalsRouter = createHonoIntervalsRouter({
    config,
    lifeStore,
    verifyToken,
    client: options.intervalsClient,
  });
  const plannerRouter = createHonoPlannerRouter({
    store: lifeStore,
    verifyToken,
    calendarFetcher: options.calendarFeedFetcher,
    googleCalendarApi: options.googleCalendarApi,
    oauthStateSecret: config.healthTokenEncryptionKey,
    appUrl: config.appUrl,
    receiptReader:
      options.receiptReader ??
      (isReceiptReaderConfigured(config) ? createDefaultReceiptReader(config) : null),
    aiLimiter,
    aiQuota,
  });
  const aiRouter = createHonoAiRouter({
    config,
    aiLimiter,
    authGuard: shouldProtectAi ? createHonoAuthMiddleware(verifyToken) : undefined,
    aiQuota,
  });

  const app = new Hono({ strict: false })
    .use('*', createHonoSecurityMiddleware(config))
    // Spotify PKCE OAuth bridge runs before general API rate limiting so handoff polling never exhausts quota
    .route('/', spotifyAuthRouter)
    .use('/api/*', apiLimiter)
    .use('/api/*', createAdaptiveBodyLimitMiddleware())
    .use('/api/*', createNormalizeEmptyJsonMiddleware())
    .get('/api/health', (c) => {
      return c.json({
        ok: true,
        runtime: 'hono',
        geminiConfigured: Boolean(config.geminiApiKey),
        supabaseServerConfigured: Boolean(config.supabaseUrl && config.supabaseServiceRoleKey),
        huaweiOAuthConfigured: Boolean(config.huaweiClientId && config.huaweiClientSecret),
        model: config.geminiPrimaryModel,
        fallbackModel: config.geminiSecondaryModel,
      });
    })
    .get('/api/health/ready', async (c) => {
      const supabaseConfigured = Boolean(
        config.supabaseUrl && (config.supabaseServiceRoleKey || config.supabaseAnonKey)
      );
      const diaryEncryptionConfigured = Boolean(config.diaryEncryptionKey);

      let databaseStatus: 'ok' | 'unreachable' | 'in-memory' = 'in-memory';
      if (supabaseConfigured) {
        const reachable = await verifyDb();
        databaseStatus = reachable ? 'ok' : 'unreachable';
      } else if (config.isProd) {
        databaseStatus = 'unreachable';
      }

      const ready =
        databaseStatus !== 'unreachable' && (!config.isProd || diaryEncryptionConfigured);

      return c.json(
        {
          ok: ready,
          status: ready ? ('ready' as const) : ('degraded' as const),
          environment: config.nodeEnv,
          checks: {
            database: databaseStatus,
            diaryEncryption: diaryEncryptionConfigured
              ? ('configured' as const)
              : ('missing' as const),
            geminiAi: config.geminiApiKey ? ('configured' as const) : ('fallback' as const),
          },
          timestamp: new Date().toISOString(),
        },
        ready ? 200 : 503
      );
    })
    .get('/api/openapi.json', (c) => {
      c.header('Cache-Control', 'public, max-age=300');
      return c.json(openApiSpec);
    })
    .get('/api/docs', (c) => {
      c.header('Content-Security-Policy', SCALAR_DOCS_CSP);
      return c.html(SCALAR_DOCS_HTML);
    })
    .route('/api/v1/finances', financesRouter)
    .route('/api/v1/companion', companionRouter)
    .route('/api/v1/reminders', remindersRouter)
    .route('/api/v1/habits', habitsRouter)
    .route('/api/v1/checkins', checkinsRouter)
    .route('/api/v1/notes', notesRouter)
    .route('/api/v1/bookshelf', bookshelfRouter)
    .route('/api/v1/energy-cycle', energyCycleRouter)
    .route('/api/v1/integrations/huawei', huaweiRouter)
    .route('/api/v1/integrations/intervals', intervalsRouter)
    .route('/api/v1/ai', aiRouter)
    .route('/api/v1', extrasRouter)
    .route('/api/v1', pursuitsRouter)
    .route('/api/v1', compassRouter)
    .route('/api/v1', plannerRouter)
    // Backwards-compatible legacy mount for /api/categorize-expense, /api/analyze-note, /api/recommend-songs, etc.
    .route('/api', aiRouter);

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        {
          data: null,
          error: {
            code: err.code,
            message: err.message,
            ...(err.details ? { details: err.details } : {}),
          },
        },
        err.status as 400 | 401 | 403 | 404 | 409 | 422 | 423 | 429 | 500 | 502 | 503
      );
    }

    if (err instanceof HTTPException) {
      const status = err.status;
      return c.json(
        {
          data: null,
          error: {
            code: status === 400 ? 'INVALID_JSON' : 'REQUEST_ERROR',
            message: err.message || 'Invalid request.',
          },
        },
        status
      );
    }

    // Never log raw secrets, PINs, or diary prose
    console.error('[Chestlist][ServerError]', {
      status: 500,
      name: err instanceof Error ? err.name : 'UnknownError',
    });

    return c.json(
      {
        data: null,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Something went wrong on our end. Please try again.',
        },
      },
      500
    );
  });

  return app;
}

export type HonoAppType = ReturnType<typeof createHonoApp>;
