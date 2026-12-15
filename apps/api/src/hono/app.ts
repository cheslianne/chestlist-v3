import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ServerConfig } from '../config.ts';
import type { TokenVerifier } from '../middleware/authJwt.ts';
import { buildOpenApiSpec } from '../routes/openapi.ts';
import type { CheckinStore } from '../services/checkinStore.ts';
import type { ExtrasStore } from '../services/extrasStore.ts';
import type { FinanceStore } from '../services/financeStore.ts';
import type { GrowthStore } from '../services/growthStore.ts';
import type { LifeStore } from '../services/lifeStore.ts';
import type { PhaseFStore } from '../services/phaseFStore.ts';
import type { PushSender } from '../services/pushSender.ts';
import type { ReminderStore } from '../services/reminderStore.ts';
import { createJsonBodyLimitMiddleware, createNormalizeEmptyJsonMiddleware } from './middleware.ts';
import { createHonoCheckinsRouter } from './routes/checkins.ts';
import { createHonoCompanionRouter } from './routes/companion.ts';
import { createHonoCompassRouter } from './routes/compass.ts';
import { createHonoExtrasRouter } from './routes/extras.ts';
import { createHonoFinancesRouter } from './routes/finances.ts';
import { createHonoHabitsRouter } from './routes/habits.ts';
import { createHonoRemindersRouter } from './routes/reminders.ts';

export type DatabaseReadinessCheck = () => Promise<boolean>;

export interface CreateHonoAppOptions {
  config: ServerConfig;
  financeStore: FinanceStore;
  phaseFStore: PhaseFStore;
  extrasStore: ExtrasStore;
  reminderStore: ReminderStore;
  pushSender: PushSender;
  checkinStore: CheckinStore;
  lifeStore: LifeStore;
  growthStore: GrowthStore;
  verifyToken: TokenVerifier;
  checkDatabase?: DatabaseReadinessCheck;
  remindersNow?: () => Date;
}

const HONO_EXACT_PATHS = new Set([
  '/api/health',
  '/api/health/ready',
  '/api/openapi.json',
  '/api/docs',
]);

const HONO_V1_PREFIXES = [
  '/api/v1/finances',
  '/api/v1/companion',
  '/api/v1/reminders',
  '/api/v1/habits',
  '/api/v1/checkins',
  '/api/v1/achievements',
  '/api/v1/cravings',
  '/api/v1/letters',
  '/api/v1/compass',
  '/api/v1/vision',
] as const;

/**
 * Single source of truth for routing requests to Hono v4 and bypassing Express's
 * JSON body parser so Hono owns stream parsing, body limits, and Zod validation.
 */
export function isHonoOwnedPath(reqPath: string): boolean {
  if (HONO_EXACT_PATHS.has(reqPath)) return true;
  return HONO_V1_PREFIXES.some((prefix) => reqPath === prefix || reqPath.startsWith(`${prefix}/`));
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
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`;

export function createHonoApp(options: CreateHonoAppOptions) {
  const {
    config,
    financeStore,
    phaseFStore,
    extrasStore,
    reminderStore,
    pushSender,
    checkinStore,
    lifeStore,
    growthStore,
    verifyToken,
    remindersNow,
  } = options;
  const verifyDb = options.checkDatabase ?? createDefaultDatabaseCheck(config);
  const openApiSpec = buildOpenApiSpec();

  const financesRouter = createHonoFinancesRouter({ store: financeStore, verifyToken });
  const companionRouter = createHonoCompanionRouter({ store: phaseFStore, verifyToken });
  const extrasRouter = createHonoExtrasRouter({ store: extrasStore, verifyToken });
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

  const app = new Hono({ strict: false })
    .use('/api/v1/*', createJsonBodyLimitMiddleware(64 * 1024))
    .use('/api/v1/*', createNormalizeEmptyJsonMiddleware())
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
      return c.html(SCALAR_DOCS_HTML);
    })
    .route('/api/v1/finances', financesRouter)
    .route('/api/v1/companion', companionRouter)
    .route('/api/v1/reminders', remindersRouter)
    .route('/api/v1/habits', habitsRouter)
    .route('/api/v1/checkins', checkinsRouter)
    .route('/api/v1', extrasRouter)
    .route('/api/v1', compassRouter);

  app.onError((err, c) => {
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
    console.error('[Chestlist][HonoError]', {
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
