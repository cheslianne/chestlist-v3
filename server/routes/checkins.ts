/**
 * Daily check-ins (ADR-030): morning + night check-in and year grids.
 *   GET  /api/v1/checkins/day?date=YYYY-MM-DD
 *   PUT  /api/v1/checkins/day        { date?, part: 'morning'|'night'|'edit', ...fields }
 *   GET  /api/v1/checkins/year?year=YYYY
 * Logs never include answers or text (SECURITY.md §7).
 */

import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';

import type { AuthenticatedRequest } from '../middleware/authJwt.ts';
import type { CheckinStore } from '../services/checkinStore.ts';
import type { GrowthStore } from '../services/growthStore.ts';
import type { LifeStore } from '../services/lifeStore.ts';
import type { PhaseFStore } from '../services/phaseFStore.ts';
import { performCalmCheckin } from './companion.ts';
import { addCalendarDays, getManilaDateString } from '../../src/domain/dates.ts';
import { computeCycleStatus } from '../../src/domain/cycle.ts';
import { computeDailyFocusCapacityMinutes } from '../../src/domain/energy.ts';
import { focusMinutesByCategory } from '../../src/domain/focus.ts';
import {
  energyNumberToLevel,
  planTop3Sync,
  resolveCheckinEnergy,
  resolvePositive,
  resolvePriorities,
  shouldCopyPositiveToWin,
  top3ForDate,
} from '../../src/domain/sharedDay.ts';
import {
  EMOTION_KEYS,
  emptyCheckin,
  MAX_BOOK_TITLE_LENGTH,
  MAX_EMOTIONS_PER_DAY,
  MAX_POSITIVE_LENGTH,
  MAX_PRIORITIES,
  MAX_PRIORITY_LENGTH,
  MAX_SONG_FIELD_LENGTH,
  normalizeEmotions,
  normalizePriorities,
  toGridDay,
} from '../../src/domain/checkins.ts';
import type {
  CheckinAutoValues,
  CheckinDayPayload,
  CheckinYearPayload,
  DailyCheckin,
  DailyEnergyLog,
  DailyPlan,
  PlannerTask,
} from '../../src/types.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ynull = z.boolean().nullable().optional();

const saveSchema = z.object({
  date: z.string().regex(DATE_RE).optional(),
  part: z.enum(['morning', 'night', 'edit']),
  sleepQuality: z.number().int().min(1).max(5).nullable().optional(),
  energy: z.number().int().min(1).max(5).nullable().optional(),
  priorities: z
    .array(z.object({ text: z.string().max(MAX_PRIORITY_LENGTH), done: z.boolean().optional() }))
    .max(MAX_PRIORITIES)
    .optional(),
  emotions: z
    .array(z.enum(EMOTION_KEYS as [string, ...string[]]))
    .max(MAX_EMOTIONS_PER_DAY)
    .optional(),
  criedCount: z.number().int().min(0).max(20).nullable().optional(),
  positive: z.string().max(MAX_POSITIVE_LENGTH).optional(),
  song: z
    .object({
      title: z.string().trim().max(MAX_SONG_FIELD_LENGTH),
      artist: z.string().trim().max(MAX_SONG_FIELD_LENGTH),
    })
    .nullable()
    .optional(),
  waterGlasses: z.number().int().min(0).max(30).nullable().optional(),
  screenTimeMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  habits: z.object({ studied: ynull, prayed: ynull, read: ynull }).optional(),
  bookTitle: z.string().max(MAX_BOOK_TITLE_LENGTH).optional(),
  moments: z.object({ friends: ynull, newPlace: ynull, fastFood: ynull }).optional(),
});

function autoFrom(
  log: DailyEnergyLog | undefined | null,
  hydrationCups: number | null = null
): CheckinAutoValues {
  return {
    sleepMinutes: log?.sleepMinutes ?? null,
    deepSleepMinutes: log?.sleepStages?.deepMin ?? null,
    steps: log?.steps ?? null,
    hydrationCups,
  };
}

