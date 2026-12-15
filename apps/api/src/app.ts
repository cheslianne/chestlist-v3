import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { loadServerConfig, type ServerConfig } from './config.ts';
import { applySecurityMiddleware } from './middleware/securityHeaders.ts';
import { createRateLimiters } from './middleware/rateLimit.ts';
import {
  createAuthJwtMiddleware,
  createSupabaseTokenVerifier,
  type TokenVerifier,
} from './middleware/authJwt.ts';
import { errorHandler } from './middleware/errorHandler.ts';
import {
  InMemoryNotesStore,
  SupabaseNotesStore,
  type NotesSecurityStore,
} from './services/notesStore.ts';
import {
  InMemoryLifeStore,
  SupabaseLifeStore,
  type LifeStore,
} from './services/lifeStore.ts';
import {
  InMemoryGrowthStore,
  SupabaseGrowthStore,
  type GrowthStore,
} from './services/growthStore.ts';
import {
  InMemoryBookshelfStore,
  SupabaseBookshelfStore,
  type BookshelfStore,
} from './services/bookshelfStore.ts';
import {
  InMemoryPhaseFStore,
  SupabasePhaseFStore,
  type PhaseFStore,
} from './services/phaseFStore.ts';
import { createNotesRouter, type PasswordVerifier } from './routes/notes.ts';
import { createAiRouter } from './routes/ai.ts';
import {
  createEnergyCycleRouter,
  type HuaweiScreenshotExtractor,
} from './routes/energyCycle.ts';
import { createPlannerRouter } from './routes/planner.ts';
import type { CalendarFeedFetcher } from './services/calendarFeed.ts';
import {
  liveGoogleCalendarClient,
  type GoogleCalendarApiClient,
} from './services/googleCalendarApi.ts';
import { createHabitsRouter } from './routes/habits.ts';
import { createCompassRouter } from './routes/compass.ts';
import { createBookshelfRouter } from './routes/bookshelf.ts';
import { createHuaweiRouter, type HuaweiCloudClient } from './routes/huawei.ts';
import { createCompanionRouter } from './routes/companion.ts';
import { createCheckinsRouter } from './routes/checkins.ts';
import { createExtrasRouter } from './routes/extras.ts';
import { createRemindersRouter } from './routes/reminders.ts';
import {
  InMemoryReminderStore,
  SupabaseReminderStore,
  type ReminderStore,
} from './services/reminderStore.ts';
import { createWebPushSender, type PushSender } from './services/pushSender.ts';
import { InMemoryExtrasStore, SupabaseExtrasStore, type ExtrasStore } from './services/extrasStore.ts';
import {
  InMemoryCheckinStore,
  SupabaseCheckinStore,
  type CheckinStore,
} from './services/checkinStore.ts';
import { getRequestListener } from '@hono/node-server';
import { createSpotifyAuthRouter } from './routes/spotifyAuth.ts';
import type { DatabaseReadinessCheck } from './routes/health.ts';
import { createHonoApp, type HonoAppType } from './hono/app.ts';
import {
  InMemoryFinanceStore,
  SupabaseFinanceStore,
  type FinanceStore,
} from './services/financeStore.ts';

export interface CreateAppOptions {
  /** Google Calendar iCal downloader (tests inject a fake; defaults to calendar.google.com). */
  calendarFeedFetcher?: CalendarFeedFetcher;
  /** Google Calendar API client (injected in tests; live client otherwise). */
  googleCalendarClient?: GoogleCalendarApiClient;
  config?: ServerConfig;
  financeStore?: FinanceStore;
  notesStore?: NotesSecurityStore;
  lifeStore?: LifeStore;
  growthStore?: GrowthStore;
  bookshelfStore?: BookshelfStore;
  phaseFStore?: PhaseFStore;
  checkinStore?: CheckinStore;
  extrasStore?: ExtrasStore;
  reminderStore?: ReminderStore;
  pushSender?: PushSender;
  /** For tests: the reminders clock. */
  remindersNow?: () => Date;
  huaweiScreenshotExtractor?: HuaweiScreenshotExtractor;
  huaweiCloudClient?: HuaweiCloudClient;
  verifyToken?: TokenVerifier;
  verifyPassword?: PasswordVerifier;
  checkDatabase?: DatabaseReadinessCheck;
  enableRateLimits?: boolean;
  enforceAiAuth?: boolean;
  nowFn?: () => number;
}

