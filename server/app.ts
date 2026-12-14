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
import { createSpotifyAuthRouter } from './routes/spotifyAuth.ts';

export interface CreateAppOptions {
  /** Google Calendar iCal downloader (tests inject a fake; defaults to calendar.google.com). */
  calendarFeedFetcher?: CalendarFeedFetcher;
  /** Google Calendar API client (injected in tests; live client otherwise). */
  googleCalendarClient?: GoogleCalendarApiClient;
  config?: ServerConfig;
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
  enableRateLimits?: boolean;
  enforceAiAuth?: boolean;
  nowFn?: () => number;
}

export function createApp(options: CreateAppOptions = {}): {
  app: Express;
  config: ServerConfig;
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

  // Enforce strict 64kb JSON limit everywhere except dedicated upload routes (Huawei screenshot/JSON 5mb, .ics 1.5mb, bookshelf photo 1.5mb)
  const standardJsonParser = express.json({ limit: '64kb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.path === '/api/v1/energy-cycle/import-huawei-screenshot' ||
      req.path === '/api/v1/energy-cycle/import-huawei-json' ||
      req.path === '/api/v1/planner/import-ics' ||
      req.path === '/api/v1/bookshelf/photos'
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

  const verifyToken = options.verifyToken ?? createSupabaseTokenVerifier(config);
  const authJwt = createAuthJwtMiddleware(verifyToken);

  // Mount Spotify PKCE OAuth bridge before general API rate limiter so popup handoff polling never exhausts API quota
  app.use(createSpotifyAuthRouter(config));

  app.use('/api', apiLimiter);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(config.geminiApiKey),
      supabaseServerConfigured: Boolean(config.supabaseUrl && config.supabaseServiceRoleKey),
      huaweiOAuthConfigured: Boolean(config.huaweiClientId && config.huaweiClientSecret),
      model: config.geminiPrimaryModel,
      fallbackModel: config.geminiSecondaryModel,
    });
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

  return { app, config, notesStore, lifeStore, growthStore, bookshelfStore, phaseFStore };
}

