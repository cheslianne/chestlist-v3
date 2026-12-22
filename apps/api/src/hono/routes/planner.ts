import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { addCalendarDays, getManilaDateString, getManilaWeekBounds } from '@chestlist/domain/dates';
import { computePersonalPatternStats } from '@chestlist/domain/energy';
import { computePlannedVsActual, MAX_FOCUS_SESSION_SECONDS } from '@chestlist/domain/focus';
import {
  buildGoogleCalendarAuthUrl,
  GOOGLE_CALENDAR_SCOPES,
} from '@chestlist/domain/googleCalendar';
import { MAX_ICS_BYTES, parseIcsCalendar } from '@chestlist/domain/ics';
import {
  bucketTasksByPriority,
  buildWeeklyReviewSnapshot,
  categorizeSmartQueues,
  computeProjectProgress,
  detectUnaccomplishedWeekTasks,
  sortTimeBlocks,
} from '@chestlist/domain/planner';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import {
  CalendarFeedError,
  fetchAndParseFeed,
  fetchGoogleCalendarFeed,
  isCalendarFeedStale,
  normalizeGoogleIcalUrl,
  syncGoogleCalendar,
  toStatus,
  type CalendarFeedFetcher,
  type GoogleCalendarApiDeps,
} from '../../services/calendarFeed.ts';
import {
  fetchGoogleCalendarSnapshot,
  GOOGLE_RECONNECT_MESSAGE,
  GoogleCalendarApiError,
  GoogleCalendarAuthError,
} from '../../services/googleCalendarApi.ts';
import { ProjectGoalNotFoundError, type LifeStore } from '../../services/lifeStore.ts';
import type { ReceiptReader } from '../../services/receiptReader.ts';
import { detectVerifiedImageMime } from './energyCycle.ts';
import { signOAuthState, verifyOAuthState } from '../../services/oauthState.ts';
import { createHonoAuthMiddleware, readJsonBodySafe, type HonoAuthEnv } from '../middleware.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LIFE_AREAS = ['finances', 'career', 'growth', 'health', 'relationships', 'home'] as const;
const PRIORITIES = ['very_high', 'high', 'medium', 'low'] as const;
const STATUSES = ['not_started', 'in_progress', 'done'] as const;
const DISPOSITIONS = ['moved_next_week', 'inbox', 'archived'] as const;

const createProjectSchema = z.object({
  title: z.string().trim().min(1).max(140),
  lifeArea: z.enum(LIFE_AREAS).optional().default('growth'),
  color: z.string().trim().min(3).max(24).optional().default('#B85D43'),
  targetDate: z.string().regex(DATE_RE).nullable().optional().default(null),
  status: z.enum(['active', 'completed', 'archived']).optional().default('active'),
  goalId: z.string().uuid().nullable().optional().default(null),
});

const updateProjectSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  lifeArea: z.enum(LIFE_AREAS).optional(),
  color: z.string().trim().min(3).max(24).optional(),
  targetDate: z.string().regex(DATE_RE).nullable().optional(),
  status: z.enum(['active', 'completed', 'archived']).optional(),
  sortOrder: z.number().int().min(0).optional(),
  goalId: z.string().uuid().nullable().optional(),
});

const MAX_RECEIPT_BYTES = 3 * 1024 * 1024;
const receiptBodySchema = z.object({
  imageBase64: z.string().min(16).max(5_200_000),
});

const createTaskSchema = z.object({
  projectId: z.string().uuid().nullable().optional().default(null),
  title: z.string().trim().min(1).max(220),
  category: z.string().trim().min(1).max(40).optional().default('General'),
  priority: z.enum(PRIORITIES).optional().default('medium'),
  status: z.enum(STATUSES).optional().default('not_started'),
  isTopThree: z.boolean().optional().default(false),
  scheduledDate: z.string().regex(DATE_RE).nullable().optional().default(null),
  dueDate: z.string().regex(DATE_RE).nullable().optional().default(null),
  estimatedMinutes: z.number().int().min(5).max(720).nullable().optional().default(null),
});

const updateTaskSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1).max(220).optional(),
  category: z.string().trim().min(1).max(40).optional(),
  priority: z.enum(PRIORITIES).optional(),
  status: z.enum(STATUSES).optional(),
  isTopThree: z.boolean().optional(),
  scheduledDate: z.string().regex(DATE_RE).nullable().optional(),
  dueDate: z.string().regex(DATE_RE).nullable().optional(),
  estimatedMinutes: z.number().int().min(5).max(720).nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

const dailyPlanSchema = z.object({
  affirmation: z.string().max(280).optional(),
  hydrationTarget: z.number().int().min(1).max(20).optional(),
  hydrationCups: z.number().int().min(0).max(20).optional(),
  dailyNotes: z.string().max(4000).optional(),
  eodWin: z.string().max(400).optional(),
  eodGratitude: z.string().max(400).optional(),
  eodTomorrowPlan: z.string().max(500).optional(),
  topFocus: z.string().max(200).optional(),
});

const categoryNameSchema = z
  .string()
  .transform((v) => v.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1).max(40));
const ROUTINE_ICONS = ['sun', 'moon', 'star', 'heart', 'book', 'drop', 'leaf', 'cup'] as const;
const routineSchema = z.object({
  name: z.string().trim().min(1).max(40),
  icon: z.enum(ROUTINE_ICONS).default('sun'),
});
const routinePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    icon: z.enum(ROUTINE_ICONS).optional(),
  })
  .refine((v) => v.name !== undefined || v.icon !== undefined);
const routineItemSchema = z.object({ title: z.string().trim().min(1).max(80) });
// ADR-063: meals and groceries
const mealPlanSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slot: z.enum(['breakfast', 'lunch', 'merienda', 'dinner', 'midnight_snack']),
  title: z.string().trim().max(80),
});
const groceryCentavos = z.number().int().min(0).max(100_000_000);
const grocerySchema = z.object({
  name: z.string().trim().min(1).max(60),
  priceCentavos: groceryCentavos.default(0),
});
const groceryPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    priceCentavos: groceryCentavos.optional(),
    bought: z.boolean().optional(),
  })
  .refine((v) => v.name !== undefined || v.priceCentavos !== undefined || v.bought !== undefined);
const routineCheckSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  done: z.boolean(),
});