/** Planner hydration cups for a day, or null when nothing was logged there. */
function cupsOf(plan: DailyPlan | null) {
  return plan && plan.hydrationCups > 0 ? plan.hydrationCups : null;
}

/**
 * The check-in as it should be shown (ADR-034): energy follows the Overview picker,
 * priorities follow the Planner Top 3, and an empty good thing shows the Planner win.
 */
function presentCheckin(
  checkin: DailyCheckin,
  log: DailyEnergyLog | null,
  plan: DailyPlan | null,
  tasks: readonly PlannerTask[]
): DailyCheckin {
  return {
    ...checkin,
    energy: resolveCheckinEnergy(checkin.energy, log?.energyLevel),
    priorities: resolvePriorities(checkin.priorities, top3ForDate(tasks, checkin.logDate)),
    positive: resolvePositive(checkin.positive, plan?.eodWin ?? ''),
  };
}

/** Makes the day's Planner Top 3 match the check-in priorities. Never deletes a task. */
async function syncTop3(
  lifeStore: LifeStore,
  userId: string,
  date: string,
  priorities: DailyCheckin['priorities']
) {
  const tasks = await lifeStore.listTasks(userId);
  const plan = planTop3Sync(priorities, top3ForDate(tasks, date));
  const now = new Date().toISOString();
  for (const c of plan.create) {
    await lifeStore.createTask(userId, {
      projectId: null,
      title: c.title,
      category: 'General',
      priority: 'high',
      status: c.done ? 'done' : 'not_started',
      wasStartedBefore: false,
      isTopThree: true,
      scheduledDate: date,
      dueDate: null,
      estimatedMinutes: null,
      completedAt: c.done ? now : null,
      deferredFromWeek: null,
    });
  }
  for (const u of plan.update) {
    await lifeStore.updateTask(userId, u.id, {
      status: u.done ? 'done' : 'not_started',
      completedAt: u.done ? now : null,
    });
  }
  for (const id of plan.unstar) {
    await lifeStore.updateTask(userId, id, { isTopThree: false });
  }
}

/** Writes the check-in energy to the Overview picker (and its focus capacity). */
async function syncEnergy(lifeStore: LifeStore, userId: string, date: string, energy: number) {
  const energyLevel = energyNumberToLevel(energy);
  const [log, settings, cycleLogs] = await Promise.all([
    lifeStore.getDailyEnergyLog(userId, date).catch(() => null),
    lifeStore.getCycleSettings(userId),
    lifeStore.listCycleLogs(userId),
  ]);
  if (log?.energyLevel === energyLevel) return;
  const recommendedCapacityMinutes = computeDailyFocusCapacityMinutes({
    energyLevel,
    sleepMinutes: log?.sleepMinutes ?? null,
    cyclePhase: computeCycleStatus(date, settings, cycleLogs).phase,
  });
  await lifeStore.upsertDailyEnergyLog(userId, date, { energyLevel, recommendedCapacityMinutes });
}

