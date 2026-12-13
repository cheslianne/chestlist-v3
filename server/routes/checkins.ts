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
import { focusMinutesByCategory } from '../../src/domain/focus.ts';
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
  DailyEnergyLog,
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
async function hydrationFor(lifeStore: LifeStore, userId: string, date: string) {
  const plan = await lifeStore.getDailyPlan(userId, date).catch(() => null);
  return plan && plan.hydrationCups > 0 ? plan.hydrationCups : null;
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
      const [checkin, log, streak, recent, cups] = await Promise.all([
        checkinStore.getCheckin(userId, date),
        lifeStore.getDailyEnergyLog(userId, date).catch(() => null),
        streakOf(userId),
        checkinStore
          .listCheckins(userId, addCalendarDays(date, -120), addCalendarDays(date, -1))
          .catch(() => []),
        hydrationFor(lifeStore, userId, date),
      ]);
      const lastBookTitle = [...recent].reverse().find((c) => c.bookTitle)?.bookTitle ?? '';
      const payload: CheckinDayPayload = {
        checkin: checkin ?? emptyCheckin(date),
        auto: autoFrom(log, cups),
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

      // One water count: the check-in's water is the Planner's Hydration Tracker.
      if (typeof rest.waterGlasses === 'number') {
        await lifeStore
          .upsertDailyPlan(userId, date, { hydrationCups: Math.min(20, rest.waterGlasses) })
          .catch(() => null);
      }

      // Finishing tonight's check-in for the first time counts as Chesty's daily check-in.
      let starsAwarded = 0;
      if (part === 'night' && date === today && !before?.nightDoneAt) {
        starsAwarded =
          (await performCalmCheckin(phaseFStore, userId).catch(() => null))?.starsAwarded ?? 0;
      }
      const [log, streak, cups] = await Promise.all([
        lifeStore.getDailyEnergyLog(userId, date).catch(() => null),
        streakOf(userId),
        hydrationFor(lifeStore, userId, date),
      ]);
      const payload: CheckinDayPayload = {
        checkin: saved,
        auto: autoFrom(log, cups),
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
      const [checkins, logs, habits, habitLogs, focusSessions, plans] = await Promise.all([
        checkinStore.listCheckins(userId, from, to),
        lifeStore.listDailyEnergyLogs(userId, from, to).catch(() => [] as DailyEnergyLog[]),
        growthStore?.listHabits(userId, false).catch(() => []) ?? Promise.resolve([]),
        growthStore?.listHabitLogs(userId, from, to).catch(() => []) ?? Promise.resolve([]),
        lifeStore.listFocusSessionsRange(userId, from, to).catch(() => []),
        lifeStore.listDailyPlans(userId, from, to).catch(() => []),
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
      ]);
      const checkinByDate = new Map(checkins.map((c) => [c.logDate, c]));
      const days = [...dates].sort().map((d) => {
        const log = logByDate.get(d);
        const base = checkinByDate.get(d) ?? emptyCheckin(d);
        const water = base.waterGlasses ?? cupsByDate.get(d) ?? null;
        return toGridDay(
          { ...base, waterGlasses: water },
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
