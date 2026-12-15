import express, { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/authJwt.ts';
import type { LifeStore } from '../services/lifeStore.ts';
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
} from '../services/calendarFeed.ts';
import {
  fetchGoogleCalendarSnapshot,
  GOOGLE_RECONNECT_MESSAGE,
  GoogleCalendarApiError,
  GoogleCalendarAuthError,
} from '../services/googleCalendarApi.ts';
import { signOAuthState, verifyOAuthState } from '../services/oauthState.ts';
import {
  buildGoogleCalendarAuthUrl,
  GOOGLE_CALENDAR_SCOPES,
} from '../../src/domain/googleCalendar.ts';
import { addCalendarDays, getManilaDateString, getManilaWeekBounds } from '../../src/domain/dates.ts';
import { computePersonalPatternStats } from '../../src/domain/energy.ts';
import {
  computePlannedVsActual,
  MAX_FOCUS_SESSION_SECONDS,
} from '../../src/domain/focus.ts';
import { MAX_ICS_BYTES, parseIcsCalendar } from '../../src/domain/ics.ts';
import {
  bucketTasksByPriority,
  buildWeeklyReviewSnapshot,
  categorizeSmartQueues,
  computeProjectProgress,
  detectUnaccomplishedWeekTasks,
  sortTimeBlocks,
} from '../../src/domain/planner.ts';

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
});

const updateProjectSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  lifeArea: z.enum(LIFE_AREAS).optional(),
  color: z.string().trim().min(3).max(24).optional(),
  targetDate: z.string().regex(DATE_RE).nullable().optional(),
  status: z.enum(['active', 'completed', 'archived']).optional(),
  sortOrder: z.number().int().min(0).optional(),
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

