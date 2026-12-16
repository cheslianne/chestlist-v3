/**
 * Daily check-ins (ADR-030) on Hono v4: morning + night check-in and year grids.
 *   GET  /api/v1/checkins/day?date=YYYY-MM-DD
 *   PUT  /api/v1/checkins/day        { date?, part: 'morning'|'night'|'edit', ...fields }
 *   GET  /api/v1/checkins/year?year=YYYY
 * Logs never include answers or text (SECURITY.md §7).
 */
import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import { computeCycleStatus } from '@chestlist/domain/cycle';
import { computeDailyFocusCapacityMinutes } from '@chestlist/domain/energy';
import { focusMinutesByCategory } from '@chestlist/domain/focus';
import {
  energyNumberToLevel,
  planTop3Sync,
  resolveCheckinEnergy,
  resolvePositive,
  resolvePriorities,
  shouldCopyPositiveToWin,
  top3ForDate,
} from '@chestlist/domain/sharedDay';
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
} from '@chestlist/domain/checkins';
import type {
  CheckinAutoValues,
  CheckinDayPayload,
  CheckinYearPayload,
  DailyCheckin,
  DailyEnergyLog,
  DailyPlan,
  PlannerTask,
} from '@chestlist/domain/types';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import type { CheckinStore } from '../../services/checkinStore.ts';
import type { GrowthStore } from '../../services/growthStore.ts';
import type { LifeStore } from '../../services/lifeStore.ts';
import type { PhaseFStore } from '../../services/phaseFStore.ts';
import { createHonoAuthMiddleware, createValidationHook, type HonoAuthEnv } from '../middleware.ts';
import { performCalmCheckin } from './companion.ts';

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

function cupsOf(plan: DailyPlan | null) {
  return plan && plan.hydrationCups > 0 ? plan.hydrationCups : null;
}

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

export function createHonoCheckinsRouter(options: {
  checkinStore: CheckinStore;
  lifeStore: LifeStore;
  phaseFStore: PhaseFStore;
  growthStore?: GrowthStore;
  verifyToken: TokenVerifier;
}) {
  const { checkinStore, lifeStore, phaseFStore, growthStore, verifyToken } = options;
  const auth = createHonoAuthMiddleware(verifyToken);

  const streakOf = async (userId: string) => {
    const profile = await phaseFStore.getCompanionProfile(userId).catch(() => null);
    return { current: profile?.currentStreak ?? 0, best: profile?.bestStreak ?? 0 };
  };

  return new Hono<HonoAuthEnv>()
    .use('*', auth)
    .get('/day', async (c) => {
      const date = c.req.query('date') ?? getManilaDateString();
      if (!DATE_RE.test(date)) {
        return c.json(
          { data: null, error: { code: 'INVALID_DATE', message: 'Invalid date.' } },
          400
        );
      }
      try {
        const userId = c.get('auth').userId;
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
        const lastBookTitle = [...recent].reverse().find((item) => item.bookTitle)?.bookTitle ?? '';
        const payload: CheckinDayPayload = {
          checkin: presentCheckin(checkin ?? emptyCheckin(date), log, plan, tasks),
          auto: autoFrom(log, cupsOf(plan)),
          streak,
          lastBookTitle,
        };
        return c.json({ data: payload, error: null }, 200);
      } catch {
        return c.json(
          {
            data: null,
            error: { code: 'CHECKIN_LOAD_ERROR', message: 'Could not load your check-in.' },
          },
          500
        );
      }
    })
    .put(
      '/day',
      zValidator(
        'json',
        saveSchema,
        createValidationHook('INVALID_CHECKIN', 'Please check your answers and try again.')
      ),
      async (c) => {
        const body = c.req.valid('json');
        const today = getManilaDateString();
        const date = body.date ?? today;
        if (date > today) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_CHECKIN',
                message: 'Please check your answers and try again.',
              },
            },
            400
          );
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
        } = body;
        try {
          const userId = c.get('auth').userId;
          const before = await checkinStore.getCheckin(userId, date);
          const saved = await checkinStore.upsertCheckin(userId, date, {
            ...rest,
            ...(priorities ? { priorities: normalizePriorities(priorities) } : {}),
            ...(emotions ? { emotions: normalizeEmotions(emotions) } : {}),
            ...(song !== undefined
              ? { song: song && (song.title || song.artist) ? song : null }
              : {}),
            ...(positive !== undefined ? { positive: positive.trim() } : {}),
            ...(bookTitle !== undefined ? { bookTitle: bookTitle.trim() } : {}),
            markMorningDone: part === 'morning',
            markNightDone: part === 'night',
          });

          // One answer, many places (ADR-034). A failed sync never fails the check-in itself.
          const planPatch: Partial<Pick<DailyPlan, 'hydrationCups' | 'eodWin'>> = {};
          if (typeof rest.waterGlasses === 'number') {
            planPatch.hydrationCups = Math.min(20, rest.waterGlasses);
          }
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
          if (typeof rest.energy === 'number') {
            await syncEnergy(lifeStore, userId, date, rest.energy).catch(() => null);
          }
          if (priorities) {
            await syncTop3(lifeStore, userId, date, saved.priorities).catch(() => null);
          }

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
          return c.json({ data: payload, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'CHECKIN_SAVE_ERROR',
                message: 'Could not save your check-in. Please try again.',
              },
            },
            500
          );
        }
      }
    )
    .get('/year', async (c) => {
      const year = Number(c.req.query('year') ?? getManilaDateString().slice(0, 4));
      if (!Number.isInteger(year) || year < 2020 || year > 2100) {
        return c.json(
          { data: null, error: { code: 'INVALID_YEAR', message: 'Invalid year.' } },
          400
        );
      }
      try {
        const userId = c.get('auth').userId;
        const from = `${year}-01-01`;
        const to = `${year}-12-31`;
        const [checkins, logs, habits, habitLogs, focusSessions, plans, tasks] = await Promise.all([
          checkinStore.listCheckins(userId, from, to),
          lifeStore.listDailyEnergyLogs(userId, from, to).catch(() => [] as DailyEnergyLog[]),
          growthStore?.listHabits(userId, false).catch(() => []) ?? Promise.resolve([]),
          growthStore?.listHabitLogs(userId, from, to).catch(() => []) ?? Promise.resolve([]),
          lifeStore.listFocusSessionsRange(userId, from, to).catch(() => []),
          lifeStore.listDailyPlans(userId, from, to).catch(() => [] as DailyPlan[]),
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
          ...checkins.map((item) => item.logDate),
          ...logs.map((l) => l.logDate),
          ...habitsByDate.keys(),
          ...focusByDate.keys(),
          ...cupsByDate.keys(),
          ...tasks
            .filter((t) => t.isTopThree && t.scheduledDate?.startsWith(`${year}-`))
            .map((t) => t.scheduledDate as string),
        ]);
        const checkinByDate = new Map(checkins.map((item) => [item.logDate, item]));
        const days = [...dates].sort().map((d) => {
          const log = logByDate.get(d);
          const base = checkinByDate.get(d) ?? emptyCheckin(d);
          // Check-in water and the hydration tracker log the same glasses; the higher one is the latest.
          const cups = cupsByDate.get(d);
          const water =
            base.waterGlasses != null && cups != null
              ? Math.max(base.waterGlasses, cups)
              : (base.waterGlasses ?? cups ?? null);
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
        return c.json({ data: payload, error: null }, 200);
      } catch {
        return c.json(
          {
            data: null,
            error: { code: 'CHECKIN_YEAR_ERROR', message: 'Could not load your trackers.' },
          },
          500
        );
      }
    });
}
