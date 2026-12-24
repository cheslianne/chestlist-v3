import type { RequestListener } from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { loadServerConfig, type ServerConfig } from './config.ts';
import { createSupabaseTokenVerifier, type TokenVerifier } from './middleware/authJwt.ts';
import {
  InMemoryNotesStore,
  SupabaseNotesStore,
  type NotesSecurityStore,
} from './services/notesStore.ts';
import { InMemoryLifeStore, SupabaseLifeStore, type LifeStore } from './services/lifeStore.ts';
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
import {
  InMemoryReminderStore,
  SupabaseReminderStore,
  type ReminderStore,
} from './services/reminderStore.ts';
import { createWebPushSender, type PushSender } from './services/pushSender.ts';
import type { UsageStore } from './services/usageStore.ts';
import {
  InMemoryExtrasStore,
  SupabaseExtrasStore,
  type ExtrasStore,
} from './services/extrasStore.ts';
import {
  InMemoryPursuitsStore,
  SupabasePursuitsStore,
  type PursuitsStore,
} from './services/pursuitsStore.ts';
import {
  InMemoryCheckinStore,
  SupabaseCheckinStore,
  type CheckinStore,
} from './services/checkinStore.ts';
import {
  InMemoryFinanceStore,
  SupabaseFinanceStore,
  type FinanceStore,
} from './services/financeStore.ts';
import type { CalendarFeedFetcher } from './services/calendarFeed.ts';
import {
  liveGoogleCalendarClient,
  type GoogleCalendarApiClient,
} from './services/googleCalendarApi.ts';
import { createHonoApp, type DatabaseReadinessCheck, type HonoAppType } from './hono/app.ts';
import type { HuaweiScreenshotExtractor } from './hono/routes/energyCycle.ts';
import type { BookCatalog } from './services/bookSearch.ts';
import type { ReceiptReader } from './services/receiptReader.ts';
import type { HuaweiCloudClient } from './hono/routes/huawei.ts';
import type { IntervalsClient } from './hono/routes/intervals.ts';
import type { PasswordVerifier } from './hono/routes/notes.ts';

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
  pursuitsStore?: PursuitsStore;
  bookCatalog?: BookCatalog;
  reminderStore?: ReminderStore;
  pushSender?: PushSender;
  /** For tests: the reminders clock. */
  remindersNow?: () => Date;
  huaweiScreenshotExtractor?: HuaweiScreenshotExtractor;
  receiptReader?: ReceiptReader;
  huaweiCloudClient?: HuaweiCloudClient;
  intervalsClient?: IntervalsClient;
  verifyToken?: TokenVerifier;
  verifyPassword?: PasswordVerifier;
  checkDatabase?: DatabaseReadinessCheck;
  enableRateLimits?: boolean;
  enforceAiAuth?: boolean;
  /** Per-account daily AI counters (ADR-059). */
  usageStore?: UsageStore;
  aiDailyLimit?: number;
  nowFn?: () => number;
}

export function createApp(options: CreateAppOptions = {}): {
  /** Node HTTP RequestListener adapter for Supertest and Node `http.createServer`. */
  app: RequestListener;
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

  const notesStore: NotesSecurityStore =
    options.notesStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseNotesStore(config)
      : new InMemoryNotesStore(config.diaryEncryptionKey));

  // One-time catch-up: encrypt diary rows saved before encryption covered them (SECURITY.md P0).
  // Runs in the background; logs a count only, never text.
  if (notesStore instanceof SupabaseNotesStore && config.diaryEncryptionKey && !options.notesStore) {
    void notesStore
      .encryptLegacyDiaryRows()
      .then((n) => {
        if (n > 0) console.info(`[Chestlist] Encrypted ${n} older diary row(s).`);
      })
      .catch(() => console.warn('[Chestlist] Older diary rows could not be encrypted yet; will retry next start.'));
  }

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

  const pushSender: PushSender = options.pushSender ?? createWebPushSender(reminderStore, config);

  const extrasStore: ExtrasStore =
    options.extrasStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseExtrasStore(config)
      : new InMemoryExtrasStore());

  const pursuitsStore: PursuitsStore =
    options.pursuitsStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabasePursuitsStore(config)
      : new InMemoryPursuitsStore());

  const financeStore: FinanceStore =
    options.financeStore ??
    (config.supabaseUrl && (config.supabaseAnonKey || config.supabaseServiceRoleKey)
      ? new SupabaseFinanceStore(config)
      : new InMemoryFinanceStore());

  const verifyToken = options.verifyToken ?? createSupabaseTokenVerifier(config);

  const honoApp = createHonoApp({
    config,
    financeStore,
    notesStore,
    bookshelfStore,
    phaseFStore,
    extrasStore,
    pursuitsStore,
    bookCatalog: options.bookCatalog,
    reminderStore,
    pushSender,
    checkinStore,
    lifeStore,
    growthStore,
    verifyToken,
    verifyPassword: options.verifyPassword,
    checkDatabase: options.checkDatabase,
    calendarFeedFetcher: options.calendarFeedFetcher,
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
    huaweiScreenshotExtractor: options.huaweiScreenshotExtractor,
    receiptReader: options.receiptReader,
    huaweiCloudClient: options.huaweiCloudClient,
    intervalsClient: options.intervalsClient,
    remindersNow: options.remindersNow,
    nowFn: options.nowFn,
    enableRateLimits: options.enableRateLimits,
    enforceAiAuth: options.enforceAiAuth,
    usageStore: options.usageStore,
    aiDailyLimit: options.aiDailyLimit,
  });

  const app = getRequestListener(honoApp.fetch);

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