export function createApp(options: CreateAppOptions = {}): {
  app: Express;
  honoApp: HonoAppType;
  config: ServerConfig;
  financeStore: FinanceStore;
  notesStore: NotesSecurityStore;
  lifeStore: LifeStore;
  growthStore: GrowthStore;
  bookshelfStore: BookshelfStore;
  phaseFStore: PhaseFStore;
} {
  const config = options.config ?? loadServerConfig();
  const app = express();
  // Render sits in front as one proxy hop; without this every visitor looks like the same IP
  // and the rate limiter logs ERR_ERL_UNEXPECTED_X_FORWARDED_FOR on each request.
  app.set('trust proxy', 1);

  applySecurityMiddleware(app, config);

  // Enforce strict 64kb JSON limit everywhere except dedicated upload routes and Hono-owned routes
  // (Hono reads the raw request stream directly through @hono/zod-validator).
  const standardJsonParser = express.json({ limit: '64kb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.path === '/api/v1/energy-cycle/import-huawei-screenshot' ||
      req.path === '/api/v1/energy-cycle/import-huawei-json' ||
      req.path === '/api/v1/planner/import-ics' ||
      req.path === '/api/v1/bookshelf/photos' ||
      req.path.startsWith('/api/v1/finances')
    ) {
      next();
      return;
    }
    standardJsonParser(req, res, next);
  });
  app.use(cookieParser());

  const { apiLimiter, aiLimiter, pinLimiter } = createRateLimiters(
    options.enableRateLimits ?? config.nodeEnv !== 'test',
    config.isProd
  );

  const notesStore: NotesSecurityStore =
    options.notesStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseNotesStore(config)
      : new InMemoryNotesStore(config.diaryEncryptionKey));

  const lifeStore: LifeStore =
    options.lifeStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseLifeStore(config)
      : new InMemoryLifeStore(config.diaryEncryptionKey));

  const growthStore: GrowthStore =
    options.growthStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseGrowthStore(config)
      : new InMemoryGrowthStore());

  const bookshelfStore: BookshelfStore =
    options.bookshelfStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseBookshelfStore(config)
      : new InMemoryBookshelfStore());

  const phaseFStore: PhaseFStore =
    options.phaseFStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabasePhaseFStore(config)
      : new InMemoryPhaseFStore(config.healthTokenEncryptionKey));

  const checkinStore: CheckinStore =
    options.checkinStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseCheckinStore(config)
      : new InMemoryCheckinStore());

  const reminderStore: ReminderStore =
    options.reminderStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseReminderStore(config)
      : new InMemoryReminderStore());
  const pushSender: PushSender =
    options.pushSender ?? createWebPushSender(reminderStore, config);
  const extrasStore: ExtrasStore =
    options.extrasStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseExtrasStore(config)
      : new InMemoryExtrasStore());

  const financeStore: FinanceStore =
    options.financeStore ??
    (config.supabaseUrl && (config.supabaseAnonKey || config.supabaseServiceRoleKey)
      ? new SupabaseFinanceStore(config)
      : new InMemoryFinanceStore());

  const verifyToken = options.verifyToken ?? createSupabaseTokenVerifier(config);
  const authJwt = createAuthJwtMiddleware(verifyToken);

  const honoApp = createHonoApp({
    config,
    financeStore,
    verifyToken,
    checkDatabase: options.checkDatabase,
  });
  const honoHandler = getRequestListener(honoApp.fetch);

  // Mount Spotify PKCE OAuth bridge before general API rate limiter so popup handoff polling never exhausts API quota
  app.use(createSpotifyAuthRouter(config));

  app.use('/api', apiLimiter);

  // Route Hono-owned endpoints (Health, Readiness, OpenAPI 3.1, Scalar Docs, & typed /api/v1/finances RPC)
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.path === '/api/health' ||
      req.path === '/api/health/ready' ||
      req.path === '/api/openapi.json' ||
      req.path === '/api/docs' ||
      req.path === '/api/v1/finances' ||
      req.path.startsWith('/api/v1/finances/')
    ) {
      if (req.path === '/api/docs') {
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; font-src 'self' data: https://cdn.jsdelivr.net; connect-src 'self'; img-src 'self' data: https:;"
        );
      }
      void Promise.resolve(honoHandler(req, res)).catch(next);
      return;
    }
    next();
  });

  // Require JWT on AI endpoints in production or whenever Supabase auth is configured (allow local Dev Demo Mode when explicitly enabled)
  const devDemoEnabled = !config.isProd && process.env.VITE_ENABLE_DEMO_MODE === 'true';
  const shouldProtectAi =
    options.enforceAiAuth ??
    (config.isProd || (!devDemoEnabled && Boolean(config.supabaseUrl && config.supabaseAnonKey)));

  const aiRouter = createAiRouter({
    config,
    aiLimiter,
    authGuard: shouldProtectAi ? authJwt : undefined,
  });

  app.use('/api', aiRouter);
  app.use('/api/v1/ai', aiRouter);

  app.use(
    '/api/v1/notes',
    createNotesRouter({
      config,
      store: notesStore,
      authJwt,
      pinLimiter,
      verifyPassword: options.verifyPassword,
      nowFn: options.nowFn,
    })
  );

  app.use(
    '/api/v1/energy-cycle',
    createEnergyCycleRouter({
      config,
      store: lifeStore,
      authJwt,
      aiLimiter,
      huaweiScreenshotExtractor: options.huaweiScreenshotExtractor,
      rewardStore: phaseFStore,
      checkinStore,
    })
  );

  app.use(
    '/api/v1/habits',
    createHabitsRouter({
      growthStore,
      lifeStore,
      authJwt,
    })
  );

  app.use(
    '/api/v1/bookshelf',
    createBookshelfRouter({
      store: bookshelfStore,
      authJwt,
    })
  );

  app.use(
    '/api/v1/integrations/huawei',
    createHuaweiRouter({
      config,
      phaseFStore,
      lifeStore,
      authJwt,
      huaweiClient: options.huaweiCloudClient,
    })
  );

  app.use(
    '/api/v1/companion',
    createCompanionRouter({
      store: phaseFStore,
      authJwt,
    })
  );

  // Daily check-ins + year grids (ADR-030)
  app.use(
    '/api/v1/checkins',
    createCheckinsRouter({ checkinStore, lifeStore, phaseFStore, growthStore, authJwt })
  );

  // Push reminders (ADR-039)
  app.use(
    '/api/v1',
    createRemindersRouter({
      store: reminderStore,
      sender: pushSender,
      checkinStore,
      lifeStore,
      phaseFStore,
      authJwt,
      now: options.remindersNow,
    })
  );

  // Achievements + cravings vs buys (ADR-031)
  app.use('/api/v1', createExtrasRouter({ store: extrasStore, authJwt }));

  app.use(
    '/api/v1',
    createCompassRouter({
      growthStore,
      authJwt,
    })
  );

  app.use(
    '/api/v1',
    createPlannerRouter({
      store: lifeStore,
      authJwt,
      calendarFetcher: options.calendarFeedFetcher,
      googleCalendarApi:
        config.googleCalendarClientId && config.googleCalendarClientSecret
          ? {
              client: options.googleCalendarClient ?? liveGoogleCalendarClient,
              credentials: {
                clientId: config.googleCalendarClientId,
                clientSecret: config.googleCalendarClientSecret,
                redirectUri: config.googleCalendarRedirectUri,
              },
            }
          : null,
      oauthStateSecret: config.healthTokenEncryptionKey,
      appUrl: config.appUrl,
    })
  );

  app.use(errorHandler);

  return {
    app,
    honoApp,
    config,
    financeStore,
    notesStore,
    lifeStore,
    growthStore,
    bookshelfStore,
    phaseFStore,
  };
}