const createTimeBlockSchema = z
  .object({
    planDate: z.string().regex(DATE_RE),
    taskId: z.string().uuid().nullable().optional().default(null),
    title: z.string().trim().min(1).max(160),
    lifeArea: z.enum(LIFE_AREAS).nullable().optional().default(null),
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

export function createPlannerRouter(options: {
  store: LifeStore;
  authJwt: RequestHandler;
  /** Google Calendar feed downloader (injected in tests). */
  calendarFetcher?: CalendarFeedFetcher;
  /** Google sign-in for the Calendar API (ADR-029); null when not configured. */
  googleCalendarApi?: GoogleCalendarApiDeps | null;
  /** Secret that signs the OAuth state. */
  oauthStateSecret?: string;
  /** Where the browser returns after Google sign-in. */
  appUrl?: string;
}): Router {
  const { store, authJwt } = options;
  const calendarFetcher = options.calendarFetcher ?? fetchGoogleCalendarFeed;
  const api = options.googleCalendarApi ?? null;
  const apiConfigured = Boolean(api && options.oauthStateSecret);
  const appUrl = (options.appUrl ?? '').replace(/\/+$/, '');
  const router = Router();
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

  // Google Calendar via Google sign-in (Calendar API, read-only, ADR-029)
  router.get(
    '/planner/google-calendar/auth-url',
    authJwt,
    (req: AuthenticatedRequest, res: Response) => {
      if (!api || !options.oauthStateSecret) {
        res.status(400).json({
          data: null,
          error: {
            code: 'GOOGLE_CALENDAR_NOT_CONFIGURED',
            message: 'Google sign-in for Calendar is not set up on the server yet.',
          },
        });
        return;
      }
      const state = signOAuthState(req.authUser!.id, 'google_calendar', options.oauthStateSecret);
      res.json({
        data: {
          authUrl: buildGoogleCalendarAuthUrl({
            clientId: api.credentials.clientId,
            redirectUri: api.credentials.redirectUri,
            state,
          }),
        },
        error: null,
      });
    }
  );

  // Google sends the browser here after sign-in. No JWT: the signed state identifies the user.
  router.get('/integrations/google-calendar/callback', async (req, res: Response) => {
    const back = (result: string) => res.redirect(302, `${appUrl}/?calendar=${result}`);
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (typeof req.query.error === 'string') return back('cancelled');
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
  });

  // Google Calendar (read-only iCal feed, ADR-028)
  router.get('/planner/google-calendar', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      res.json({ data: status(await store.getCalendarFeed(req.authUser!.id)), error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'CALENDAR_STATUS_ERROR', message: 'Could not check Google Calendar right now.' },
      });
    }
  });

  router.put('/planner/google-calendar', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = googleCalendarSchema.safeParse(req.body);
    const url = parsed.success ? normalizeGoogleIcalUrl(parsed.data.url) : null;
    if (!url) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_URL', message: new CalendarFeedError('INVALID_URL').message },
      });
      return;
    }
    try {
      // Check the link works before saving it.
      const feed = fetchAndParseFeed(await calendarFetcher(url));
      const now = new Date().toISOString();
      const previous = await store.getCalendarFeed(req.authUser!.id).catch(() => null);
      if (previous?.provider === 'google_api') await api?.client.revoke?.(previous.url);
      const saved = await store.saveCalendarFeed(req.authUser!.id, {
        provider: 'google_ical',
        url,
        calendarName: feed.calendarName,
        events: feed.events,
        lastSyncedAt: now,
        lastAttemptAt: now,
        lastError: null,
      });
      res.json({ data: status(saved), error: null });
    } catch (err) {
      if (err instanceof CalendarFeedError) {
        res.status(400).json({ data: null, error: { code: err.code, message: err.message } });
        return;
      }
      res.status(500).json({
        data: null,
        error: { code: 'CALENDAR_SAVE_ERROR', message: 'Could not connect Google Calendar right now.' },
      });
    }
  });

  router.post(
    '/planner/google-calendar/sync',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await syncGoogleCalendar(store, req.authUser!.id, calendarFetcher, api);
        res.json({ data: result, error: null });
      } catch {
        res.status(500).json({
          data: null,
          error: { code: 'CALENDAR_SYNC_ERROR', message: 'Could not refresh Google Calendar right now.' },
        });
      }
    }
  );

  router.delete('/planner/google-calendar', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const previous = await store.getCalendarFeed(req.authUser!.id).catch(() => null);
      await store.deleteCalendarFeed(req.authUser!.id);
      // Also tell Google to forget Chestlist's access (best effort).
      if (previous?.provider === 'google_api') await api?.client.revoke?.(previous.url);
      res.json({ data: status(null), error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'CALENDAR_DISCONNECT_ERROR', message: 'Could not disconnect Google Calendar right now.' },
      });
    }
  });

  // 1. Planner Unified Dashboard
  router.get('/planner/dashboard', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.authUser!.id;
      const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const date = DATE_RE.test(rawDate) ? rawDate : getManilaDateString();
      const { weekStart, weekEnd, isSunday } = getManilaWeekBounds(date);

      // Month view shows Planner activities too, not only calendar events.
      const monthWindow = calendarWindow(date);
      const [dailyPlan, weekBlocks, monthBlocks, tasks, projects, thisWeekReview, focusSessions, calendar] =
        await Promise.all([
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

      res.json({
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
      });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'PLANNER_DASHBOARD_ERROR', message: 'Could not load Planner right now.' },
      });
    }
  });

  // 2. Daily Plan (Affirmation, Hydration, Notes, End-of-Day Reflection)
  router.get('/planner/daily/:date', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const date = String(req.params.date || '');
    if (!DATE_RE.test(date)) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_DATE', message: 'Please use a valid YYYY-MM-DD date.' },
      });
      return;
    }

    try {
      const userId = req.authUser!.id;
      const [dailyPlan, timeBlocks] = await Promise.all([
        store.getDailyPlan(userId, date),
        store.listTimeBlocks(userId, date, date),
      ]);
      res.json({ data: { dailyPlan, timeBlocks: sortTimeBlocks(timeBlocks) }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'DAILY_PLAN_ERROR', message: 'Could not load your daily plan.' },
      });
    }
  });

  router.put('/planner/daily/:date', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const date = String(req.params.date || '');
    if (!DATE_RE.test(date)) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_DATE', message: 'Please use a valid YYYY-MM-DD date.' },
      });
      return;
    }

    const parsed = dailyPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_DAILY_PLAN', message: 'Please check your daily plan fields.' },
      });
      return;
    }

    try {
      const dailyPlan = await store.upsertDailyPlan(req.authUser!.id, date, parsed.data);
      res.json({ data: { dailyPlan }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'DAILY_PLAN_SAVE_ERROR', message: 'Could not save your daily plan.' },
      });
    }
  });

  // 3. Time Blocks CRUD
  router.get('/planner/time-blocks', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const today = getManilaDateString();
    const from =
      typeof req.query.from === 'string' && DATE_RE.test(req.query.from) ? req.query.from : today;
    const to =
      typeof req.query.to === 'string' && DATE_RE.test(req.query.to)
        ? req.query.to
        : addCalendarDays(from, 6);

    try {
      const blocks = await store.listTimeBlocks(req.authUser!.id, from, to);
      res.json({ data: { timeBlocks: blocks }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'TIME_BLOCKS_ERROR', message: 'Could not load time blocks.' },
      });
    }
  });

  router.post('/planner/time-blocks', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createTimeBlockSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: {
          code: 'INVALID_TIME_BLOCK',
          message: parsed.error.issues[0]?.message || 'Please check the time block details.',
        },
      });
      return;
    }

    try {
      const block = await store.createTimeBlock(req.authUser!.id, parsed.data);
      res.status(201).json({ data: { timeBlock: block }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'TIME_BLOCK_CREATE_ERROR', message: 'Could not add time block.' },
      });
    }
  });

  router.patch(
    '/planner/time-blocks/:id',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = updateTimeBlockSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          data: null,
          error: { code: 'INVALID_TIME_BLOCK', message: 'Invalid time block update.' },
        });
        return;
      }

      if (
        parsed.data.startMinute !== undefined &&
        parsed.data.endMinute !== undefined &&
        parsed.data.endMinute <= parsed.data.startMinute
      ) {
        res.status(400).json({
          data: null,
          error: { code: 'INVALID_TIME_RANGE', message: 'End time must be after start time.' },
        });
        return;
      }

      try {
        const updated = await store.updateTimeBlock(
          req.authUser!.id,
          String(req.params.id || ''),
          parsed.data
        );
        if (!updated) {
          res.status(404).json({
            data: null,
            error: { code: 'TIME_BLOCK_NOT_FOUND', message: 'Time block not found.' },
          });
          return;
        }
        res.json({ data: { timeBlock: updated }, error: null });
      } catch {
        res.status(500).json({
          data: null,
          error: { code: 'TIME_BLOCK_UPDATE_ERROR', message: 'Could not update time block.' },
        });
      }
    }
  );

  router.delete(
    '/planner/time-blocks/:id',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const deleted = await store.deleteTimeBlock(req.authUser!.id, String(req.params.id || ''));
        if (!deleted) {
          res.status(404).json({
            data: null,
            error: { code: 'TIME_BLOCK_NOT_FOUND', message: 'Time block not found.' },
          });
          return;
        }
        res.json({ data: { deleted: true }, error: null });
      } catch {
        res.status(500).json({
          data: null,
          error: { code: 'TIME_BLOCK_DELETE_ERROR', message: 'Could not delete time block.' },
        });
      }
    }
  );

  // 4. Tasks CRUD (Unlocked Planner Tasks & Smart Queues)
  router.get('/tasks', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const today = getManilaDateString();
      const tasks = await store.listTasks(req.authUser!.id);
      res.json({
        data: {
          tasks,
          queues: categorizeSmartQueues(tasks, today),
          priorityBuckets: bucketTasksByPriority(tasks),
        },
        error: null,
      });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'TASKS_FETCH_ERROR', message: 'Could not load your tasks.' },
      });
    }
  });

  router.post('/tasks', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: {
          code: 'INVALID_TASK',
          message: parsed.error.issues[0]?.message || 'Please enter a task title.',
        },
      });
      return;
    }

    try {
      const status = parsed.data.status;
      const task = await store.createTask(req.authUser!.id, {
        ...parsed.data,
        wasStartedBefore: status === 'in_progress' || status === 'done',
        completedAt: status === 'done' ? new Date().toISOString() : null,
        deferredFromWeek: null,
      });
      res.status(201).json({ data: { task }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'TASK_CREATE_ERROR', message: 'Could not add task.' },
      });
    }
  });

  router.patch('/tasks/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_TASK_UPDATE', message: 'Invalid task update.' },
      });
      return;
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

      const task = await store.updateTask(req.authUser!.id, String(req.params.id || ''), patch);
      if (!task) {
        res.status(404).json({
          data: null,
          error: { code: 'TASK_NOT_FOUND', message: 'Task not found.' },
        });
        return;
      }
      res.json({ data: { task }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'TASK_UPDATE_ERROR', message: 'Could not update task.' },
      });
    }
  });

  router.delete('/tasks/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const deleted = await store.deleteTask(req.authUser!.id, String(req.params.id || ''));
      if (!deleted) {
        res.status(404).json({
          data: null,
          error: { code: 'TASK_NOT_FOUND', message: 'Task not found.' },
        });
        return;
      }
      res.json({ data: { deleted: true }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'TASK_DELETE_ERROR', message: 'Could not delete task.' },
      });
    }
  });

  // 5. Projects CRUD
  router.get('/projects', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const today = getManilaDateString();
      const [projects, tasks] = await Promise.all([
        store.listProjects(req.authUser!.id),
        store.listTasks(req.authUser!.id),
      ]);
      res.json({
        data: {
          projects: projects.map((project) => ({
            ...project,
            progress: computeProjectProgress(project, tasks, today),
          })),
        },
        error: null,
      });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'PROJECTS_FETCH_ERROR', message: 'Could not load projects.' },
      });
    }
  });

  router.post('/projects', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_PROJECT', message: 'Please enter a valid project name.' },
      });
      return;
    }

    try {
      const project = await store.createProject(req.authUser!.id, parsed.data);
      res.status(201).json({ data: { project }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'PROJECT_CREATE_ERROR', message: 'Could not create project.' },
      });
    }
  });

  router.patch('/projects/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_PROJECT_UPDATE', message: 'Invalid project update.' },
      });
      return;
    }

    try {
      const project = await store.updateProject(
        req.authUser!.id,
        String(req.params.id || ''),
        parsed.data
      );
      if (!project) {
        res.status(404).json({
          data: null,
          error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' },
        });
        return;
      }
      res.json({ data: { project }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'PROJECT_UPDATE_ERROR', message: 'Could not update project.' },
      });
    }
  });

  router.delete('/projects/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const deleted = await store.deleteProject(req.authUser!.id, String(req.params.id || ''));
      if (!deleted) {
        res.status(404).json({
          data: null,
          error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' },
        });
        return;
      }
      res.json({ data: { deleted: true }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'PROJECT_DELETE_ERROR', message: 'Could not delete project.' },
      });
    }
  });

  // 6. Sunday Reset & Immutable Unaccomplished History (R-38, R-39, ADR-014)
  router.get('/reviews/sunday-reset', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.authUser!.id;
      const rawWeek = typeof req.query.week === 'string' ? req.query.week.trim() : '';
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

      res.json({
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
      });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'SUNDAY_RESET_LOAD_ERROR', message: 'Could not prepare your Sunday Reset.' },
      });
    }
  });

  router.post(
    '/reviews/sunday-reset/complete',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = completeSundayResetSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          data: null,
          error: {
            code: 'INVALID_SUNDAY_RESET',
            message: 'Please check your Sunday Reset choices and try again.',
          },
        });
        return;
      }

      try {
        const userId = req.authUser!.id;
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

        res.json({
          data: {
            review,
            updatedTasksCount,
            nextWeekStart: snapshot.nextWeekStart,
          },
          error: null,
        });
      } catch {
        res.status(500).json({
          data: null,
          error: {
            code: 'SUNDAY_RESET_SAVE_ERROR',
            message: 'Could not save your Sunday Reset right now.',
          },
        });
      }
    }
  );

  router.get('/reviews/weekly', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const limit = Math.min(52, Math.max(1, Number(req.query.limit) || 16));
      const reviews = await store.listWeeklyReviews(req.authUser!.id, limit);
      res.json({ data: { reviews }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'WEEKLY_REVIEWS_ERROR',
          message: 'Could not load your past weekly resets.',
        },
      });
    }
  });

  // 7. Compact Focus Timer & Planned vs Actual Reflection (ADR-015, ADR-025)
  router.get('/planner/reflect', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.authUser!.id;
      const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const date = DATE_RE.test(rawDate) ? rawDate : getManilaDateString();

      const [blocks, focusSessions] = await Promise.all([
        store.listTimeBlocks(userId, date, date),
        store.listFocusSessions(userId, date),
      ]);
      const report = computePlannedVsActual(date, blocks, focusSessions);

      res.json({ data: { focusSessions, report }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'FOCUS_REFLECT_ERROR',
          message: 'Could not load your daily focus reflection right now.',
        },
      });
    }
  });

  router.post(
    '/planner/focus-sessions',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = createFocusSessionSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          data: null,
          error: {
            code: 'INVALID_FOCUS_SESSION',
            message: 'Please log a focus session between 1 second and 4 hours.',
          },
        });
        return;
      }

      try {
        const userId = req.authUser!.id;
        const sessionDate = parsed.data.sessionDate || getManilaDateString();
        const endedAt = parsed.data.endedAt || new Date().toISOString();
        const startedAt =
          parsed.data.startedAt ||
          new Date(new Date(endedAt).getTime() - parsed.data.durationSeconds * 1000).toISOString();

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

        res.status(201).json({ data: { session, report }, error: null });
      } catch {
        res.status(500).json({
          data: null,
          error: {
            code: 'FOCUS_SESSION_SAVE_ERROR',
            message: 'Could not save your focus session right now.',
          },
        });
      }
    }
  );

  router.delete(
    '/planner/focus-sessions/:id',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const deleted = await store.deleteFocusSession(req.authUser!.id, String(req.params.id));
        if (!deleted) {
          res.status(404).json({
            data: null,
            error: { code: 'FOCUS_SESSION_NOT_FOUND', message: 'Focus session not found.' },
          });
          return;
        }
        res.json({ data: { deleted: true }, error: null });
      } catch {
        res.status(500).json({
          data: null,
          error: {
            code: 'FOCUS_SESSION_DELETE_ERROR',
            message: 'Could not delete that focus session.',
          },
        });
      }
    }
  );

  // 8. Lightweight .ics Calendar Import (ADR-022, SECURITY.md §5 — strict 1 MB cap)
  router.post(
    '/planner/import-ics',
    express.json({ limit: '1.5mb' }),
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = importIcsSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          data: null,
          error: {
            code: 'INVALID_ICS_PAYLOAD',
            message: 'Please choose a valid .ics calendar file to import.',
          },
        });
        return;
      }

      const byteSize = Buffer.byteLength(parsed.data.icsContent, 'utf8');
      if (byteSize > MAX_ICS_BYTES) {
        res.status(413).json({
          data: null,
          error: {
            code: 'ICS_TOO_LARGE',
            message: 'Calendar file exceeds the 1 MB limit. Try exporting a single term or month.',
          },
        });
        return;
      }

      try {
        const referenceDate = parsed.data.referenceDate || getManilaDateString();
        const result = parseIcsCalendar(parsed.data.icsContent, referenceDate);

        if (parsed.data.preview) {
          res.json({
            data: {
              preview: true,
              events: result.events,
              skippedCount: result.skippedCount,
              truncated: result.truncated,
              warnings: result.warnings,
            },
            error: null,
          });
          return;
        }

        const selectedSet = parsed.data.selectedUids
          ? new Set(parsed.data.selectedUids)
          : null;
        const chosen = selectedSet
          ? result.events.filter((ev) => selectedSet.has(ev.externalIcsUid))
          : result.events;

        const saved = await store.upsertIcsTimeBlocks(
          req.authUser!.id,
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

        res.status(201).json({
          data: {
            preview: false,
            importedCount: saved.imported,
            skippedDuplicates: saved.skippedDuplicates,
            blocks: saved.blocks,
            warnings: result.warnings,
          },
          error: null,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Could not read that .ics calendar file.';
        res.status(400).json({
          data: null,
          error: { code: 'ICS_PARSE_ERROR', message },
        });
      }
    }
  );

  return router;
}