const categorySchema = z.object({
  name: categoryNameSchema,
  color: z.enum(['clay', 'sage', 'sky', 'butter', 'stone']).optional().default('stone'),
  lifeArea: z.enum(LIFE_AREAS).nullable().optional().default(null),
});
const categoryPatchSchema = z.object({
  name: categoryNameSchema.optional(),
  color: z.enum(['clay', 'sage', 'sky', 'butter', 'stone']).optional(),
  lifeArea: z.enum(LIFE_AREAS).nullable().optional(),
  isArchived: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

const createTimeBlockSchema = z
  .object({
    planDate: z.string().regex(DATE_RE),
    taskId: z.string().uuid().nullable().optional().default(null),
    title: z.string().trim().min(1).max(160),
    lifeArea: z.enum(LIFE_AREAS).nullable().optional().default(null),
    category: z.string().trim().min(1).max(40).nullable().optional().default(null),
    priority: z.enum(PRIORITIES).optional().default('medium'),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
    color: z.string().trim().min(3).max(24).optional().default('#B85D43'),
    source: z.enum(['manual', 'ics_import', 'ai_plan']).optional().default('manual'),
    isCompleted: z.boolean().optional().default(false),
  })
  .refine((b) => b.endMinute > b.startMinute, {
    message: 'End time must be after start time.',
  });

const updateTimeBlockSchema = z.object({
  planDate: z.string().regex(DATE_RE).optional(),
  taskId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1).max(160).optional(),
  lifeArea: z.enum(LIFE_AREAS).nullable().optional(),
  category: z.string().trim().min(1).max(40).nullable().optional(),
  priority: z.enum(PRIORITIES).optional(),
  startMinute: z.number().int().min(0).max(1439).optional(),
  endMinute: z.number().int().min(1).max(1440).optional(),
  color: z.string().trim().min(3).max(24).optional(),
  isCompleted: z.boolean().optional(),
});

const completeSundayResetSchema = z.object({
  weekDate: z.string().regex(DATE_RE).optional(),
  dispositions: z.record(z.string(), z.enum(DISPOSITIONS)).optional().default({}),
  nextWeekFocus: z.string().max(300).optional().default(''),
  reflectionNote: z.string().max(1500).optional().default(''),
  totalSpentCentavos: z.number().int().min(0).optional().default(0),
  closingBalanceCentavos: z.number().int().optional().default(0),
  habitCompletionPct: z.number().min(0).max(100).optional().default(0),
});

const createFocusSessionSchema = z.object({
  sessionDate: z.string().regex(DATE_RE).optional(),
  timeBlockId: z.string().uuid().nullable().optional().default(null),
  taskId: z.string().uuid().nullable().optional().default(null),
  label: z.string().trim().min(1).max(140).optional().default('Focus block'),
  category: z.enum(['studies', 'work', 'learning']).nullable().optional().default(null),
  durationSeconds: z.number().int().min(1).max(MAX_FOCUS_SESSION_SECONDS),
  startedAt: z.string().datetime().optional(),
  endedAt: z.string().datetime().optional(),
});

const importIcsSchema = z.object({
  icsContent: z.string().min(1),
  preview: z.boolean().optional().default(true),
  referenceDate: z.string().regex(DATE_RE).optional(),
  selectedUids: z.array(z.string().min(1).max(200)).max(150).optional(),
  color: z.string().trim().min(3).max(24).optional().default('#2C5E5A'),
});

/** How long the Planner waits for a stale Google Calendar refresh before using saved events. */
const CALENDAR_REFRESH_WAIT_MS = 5000;

const googleCalendarSchema = z.object({ url: z.string().trim().min(10).max(500) });

/** First day of the month containing `date`, minus a week; last day plus a week. */
function calendarWindow(date: string): { from: string; to: string } {
  const [y, m] = date.split('-').map(Number);
  const first = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { from: addCalendarDays(first, -7), to: addCalendarDays(last, 7) };
}

export function createHonoPlannerRouter(options: {
  store: LifeStore;
  verifyToken: TokenVerifier;
  /** Google Calendar feed downloader (injected in tests). */
  calendarFetcher?: CalendarFeedFetcher;
  /** Google sign-in for the Calendar API (ADR-029); null when not configured. */
  googleCalendarApi?: GoogleCalendarApiDeps | null;
  /** Secret that signs the OAuth state. */
  oauthStateSecret?: string;
  /** Where the browser returns after Google sign-in. */
  appUrl?: string;
  /** Reads a grocery receipt photo (ADR-063); null when no AI is configured. */
  receiptReader?: ReceiptReader | null;
  /** AI rate limit and per-account daily AI limit (ADR-059) for the receipt reader. */
  aiLimiter?: MiddlewareHandler;
  aiQuota?: MiddlewareHandler;
}) {
  const { store, verifyToken } = options;
  const receiptReader = options.receiptReader ?? null;
  const passThrough: MiddlewareHandler = async (_c, next) => next();
  const aiLimiter = options.aiLimiter ?? passThrough;
  const aiQuota = options.aiQuota ?? passThrough;
  const calendarFetcher = options.calendarFetcher ?? fetchGoogleCalendarFeed;
  const api = options.googleCalendarApi ?? null;
  const apiConfigured = Boolean(api && options.oauthStateSecret);
  const appUrl = (options.appUrl ?? '').replace(/\/+$/, '');
  const auth = createHonoAuthMiddleware(verifyToken);
  const status = (feed: Parameters<typeof toStatus>[0]) => toStatus(feed, apiConfigured);

  /** Saved Google events for the Planner, refreshed first when older than 30 minutes. */
  const loadGoogleCalendar = async (userId: string, date: string) => {
    let feed = await store.getCalendarFeed(userId).catch(() => null);
    if (feed && isCalendarFeedStale(feed)) {
      const refresh = syncGoogleCalendar(store, userId, calendarFetcher, api).catch(() => null);
      const timeout = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), CALENDAR_REFRESH_WAIT_MS)
      );
      if (await Promise.race([refresh, timeout])) {
        feed = (await store.getCalendarFeed(userId).catch(() => null)) ?? feed;
      }
    }
    const { from, to } = calendarWindow(date);
    return {
      googleCalendar: status(feed),
      googleEvents: (feed?.events ?? []).filter((e) => e.date >= from && e.date <= to),
    };
  };

  return (
    new Hono<HonoAuthEnv>()
      // Google Calendar via Google sign-in (Calendar API, read-only, ADR-029)
      .get('/planner/google-calendar/auth-url', auth, (c) => {
        if (!api || !options.oauthStateSecret) {
          return c.json(
            {
              data: null,
              error: {
                code: 'GOOGLE_CALENDAR_NOT_CONFIGURED',
                message: 'Google sign-in for Calendar is not set up on the server yet.',
              },
            },
            400
          );
        }
        const state = signOAuthState(
          c.get('auth').userId,
          'google_calendar',
          options.oauthStateSecret
        );
        return c.json(
          {
            data: {
              authUrl: buildGoogleCalendarAuthUrl({
                clientId: api.credentials.clientId,
                redirectUri: api.credentials.redirectUri,
                state,
              }),
            },
            error: null,
          },
          200
        );
      })
      // Google sends the browser here after sign-in. No JWT: the signed state identifies the user.
      .get('/integrations/google-calendar/callback', async (c) => {
        const back = (result: string) => c.redirect(`${appUrl}/?calendar=${result}`, 302);
        const code = c.req.query('code') ?? '';
        const state = c.req.query('state') ?? '';
        if (c.req.query('error') !== undefined) return back('cancelled');
        const userId =
          api && options.oauthStateSecret && code && state
            ? verifyOAuthState(state, 'google_calendar', options.oauthStateSecret)
            : null;
        if (!api || !userId) return back('expired');

        let refreshToken: string;
        try {
          const exchanged = await api.client.exchangeCode({ ...api.credentials, code });
          const granted = new Set(exchanged.scopes);
          if (exchanged.scopes.length && GOOGLE_CALENDAR_SCOPES.some((s) => !granted.has(s))) {
            await api.client.revoke?.(exchanged.refreshToken);
            return back('missing_access');
          }
          refreshToken = exchanged.refreshToken;
        } catch {
          return back('error');
        }

        const now = new Date().toISOString();
        try {
          const previous = await store.getCalendarFeed(userId).catch(() => null);
          if (previous?.provider === 'google_api' && previous.url !== refreshToken) {
            await api.client.revoke?.(previous.url);
          }
          let saved;
          try {
            const snapshot = await fetchGoogleCalendarSnapshot({
              client: api.client,
              credentials: api.credentials,
              refreshToken,
            });
            saved = {
              provider: 'google_api' as const,
              url: refreshToken,
              calendarName: snapshot.calendarName,
              calendars: snapshot.calendars,
              events: snapshot.events,
              lastSyncedAt: now,
              lastAttemptAt: now,
              lastError: null,
            };
          } catch (err) {
            // Signed in, but the first read failed: keep the connection, retry on next load.
            saved = {
              provider: 'google_api' as const,
              url: refreshToken,
              calendarName: null,
              calendars: [],
              events: [],
              lastSyncedAt: null,
              lastAttemptAt: now,
              lastError:
                err instanceof GoogleCalendarAuthError
                  ? GOOGLE_RECONNECT_MESSAGE
                  : err instanceof GoogleCalendarApiError
                    ? err.message
                    : 'Could not reach Google Calendar right now.',
            };
          }
          await store.saveCalendarFeed(userId, saved);
          return back('connected');
        } catch {
          return back('error');
        }
      })
      // Google Calendar (read-only iCal feed, ADR-028)
      .get('/planner/google-calendar', auth, async (c) => {
        try {
          return c.json(
            { data: status(await store.getCalendarFeed(c.get('auth').userId)), error: null },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'CALENDAR_STATUS_ERROR',
                message: 'Could not check Google Calendar right now.',
              },
            },
            500
          );
        }
      })
      .put('/planner/google-calendar', auth, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = googleCalendarSchema.safeParse(rawBody);
        const url = parsed.success ? normalizeGoogleIcalUrl(parsed.data.url) : null;
        if (!url) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_URL', message: new CalendarFeedError('INVALID_URL').message },
            },
            400
          );
        }
        try {
          // Check the link works before saving it.
          const feed = fetchAndParseFeed(await calendarFetcher(url));
          const now = new Date().toISOString();
          const userId = c.get('auth').userId;
          const previous = await store.getCalendarFeed(userId).catch(() => null);
          if (previous?.provider === 'google_api') await api?.client.revoke?.(previous.url);
          const saved = await store.saveCalendarFeed(userId, {
            provider: 'google_ical',
            url,
            calendarName: feed.calendarName,
            events: feed.events,
            lastSyncedAt: now,
            lastAttemptAt: now,
            lastError: null,
          });
          return c.json({ data: status(saved), error: null }, 200);
        } catch (err) {
          if (err instanceof CalendarFeedError) {
            return c.json({ data: null, error: { code: err.code, message: err.message } }, 400);
          }
          return c.json(
            {
              data: null,
              error: {
                code: 'CALENDAR_SAVE_ERROR',
                message: 'Could not connect Google Calendar right now.',
              },
            },
            500
          );
        }
      })
      .post('/planner/google-calendar/sync', auth, async (c) => {
        try {
          const result = await syncGoogleCalendar(
            store,
            c.get('auth').userId,
            calendarFetcher,
            api
          );
          return c.json({ data: result, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'CALENDAR_SYNC_ERROR',
                message: 'Could not refresh Google Calendar right now.',
              },
            },
            500
          );
        }
      })
      .delete('/planner/google-calendar', auth, async (c) => {
        try {
          const userId = c.get('auth').userId;
          const previous = await store.getCalendarFeed(userId).catch(() => null);
          await store.deleteCalendarFeed(userId);
          // Also tell Google to forget Chestlist's access (best effort).
          if (previous?.provider === 'google_api') await api?.client.revoke?.(previous.url);
          return c.json({ data: status(null), error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'CALENDAR_DISCONNECT_ERROR',
                message: 'Could not disconnect Google Calendar right now.',
              },
            },
            500
          );
        }
      })
      // ADR-063: meals (planned per day and slot) and the grocery list.
      .get('/planner/meals', auth, async (c) => {
        const raw = (c.req.query('date') ?? '').trim();
        const date = DATE_RE.test(raw) ? raw : getManilaDateString();
        const { weekStart, weekEnd } = getManilaWeekBounds(date);
        try {
          const userId = c.get('auth').userId;
          const [meals, groceries] = await Promise.all([
            store.listMealPlans(userId, weekStart, weekEnd),
            store.listGroceries(userId),
          ]);
          return c.json({ data: { weekStart, meals, groceries }, error: null }, 200);
        } catch {
          return c.json(
            { data: null, error: { code: 'MEALS_ERROR', message: 'Could not load your meals.' } },
            500
          );
        }
      })
      .put('/planner/meals', auth, async (c) => {
        const parsed = mealPlanSchema.safeParse(await readJsonBodySafe(c));
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'VALIDATION_ERROR',
                message: 'Pick a day and a meal, up to 80 characters.',
              },
            },
            400
          );
        }
        try {
          const { date, slot, title } = parsed.data;
          const meal = await store.setMealPlan(c.get('auth').userId, date, slot, title);
          return c.json({ data: { meal }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'MEAL_SAVE_ERROR', message: 'Could not save that meal.' },
            },
            500
          );
        }
      })
      .post('/planner/groceries', auth, async (c) => {
        const parsed = grocerySchema.safeParse(await readJsonBodySafe(c));
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'VALIDATION_ERROR',
                message: 'Give the item a name (up to 60 characters).',
              },
            },
            400
          );
        }
        try {
          const item = await store.addGrocery(c.get('auth').userId, parsed.data);
          return c.json({ data: { item }, error: null }, 201);
        } catch {
          return c.json(
            { data: null, error: { code: 'GROCERY_ERROR', message: 'Could not add that item.' } },
            500
          );
        }
      })
      .patch('/planner/groceries/:id', auth, async (c) => {
        const parsed = groceryPatchSchema.safeParse(await readJsonBodySafe(c));
        if (!parsed.success) {
          return c.json(
            { data: null, error: { code: 'VALIDATION_ERROR', message: 'Nothing to change.' } },
            400
          );
        }
        try {
          const item = await store.updateGrocery(
            c.get('auth').userId,
            c.req.param('id'),
            parsed.data
          );
          if (!item) {
            return c.json(
              { data: null, error: { code: 'NOT_FOUND', message: 'That item is gone.' } },
              404
            );
          }
          return c.json({ data: { item }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'GROCERY_ERROR', message: 'Could not update that item.' },
            },
            500
          );
        }
      })
      .delete('/planner/groceries/:id', auth, async (c) => {
        try {
          const ok = await store.deleteGrocery(c.get('auth').userId, c.req.param('id'));
          if (!ok) {
            return c.json(
              { data: null, error: { code: 'NOT_FOUND', message: 'That item is gone.' } },
              404
            );
          }
          return c.json({ data: { deleted: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'GROCERY_ERROR', message: 'Could not remove that item.' },
            },
            500
          );
        }
      })
      .post('/planner/groceries/clear-bought', auth, async (c) => {
        try {
          const cleared = await store.clearBoughtGroceries(c.get('auth').userId);
          return c.json({ data: { cleared }, error: null }, 200);
        } catch {
          return c.json(
            { data: null, error: { code: 'GROCERY_ERROR', message: 'Could not clear the list.' } },
            500
          );
        }
      })
      // ADR-063: read a grocery receipt photo into items and prices. In memory only, never stored;
      // nothing is logged here, she checks the list and logs it herself.
      .post('/planner/groceries/scan-receipt', auth, aiQuota, aiLimiter, async (c) => {
        const parsed = receiptBodySchema.safeParse(await readJsonBodySafe(c));
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_RECEIPT',
                message: 'Please choose a JPEG, PNG or WebP photo of the receipt, up to 3 MB.',
              },
            },
            400
          );
        }
        const raw = parsed.data.imageBase64.trim();
        const comma = raw.indexOf(',');
        const buf = Buffer.from(raw.startsWith('data:') && comma > 0 ? raw.slice(comma + 1) : raw, 'base64');
        if (buf.length < 16 || buf.length > MAX_RECEIPT_BYTES) {
          return c.json(
            {
              data: null,
              error: { code: 'RECEIPT_TOO_LARGE', message: 'Please use a photo smaller than 3 MB.' },
            },
            413
          );
        }
        const mime = detectVerifiedImageMime(buf);
        if (!mime) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_IMAGE_FORMAT',
                message: 'Only real JPEG, PNG or WebP photos can be read.',
              },
            },
            400
          );
        }
        if (!receiptReader) {
          return c.json(
            {
              data: null,
              error: {
                code: 'AI_UNAVAILABLE',
                message: 'The receipt reader is not connected right now. You can type the items in.',
              },
            },
            503
          );
        }
        try {
          const scan = await receiptReader(buf, mime);
          if (!scan) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'UNREADABLE_RECEIPT',
                  message:
                    'I could not read items from that photo. Try a flat, well-lit photo of the whole receipt.',
                },
              },
              422
            );
          }
          return c.json({ data: { scan }, error: null }, 200);
        } catch (err) {
          const missing = err instanceof Error && err.name === 'MissingApiKeyError';
          return c.json(
            {
              data: null,
              error: missing
                ? {
                    code: 'AI_UNAVAILABLE',
                    message: 'The receipt reader is not connected right now. You can type the items in.',
                  }
                : { code: 'RECEIPT_READ_ERROR', message: 'Could not read the receipt. Please try again.' },
            },
            missing ? 503 : 502
          );
        }
      })
      // ADR-056: routines (Morning, Night, or her own) with items ticked per day.
      .get('/planner/routines', auth, async (c) => {
        const raw = (c.req.query('date') ?? '').trim();
        const date = DATE_RE.test(raw) ? raw : getManilaDateString();
        try {
          const userId = c.get('auth').userId;
          let routines = await store.listRoutines(userId, date);
          if (routines.length === 0) routines = await store.seedRoutines(userId, date);
          return c.json({ data: { routines, date }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'ROUTINES_ERROR', message: 'Could not load your routines.' },
            },
            500
          );
        }
      })
      .post('/planner/routines', auth, async (c) => {
        const parsed = routineSchema.safeParse(await readJsonBodySafe(c));
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'VALIDATION_ERROR',
                message: 'Give the routine a name (up to 40 characters).',
              },
            },
            400
          );
        }
        try {
          const routine = await store.createRoutine(c.get('auth').userId, parsed.data);
          return c.json({ data: { routine }, error: null }, 201);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'ROUTINE_CREATE_ERROR', message: 'Could not add the routine.' },
            },
            500
          );
        }
      })
      .patch('/planner/routines/:id', auth, async (c) => {
        const parsed = routinePatchSchema.safeParse(await readJsonBodySafe(c));
        if (!parsed.success) {
          return c.json(
            { data: null, error: { code: 'VALIDATION_ERROR', message: 'Check the routine name.' } },
            400
          );
        }
        try {
          const ok = await store.updateRoutine(
            c.get('auth').userId,
            c.req.param('id'),
            parsed.data
          );
          if (!ok)
            return c.json(
              { data: null, error: { code: 'NOT_FOUND', message: 'Routine not found.' } },
              404
            );
          return c.json({ data: { ok: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'ROUTINE_UPDATE_ERROR', message: 'Could not update the routine.' },
            },
            500
          );
        }
      })
      .delete('/planner/routines/:id', auth, async (c) => {
        try {
          const ok = await store.deleteRoutine(c.get('auth').userId, c.req.param('id'));
          if (!ok)
            return c.json(
              { data: null, error: { code: 'NOT_FOUND', message: 'Routine not found.' } },
              404
            );
          return c.json({ data: { ok: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'ROUTINE_DELETE_ERROR', message: 'Could not delete the routine.' },
            },
            500
          );
        }
      })
      .post('/planner/routines/:id/items', auth, async (c) => {
        const parsed = routineItemSchema.safeParse(await readJsonBodySafe(c));
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: { code: 'VALIDATION_ERROR', message: 'Write the step (up to 80 characters).' },
            },
            400
          );
        }
        try {
          const ok = await store.addRoutineItem(
            c.get('auth').userId,
            c.req.param('id'),
            parsed.data.title
          );
          if (!ok)
            return c.json(
              { data: null, error: { code: 'NOT_FOUND', message: 'Routine not found.' } },
              404
            );
          return c.json({ data: { ok: true }, error: null }, 201);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'ROUTINE_ITEM_ERROR', message: 'Could not add the step.' },
            },
            500
          );
        }
      })
      .patch('/planner/routine-items/:id', auth, async (c) => {
        const parsed = routineItemSchema.safeParse(await readJsonBodySafe(c));
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: { code: 'VALIDATION_ERROR', message: 'Write the step (up to 80 characters).' },
            },
            400
          );
        }
        try {
          const ok = await store.updateRoutineItem(
            c.get('auth').userId,
            c.req.param('id'),
            parsed.data.title
          );
          if (!ok)
            return c.json(
              { data: null, error: { code: 'NOT_FOUND', message: 'Step not found.' } },
              404
            );
          return c.json({ data: { ok: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'ROUTINE_ITEM_ERROR', message: 'Could not update the step.' },
            },
            500
          );
        }
      })
      .delete('/planner/routine-items/:id', auth, async (c) => {
        try {
          const ok = await store.deleteRoutineItem(c.get('auth').userId, c.req.param('id'));
          if (!ok)
            return c.json(
              { data: null, error: { code: 'NOT_FOUND', message: 'Step not found.' } },
              404
            );
          return c.json({ data: { ok: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'ROUTINE_ITEM_ERROR', message: 'Could not delete the step.' },
            },
            500
          );
        }
      })
      .put('/planner/routine-items/:id/check', auth, async (c) => {
        const parsed = routineCheckSchema.safeParse(await readJsonBodySafe(c));
        if (!parsed.success) {
          return c.json(
            { data: null, error: { code: 'VALIDATION_ERROR', message: 'Pick a valid day.' } },
            400
          );
        }
        try {
          const ok = await store.setRoutineItemCheck(
            c.get('auth').userId,
            c.req.param('id'),
            parsed.data.date,
            parsed.data.done
          );
          if (!ok)
            return c.json(
              { data: null, error: { code: 'NOT_FOUND', message: 'Step not found.' } },
              404
            );
          return c.json({ data: { ok: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'ROUTINE_CHECK_ERROR', message: 'Could not save that tick.' },
            },
            500
          );
        }
      })
      // ADR-048: shared activity categories (tasks, habits, time blocks). Seeded on first read.
      .get('/planner/categories', auth, async (c) => {
        try {
          const userId = c.get('auth').userId;
          let categories = await store.listActivityCategories(userId);
          if (categories.length === 0) categories = await store.seedActivityCategories(userId);
          return c.json({ data: { categories }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'CATEGORIES_ERROR', message: 'Could not load categories.' },
            },
            500
          );
        }
      })
      .post('/planner/categories', auth, async (c) => {
        const parsed = categorySchema.safeParse(await readJsonBodySafe(c));
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'VALIDATION_ERROR',
                message: 'Give the category a name (up to 40 characters).',
              },
            },
            400
          );
        }
        try {
          const category = await store.createActivityCategory(c.get('auth').userId, {
            name: parsed.data.name,
            color: parsed.data.color,
            lifeArea: parsed.data.lifeArea,
          });
          return c.json({ data: { category }, error: null }, 201);
        } catch (err) {
          const duplicate = (err as { code?: string })?.code === '23505';
          return c.json(
            {
              data: null,
              error: duplicate
                ? {
                    code: 'CATEGORY_EXISTS',
                    message: 'You already have a category with that name.',
                  }
                : { code: 'CATEGORY_CREATE_ERROR', message: 'Could not add the category.' },
            },
            duplicate ? 409 : 500
          );
        }
      })
      .patch('/planner/categories/:id', auth, async (c) => {
        const parsed = categoryPatchSchema.safeParse(await readJsonBodySafe(c));
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: { code: 'VALIDATION_ERROR', message: 'Check the category name and colour.' },
            },
            400
          );
        }
        try {
          const category = await store.updateActivityCategory(
            c.get('auth').userId,
            c.req.param('id'),
            parsed.data
          );
          if (!category) {
            return c.json(
              { data: null, error: { code: 'NOT_FOUND', message: 'Category not found.' } },
              404
            );
          }
          return c.json({ data: { category }, error: null }, 200);
        } catch (err) {
          const duplicate = (err as { code?: string })?.code === '23505';
          return c.json(
            {
              data: null,
              error: duplicate
                ? {
                    code: 'CATEGORY_EXISTS',
                    message: 'You already have a category with that name.',
                  }
                : { code: 'CATEGORY_UPDATE_ERROR', message: 'Could not update the category.' },
            },
            duplicate ? 409 : 500
          );
        }
      })
      // 1. Planner Unified Dashboard
      .get('/planner/dashboard', auth, async (c) => {
        try {
          const userId = c.get('auth').userId;
          const rawDate = (c.req.query('date') ?? '').trim();
          const date = DATE_RE.test(rawDate) ? rawDate : getManilaDateString();
          const { weekStart, weekEnd, isSunday } = getManilaWeekBounds(date);

          // Month view shows Planner activities too, not only calendar events.
          const monthWindow = calendarWindow(date);
          const [
            dailyPlan,
            weekBlocks,
            monthBlocks,
            tasks,
            projects,
            thisWeekReview,
            focusSessions,
            calendar,
          ] = await Promise.all([
            store.getDailyPlan(userId, date),
            store.listTimeBlocks(userId, weekStart, weekEnd),
            store.listTimeBlocks(userId, monthWindow.from, monthWindow.to),
            store.listTasks(userId),
            store.listProjects(userId),
            store.getWeeklyReview(userId, weekStart),
            store.listFocusSessions(userId, date),
            loadGoogleCalendar(userId, date).catch(() => ({
              googleCalendar: status(null),
              googleEvents: [],
            })),
          ]);

          const todayBlocks = sortTimeBlocks(weekBlocks.filter((b) => b.planDate === date));
          const queues = categorizeSmartQueues(tasks, date);
          const priorityBuckets = bucketTasksByPriority(tasks);
          const projectsWithProgress = projects.map((project) => ({
            ...project,
            progress: computeProjectProgress(project, tasks, date),
          }));
          const plannedVsActual = computePlannedVsActual(date, todayBlocks, focusSessions);

          return c.json(
            {
              data: {
                date,
                weekStart,
                weekEnd,
                isSunday,
                sundayResetCompleted: thisWeekReview?.status === 'completed',
                dailyPlan,
                todayBlocks,
                weekBlocks,
                monthBlocks,
                tasks,
                queues,
                priorityBuckets,
                projects: projectsWithProgress,
                focusSessions,
                plannedVsActual,
                googleCalendar: calendar.googleCalendar,
                googleEvents: calendar.googleEvents,
              },
              error: null,
            },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'PLANNER_DASHBOARD_ERROR',
                message: 'Could not load Planner right now.',
              },
            },
            500
          );
        }
      })
      // 2. Daily Plan (Affirmation, Hydration, Notes, End-of-Day Reflection)
      .get('/planner/daily/:date', auth, async (c) => {
        const date = String(c.req.param('date') || '');
        if (!DATE_RE.test(date)) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_DATE', message: 'Please use a valid YYYY-MM-DD date.' },
            },
            400
          );
        }

        try {
          const userId = c.get('auth').userId;
          const [dailyPlan, timeBlocks] = await Promise.all([
            store.getDailyPlan(userId, date),
            store.listTimeBlocks(userId, date, date),
          ]);
          return c.json(
            { data: { dailyPlan, timeBlocks: sortTimeBlocks(timeBlocks) }, error: null },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'DAILY_PLAN_ERROR', message: 'Could not load your daily plan.' },
            },
            500
          );
        }
      })
      .put('/planner/daily/:date', auth, async (c) => {
        const date = String(c.req.param('date') || '');
        if (!DATE_RE.test(date)) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_DATE', message: 'Please use a valid YYYY-MM-DD date.' },
            },
            400
          );
        }

        const rawBody = await readJsonBodySafe(c);
        const parsed = dailyPlanSchema.safeParse(rawBody);
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_DAILY_PLAN',
                message: 'Please check your daily plan fields.',
              },
            },
            400
          );
        }

        try {
          const dailyPlan = await store.upsertDailyPlan(c.get('auth').userId, date, parsed.data);
          return c.json({ data: { dailyPlan }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'DAILY_PLAN_SAVE_ERROR', message: 'Could not save your daily plan.' },
            },
            500
          );
        }
      })
      // 3. Time Blocks CRUD
      .get('/planner/time-blocks', auth, async (c) => {
        const today = getManilaDateString();
        const qFrom = c.req.query('from') ?? '';
        const qTo = c.req.query('to') ?? '';
        const from = DATE_RE.test(qFrom) ? qFrom : today;
        const to = DATE_RE.test(qTo) ? qTo : addCalendarDays(from, 6);

        try {
          const blocks = await store.listTimeBlocks(c.get('auth').userId, from, to);
          return c.json({ data: { timeBlocks: blocks }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'TIME_BLOCKS_ERROR', message: 'Could not load time blocks.' },
            },
            500
          );
        }
      })
      .post('/planner/time-blocks', auth, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = createTimeBlockSchema.safeParse(rawBody);
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_TIME_BLOCK',
                message: parsed.error.issues[0]?.message || 'Please check the time block details.',
              },
            },
            400
          );
        }

        try {
          const block = await store.createTimeBlock(c.get('auth').userId, parsed.data);
          return c.json({ data: { timeBlock: block }, error: null }, 201);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'TIME_BLOCK_CREATE_ERROR', message: 'Could not add time block.' },
            },
            500
          );
        }
      })
      .patch('/planner/time-blocks/:id', auth, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = updateTimeBlockSchema.safeParse(rawBody);
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_TIME_BLOCK', message: 'Invalid time block update.' },
            },
            400
          );
        }

        if (
          parsed.data.startMinute !== undefined &&
          parsed.data.endMinute !== undefined &&
          parsed.data.endMinute <= parsed.data.startMinute
        ) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_TIME_RANGE', message: 'End time must be after start time.' },
            },
            400
          );
        }

        try {
          const updated = await store.updateTimeBlock(
            c.get('auth').userId,
            String(c.req.param('id') || ''),
            parsed.data
          );
          if (!updated) {
            return c.json(
              {
                data: null,
                error: { code: 'TIME_BLOCK_NOT_FOUND', message: 'Time block not found.' },
              },
              404
            );
          }
          return c.json({ data: { timeBlock: updated }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'TIME_BLOCK_UPDATE_ERROR', message: 'Could not update time block.' },
            },
            500
          );
        }
      })
      .delete('/planner/time-blocks/:id', auth, async (c) => {
        try {
          const deleted = await store.deleteTimeBlock(
            c.get('auth').userId,
            String(c.req.param('id') || '')
          );
          if (!deleted) {
            return c.json(
              {
                data: null,
                error: { code: 'TIME_BLOCK_NOT_FOUND', message: 'Time block not found.' },
              },
              404
            );
          }
          return c.json({ data: { deleted: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'TIME_BLOCK_DELETE_ERROR', message: 'Could not delete time block.' },
            },
            500
          );
        }
      })
      // 4. Tasks CRUD (Unlocked Planner Tasks & Smart Queues)
      .get('/tasks', auth, async (c) => {
        try {
          const today = getManilaDateString();
          const tasks = await store.listTasks(c.get('auth').userId);
          return c.json(
            {
              data: {
                tasks,
                queues: categorizeSmartQueues(tasks, today),
                priorityBuckets: bucketTasksByPriority(tasks),
              },
              error: null,
            },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'TASKS_FETCH_ERROR', message: 'Could not load your tasks.' },
            },
            500
          );
        }
      })
      .post('/tasks', auth, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = createTaskSchema.safeParse(rawBody);
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_TASK',
                message: parsed.error.issues[0]?.message || 'Please enter a task title.',
              },
            },
            400
          );
        }

        try {
          const taskStatus = parsed.data.status;
          const task = await store.createTask(c.get('auth').userId, {
            ...parsed.data,
            wasStartedBefore: taskStatus === 'in_progress' || taskStatus === 'done',
            completedAt: taskStatus === 'done' ? new Date().toISOString() : null,
            deferredFromWeek: null,
          });
          return c.json({ data: { task }, error: null }, 201);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'TASK_CREATE_ERROR', message: 'Could not add task.' },
            },
            500
          );
        }
      })
      .patch('/tasks/:id', auth, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = updateTaskSchema.safeParse(rawBody);
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_TASK_UPDATE', message: 'Invalid task update.' },
            },
            400
          );
        }

        try {
          const patch: Parameters<LifeStore['updateTask']>[2] = { ...parsed.data };
          if (parsed.data.status === 'done') {
            patch.completedAt = new Date().toISOString();
            patch.wasStartedBefore = true;
          } else if (parsed.data.status === 'in_progress') {
            patch.completedAt = null;
            patch.wasStartedBefore = true;
          } else if (parsed.data.status === 'not_started') {
            patch.completedAt = null;
          }

          const task = await store.updateTask(
            c.get('auth').userId,
            String(c.req.param('id') || ''),
            patch
          );
          if (!task) {
            return c.json(
              {
                data: null,
                error: { code: 'TASK_NOT_FOUND', message: 'Task not found.' },
              },
              404
            );
          }
          return c.json({ data: { task }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'TASK_UPDATE_ERROR', message: 'Could not update task.' },
            },
            500
          );
        }
      })
      .delete('/tasks/:id', auth, async (c) => {
        try {
          const deleted = await store.deleteTask(
            c.get('auth').userId,
            String(c.req.param('id') || '')
          );
          if (!deleted) {
            return c.json(
              {
                data: null,
                error: { code: 'TASK_NOT_FOUND', message: 'Task not found.' },
              },
              404
            );
          }
          return c.json({ data: { deleted: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'TASK_DELETE_ERROR', message: 'Could not delete task.' },
            },
            500
          );
        }
      })
      // 5. Projects CRUD
      .get('/projects', auth, async (c) => {
        try {
          const today = getManilaDateString();
          const userId = c.get('auth').userId;
          const [projects, tasks] = await Promise.all([
            store.listProjects(userId),
            store.listTasks(userId),
          ]);
          return c.json(
            {
              data: {
                projects: projects.map((project) => ({
                  ...project,
                  progress: computeProjectProgress(project, tasks, today),
                })),
              },
              error: null,
            },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'PROJECTS_FETCH_ERROR', message: 'Could not load projects.' },
            },
            500
          );
        }
      })
      .post('/projects', auth, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = createProjectSchema.safeParse(rawBody);
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_PROJECT', message: 'Please enter a valid project name.' },
            },
            400
          );
        }

        try {
          const project = await store.createProject(c.get('auth').userId, parsed.data);
          return c.json({ data: { project }, error: null }, 201);
        } catch (err) {
          if (err instanceof ProjectGoalNotFoundError) {
            return c.json(
              {
                data: null,
                error: { code: 'INVALID_PROJECT_GOAL', message: 'That goal was not found.' },
              },
              400
            );
          }
          return c.json(
            {
              data: null,
              error: { code: 'PROJECT_CREATE_ERROR', message: 'Could not create project.' },
            },
            500
          );
        }
      })
      .patch('/projects/:id', auth, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = updateProjectSchema.safeParse(rawBody);
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_PROJECT_UPDATE', message: 'Invalid project update.' },
            },
            400
          );
        }

        try {
          const project = await store.updateProject(
            c.get('auth').userId,
            String(c.req.param('id') || ''),
            parsed.data
          );
          if (!project) {
            return c.json(
              {
                data: null,
                error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' },
              },
              404
            );
          }
          return c.json({ data: { project }, error: null }, 200);
        } catch (err) {
          if (err instanceof ProjectGoalNotFoundError) {
            return c.json(
              {
                data: null,
                error: { code: 'INVALID_PROJECT_GOAL', message: 'That goal was not found.' },
              },
              400
            );
          }
          return c.json(
            {
              data: null,
              error: { code: 'PROJECT_UPDATE_ERROR', message: 'Could not update project.' },
            },
            500
          );
        }
      })
      .delete('/projects/:id', auth, async (c) => {
        try {
          const deleted = await store.deleteProject(
            c.get('auth').userId,
            String(c.req.param('id') || '')
          );
          if (!deleted) {
            return c.json(
              {
                data: null,
                error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' },
              },
              404
            );
          }
          return c.json({ data: { deleted: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'PROJECT_DELETE_ERROR', message: 'Could not delete project.' },
            },
            500
          );
        }
      })
      // 6. Sunday Reset & Immutable Unaccomplished History (R-38, R-39, ADR-014)
      .get('/reviews/sunday-reset', auth, async (c) => {
        try {
          const userId = c.get('auth').userId;
          const rawWeek = (c.req.query('week') ?? '').trim();
          const referenceDate = DATE_RE.test(rawWeek) ? rawWeek : getManilaDateString();
          const { weekStart, weekEnd, isSunday } = getManilaWeekBounds(referenceDate);
          const nextWeekStart = addCalendarDays(weekEnd, 1);

          const [tasks, energyLogs, existingReview] = await Promise.all([
            store.listTasks(userId),
            store.listDailyEnergyLogs(userId, weekStart, weekEnd),
            store.getWeeklyReview(userId, weekStart),
          ]);

          const { completedInWeek, unaccomplishedInWeek } = detectUnaccomplishedWeekTasks(
            tasks,
            weekStart,
            weekEnd
          );
          const energyStats = computePersonalPatternStats(energyLogs);

          return c.json(
            {
              data: {
                weekStart,
                resetDate: weekEnd,
                nextWeekStart,
                isSunday,
                completedTasks: completedInWeek,
                unaccomplishedTasks: unaccomplishedInWeek,
                energySummary: {
                  daysTracked: energyStats.daysTracked,
                  avgSleepMinutes: energyStats.avgSleepMinutes,
                  topMood: energyStats.topMood,
                },
                existingReview,
                financeTimingNote:
                  'Your weekly budget stays open through Sunday 11:59 PM Manila time — evening expenses still count toward this week.',
              },
              error: null,
            },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'SUNDAY_RESET_LOAD_ERROR',
                message: 'Could not prepare your Sunday Reset.',
              },
            },
            500
          );
        }
      })
      .post('/reviews/sunday-reset/complete', auth, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = completeSundayResetSchema.safeParse(rawBody ?? {});
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_SUNDAY_RESET',
                message: 'Please check your Sunday Reset choices and try again.',
              },
            },
            400
          );
        }

        try {
          const userId = c.get('auth').userId;
          const referenceDate = parsed.data.weekDate || getManilaDateString();
          const { weekStart, weekEnd } = getManilaWeekBounds(referenceDate);

          const [tasks, energyLogs] = await Promise.all([
            store.listTasks(userId),
            store.listDailyEnergyLogs(userId, weekStart, weekEnd),
          ]);

          const { completedInWeek, unaccomplishedInWeek } = detectUnaccomplishedWeekTasks(
            tasks,
            weekStart,
            weekEnd
          );

          const snapshot = buildWeeklyReviewSnapshot({
            referenceDate,
            completedCount: completedInWeek.length,
            unaccomplishedTasks: unaccomplishedInWeek,
            dispositions: parsed.data.dispositions,
          });

          const energyStats = computePersonalPatternStats(energyLogs);

          // Apply each user-chosen disposition to the tasks
          let updatedTasksCount = 0;
          for (const item of snapshot.unaccomplishedItems) {
            if (item.disposition === 'moved_next_week') {
              await store.updateTask(userId, item.taskId, {
                scheduledDate: snapshot.nextWeekStart,
                deferredFromWeek: snapshot.weekStart,
                isTopThree: false,
              });
              updatedTasksCount += 1;
            } else if (item.disposition === 'inbox') {
              await store.updateTask(userId, item.taskId, {
                scheduledDate: null,
                deferredFromWeek: snapshot.weekStart,
                isTopThree: false,
              });
              updatedTasksCount += 1;
            } else if (item.disposition === 'archived') {
              await store.deleteTask(userId, item.taskId);
              updatedTasksCount += 1;
            }
          }

          // Persist immutable snapshot in weekly_reviews (R-39)
          const review = await store.upsertWeeklyReview(userId, {
            weekStart: snapshot.weekStart,
            resetDate: snapshot.resetDate,
            status: 'completed',
            tasksCompletedCount: snapshot.tasksCompletedCount,
            tasksUnaccomplishedCount: snapshot.tasksUnaccomplishedCount,
            unaccomplishedItems: snapshot.unaccomplishedItems,
            habitCompletionPct: parsed.data.habitCompletionPct,
            avgSleepMinutes: energyStats.avgSleepMinutes,
            topMood: energyStats.topMood,
            totalSpentCentavos: parsed.data.totalSpentCentavos,
            closingBalanceCentavos: parsed.data.closingBalanceCentavos,
            nextWeekFocus: parsed.data.nextWeekFocus.trim(),
            reflectionNote: parsed.data.reflectionNote.trim(),
            completedAt: new Date().toISOString(),
          });

          return c.json(
            {
              data: {
                review,
                updatedTasksCount,
                nextWeekStart: snapshot.nextWeekStart,
              },
              error: null,
            },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'SUNDAY_RESET_SAVE_ERROR',
                message: 'Could not save your Sunday Reset right now.',
              },
            },
            500
          );
        }
      })
      .get('/reviews/weekly', auth, async (c) => {
        try {
          const limit = Math.min(52, Math.max(1, Number(c.req.query('limit')) || 16));
          const reviews = await store.listWeeklyReviews(c.get('auth').userId, limit);
          return c.json({ data: { reviews }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'WEEKLY_REVIEWS_ERROR',
                message: 'Could not load your past weekly resets.',
              },
            },
            500
          );
        }
      })
      // 7. Compact Focus Timer & Planned vs Actual Reflection (ADR-015, ADR-025)
      .get('/planner/reflect', auth, async (c) => {
        try {
          const userId = c.get('auth').userId;
          const rawDate = (c.req.query('date') ?? '').trim();
          const date = DATE_RE.test(rawDate) ? rawDate : getManilaDateString();

          const [blocks, focusSessions] = await Promise.all([
            store.listTimeBlocks(userId, date, date),
            store.listFocusSessions(userId, date),
          ]);
          const report = computePlannedVsActual(date, blocks, focusSessions);

          return c.json({ data: { focusSessions, report }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'FOCUS_REFLECT_ERROR',
                message: 'Could not load your daily focus reflection right now.',
              },
            },
            500
          );
        }
      })
      .post('/planner/focus-sessions', auth, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = createFocusSessionSchema.safeParse(rawBody ?? {});
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_FOCUS_SESSION',
                message: 'Please log a focus session between 1 second and 4 hours.',
              },
            },
            400
          );
        }

        try {
          const userId = c.get('auth').userId;
          const sessionDate = parsed.data.sessionDate || getManilaDateString();
          const endedAt = parsed.data.endedAt || new Date().toISOString();
          const startedAt =
            parsed.data.startedAt ||
            new Date(
              new Date(endedAt).getTime() - parsed.data.durationSeconds * 1000
            ).toISOString();

          const session = await store.createFocusSession(userId, {
            sessionDate,
            timeBlockId: parsed.data.timeBlockId,
            taskId: parsed.data.taskId,
            label: parsed.data.label,
            category: parsed.data.category,
            durationSeconds: parsed.data.durationSeconds,
            startedAt,
            endedAt,
          });

          const [blocks, focusSessions] = await Promise.all([
            store.listTimeBlocks(userId, sessionDate, sessionDate),
            store.listFocusSessions(userId, sessionDate),
          ]);
          const report = computePlannedVsActual(sessionDate, blocks, focusSessions);

          return c.json({ data: { session, report }, error: null }, 201);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'FOCUS_SESSION_SAVE_ERROR',
                message: 'Could not save your focus session right now.',
              },
            },
            500
          );
        }
      })
      .delete('/planner/focus-sessions/:id', auth, async (c) => {
        try {
          const deleted = await store.deleteFocusSession(
            c.get('auth').userId,
            String(c.req.param('id'))
          );
          if (!deleted) {
            return c.json(
              {
                data: null,
                error: { code: 'FOCUS_SESSION_NOT_FOUND', message: 'Focus session not found.' },
              },
              404
            );
          }
          return c.json({ data: { deleted: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'FOCUS_SESSION_DELETE_ERROR',
                message: 'Could not delete that focus session.',
              },
            },
            500
          );
        }
      })
      // 8. Lightweight .ics Calendar Import (ADR-022, SECURITY.md §5 — strict 1 MB cap)
      .post('/planner/import-ics', auth, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = importIcsSchema.safeParse(rawBody ?? {});
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_ICS_PAYLOAD',
                message: 'Please choose a valid .ics calendar file to import.',
              },
            },
            400
          );
        }

        const byteSize = Buffer.byteLength(parsed.data.icsContent, 'utf8');
        if (byteSize > MAX_ICS_BYTES) {
          return c.json(
            {
              data: null,
              error: {
                code: 'ICS_TOO_LARGE',
                message:
                  'Calendar file exceeds the 1 MB limit. Try exporting a single term or month.',
              },
            },
            413
          );
        }

        try {
          const referenceDate = parsed.data.referenceDate || getManilaDateString();
          const result = parseIcsCalendar(parsed.data.icsContent, referenceDate);

          if (parsed.data.preview) {
            return c.json(
              {
                data: {
                  preview: true,
                  events: result.events,
                  skippedCount: result.skippedCount,
                  truncated: result.truncated,
                  warnings: result.warnings,
                },
                error: null,
              },
              200
            );
          }

          const selectedSet = parsed.data.selectedUids ? new Set(parsed.data.selectedUids) : null;
          const chosen = selectedSet
            ? result.events.filter((ev) => selectedSet.has(ev.externalIcsUid))
            : result.events;

          const saved = await store.upsertIcsTimeBlocks(
            c.get('auth').userId,
            chosen.map((ev) => ({
              planDate: ev.planDate,
              taskId: null,
              title: ev.title,
              lifeArea: 'career',
              priority: 'medium',
              startMinute: ev.startMinute,
              endMinute: ev.endMinute,
              color: parsed.data.color,
              source: 'ics_import',
              externalIcsUid: ev.externalIcsUid,
              isCompleted: false,
            }))
          );

          return c.json(
            {
              data: {
                preview: false,
                importedCount: saved.imported,
                skippedDuplicates: saved.skippedDuplicates,
                blocks: saved.blocks,
                warnings: result.warnings,
              },
              error: null,
            },
            201
          );
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Could not read that .ics calendar file.';
          return c.json(
            {
              data: null,
              error: { code: 'ICS_PARSE_ERROR', message },
            },
            400
          );
        }
      })
  );
}