export function createCheckinsRouter(options: {
  checkinStore: CheckinStore;
  lifeStore: LifeStore;
  phaseFStore: PhaseFStore;
  growthStore?: GrowthStore;
  authJwt: RequestHandler;
}): Router {
  const { checkinStore, lifeStore, phaseFStore, growthStore, authJwt } = options;
  const router = Router();

  const streakOf = async (userId: string) => {
    const profile = await phaseFStore.getCompanionProfile(userId).catch(() => null);
    return { current: profile?.currentStreak ?? 0, best: profile?.bestStreak ?? 0 };
  };

  router.get('/day', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const date = typeof req.query.date === 'string' ? req.query.date : getManilaDateString();
    if (!DATE_RE.test(date)) {
      res
        .status(400)
        .json({ data: null, error: { code: 'INVALID_DATE', message: 'Invalid date.' } });
      return;
    }
    try {
      const userId = req.authUser!.id;
      const [checkin, log, streak, recent, plan, tasks] = await Promise.all([
        checkinStore.getCheckin(userId, date),
        lifeStore.getDailyEnergyLog(userId, date).catch(() => null),
        streakOf(userId),
        checkinStore
          .listCheckins(userId, addCalendarDays(date, -120), addCalendarDays(date, -1))
          .catch(() => []),
        lifeStore.getDailyPlan(userId, date).catch(() => null),
        lifeStore.listTasks(userId).catch(() => [] as PlannerTask[]),
      ]);
      const lastBookTitle = [...recent].reverse().find((c) => c.bookTitle)?.bookTitle ?? '';
      const payload: CheckinDayPayload = {
        checkin: presentCheckin(checkin ?? emptyCheckin(date), log, plan, tasks),
        auto: autoFrom(log, cupsOf(plan)),
        streak,
        lastBookTitle,
      };
      res.json({ data: payload, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'CHECKIN_LOAD_ERROR', message: 'Could not load your check-in.' },
      });
    }
  });

  router.put('/day', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = saveSchema.safeParse(req.body);
    const today = getManilaDateString();
    const date = parsed.success ? (parsed.data.date ?? today) : today;
    if (!parsed.success || date > today) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_CHECKIN', message: 'Please check your answers and try again.' },
      });
      return;
    }
    const {
      part,
      date: _date,
      priorities,
      emotions,
      song,
      positive,
      bookTitle,
      ...rest
    } = parsed.data;
    try {
      const userId = req.authUser!.id;
      const before = await checkinStore.getCheckin(userId, date);
      const saved = await checkinStore.upsertCheckin(userId, date, {
        ...rest,
        ...(priorities ? { priorities: normalizePriorities(priorities) } : {}),
        ...(emotions ? { emotions: normalizeEmotions(emotions) } : {}),
        ...(song !== undefined ? { song: song && (song.title || song.artist) ? song : null } : {}),
        ...(positive !== undefined ? { positive: positive.trim() } : {}),
        ...(bookTitle !== undefined ? { bookTitle: bookTitle.trim() } : {}),
        markMorningDone: part === 'morning',
        markNightDone: part === 'night',
      });

      // One answer, many places (ADR-034). A failed sync never fails the check-in itself.
      const planPatch: Partial<Pick<DailyPlan, 'hydrationCups' | 'eodWin'>> = {};
      // Water is the Planner's Hydration Tracker.
      if (typeof rest.waterGlasses === 'number') {
        planPatch.hydrationCups = Math.min(20, rest.waterGlasses);
      }
      // "One good thing" fills the Planner End-of-Day win.
      if (positive !== undefined) {
        const currentPlan = await lifeStore.getDailyPlan(userId, date).catch(() => null);
        if (
          currentPlan &&
          shouldCopyPositiveToWin(positive, before?.positive ?? '', currentPlan.eodWin)
        ) {
          planPatch.eodWin = positive.trim();
        }
      }
      if (Object.keys(planPatch).length > 0) {
        await lifeStore.upsertDailyPlan(userId, date, planPatch).catch(() => null);
      }
      // Energy is the Overview "How charged" picker.
      if (typeof rest.energy === 'number') {
        await syncEnergy(lifeStore, userId, date, rest.energy).catch(() => null);
      }
      // Priorities are the Planner Top 3 for that day.
      if (priorities) {
        await syncTop3(lifeStore, userId, date, saved.priorities).catch(() => null);
      }

      // Finishing tonight's check-in for the first time counts as Chesty's daily check-in.
      let starsAwarded = 0;
      if (part === 'night' && date === today && !before?.nightDoneAt) {
        starsAwarded =
          (await performCalmCheckin(phaseFStore, userId).catch(() => null))?.starsAwarded ?? 0;
      }
      const [log, streak, plan, tasks] = await Promise.all([
        lifeStore.getDailyEnergyLog(userId, date).catch(() => null),
        streakOf(userId),
        lifeStore.getDailyPlan(userId, date).catch(() => null),
        lifeStore.listTasks(userId).catch(() => [] as PlannerTask[]),
      ]);
      const payload: CheckinDayPayload = {
        checkin: presentCheckin(saved, log, plan, tasks),
        auto: autoFrom(log, cupsOf(plan)),
        streak,
        starsAwarded,
      };
      res.json({ data: payload, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'CHECKIN_SAVE_ERROR',
          message: 'Could not save your check-in. Please try again.',
        },
      });
    }
  });

  router.get('/year', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const year = Number(req.query.year ?? today().slice(0, 4));
    if (!Number.isInteger(year) || year < 2020 || year > 2100) {
      res
        .status(400)
        .json({ data: null, error: { code: 'INVALID_YEAR', message: 'Invalid year.' } });
      return;
    }
    try {
      const userId = req.authUser!.id;
      const from = `${year}-01-01`;
      const to = `${year}-12-31`;
      const [checkins, logs, habits, habitLogs, focusSessions, plans, tasks] = await Promise.all([
        checkinStore.listCheckins(userId, from, to),
        lifeStore.listDailyEnergyLogs(userId, from, to).catch(() => [] as DailyEnergyLog[]),
        growthStore?.listHabits(userId, false).catch(() => []) ?? Promise.resolve([]),
        growthStore?.listHabitLogs(userId, from, to).catch(() => []) ?? Promise.resolve([]),
        lifeStore.listFocusSessionsRange(userId, from, to).catch(() => []),
        lifeStore.listDailyPlans(userId, from, to).catch(() => []),
        lifeStore.listTasks(userId).catch(() => [] as PlannerTask[]),
      ]);
      const cupsByDate = new Map(
        plans.filter((p) => p.hydrationCups > 0).map((p) => [p.planDate, p.hydrationCups])
      );
      const focusByDate = new Map<string, typeof focusSessions>();
      for (const f of focusSessions) {
        focusByDate.set(f.sessionDate, [...(focusByDate.get(f.sessionDate) ?? []), f]);
      }
      const dailyHabits = habits.filter((h) => h.cadence === 'daily' && !h.isArchived);
      const dailyIds = new Set(dailyHabits.map((h) => h.id));
      const habitsByDate = new Map<string, string[]>();
      for (const l of habitLogs) {
        if (!l.completed || !dailyIds.has(l.habitId)) continue;
        habitsByDate.set(l.logDate, [...(habitsByDate.get(l.logDate) ?? []), l.habitId]);
      }
      const logByDate = new Map(logs.map((l) => [l.logDate, l]));
      const dates = new Set([
        ...checkins.map((c) => c.logDate),
        ...logs.map((l) => l.logDate),
        ...habitsByDate.keys(),
        ...focusByDate.keys(),
        ...cupsByDate.keys(),
        ...tasks
          .filter((t) => t.isTopThree && t.scheduledDate?.startsWith(`${year}-`))
          .map((t) => t.scheduledDate as string),
      ]);
      const checkinByDate = new Map(checkins.map((c) => [c.logDate, c]));
      const days = [...dates].sort().map((d) => {
        const log = logByDate.get(d);
        const base = checkinByDate.get(d) ?? emptyCheckin(d);
        const water = base.waterGlasses ?? cupsByDate.get(d) ?? null;
        const shown = presentCheckin(base, log ?? null, null, tasks);
        return toGridDay(
          { ...shown, waterGlasses: water },
          {
            sleepMinutes: log?.sleepMinutes ?? null,
            steps: log?.steps ?? null,
            habitsDone: habitsByDate.get(d) ?? [],
            focus: focusMinutesByCategory(focusByDate.get(d) ?? []),
          }
        );
      });
      const payload: CheckinYearPayload = {
        year,
        days,
        habits: dailyHabits.map((h) => ({ id: h.id, title: h.title, color: h.color })),
      };
      res.json({ data: payload, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'CHECKIN_YEAR_ERROR', message: 'Could not load your trackers.' },
      });
    }
  });

  return router;
}

function today() {
  return getManilaDateString();
}
