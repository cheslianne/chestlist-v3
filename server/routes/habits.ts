import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/authJwt.ts';
import type { GrowthStore } from '../services/growthStore.ts';
import type { LifeStore } from '../services/lifeStore.ts';
import { addCalendarDays, getManilaDateString } from '../../src/domain/dates.ts';
import {
  computeMonthlyHabitAnalytics,
  computeYearlyHabitDashboard,
  getDaysInMonth,
  getHabitTreeStage,
  MAX_ACTIVE_DAILY_HABITS,
  MAX_ACTIVE_MONTHLY_HABITS,
  MAX_ACTIVE_YEARLY_HABITS,
  normalizeDaysOfWeek,
} from '../../src/domain/habits.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CADENCES = ['daily', 'weekly', 'monthly', 'yearly'] as const;
const LIFE_AREAS = ['finances', 'career', 'growth', 'health', 'relationships', 'home'] as const;

const createHabitSchema = z.object({
  title: z.string().trim().min(1).max(140),
  cadence: z.enum(CADENCES).optional().default('daily'),
  weeklyGoalCount: z.number().int().min(1).max(7).optional().default(5),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).nullable().optional(),
  lifeArea: z.enum(LIFE_AREAS).optional().default('growth'),
  icon: z.string().trim().min(1).max(40).optional().default('sprout'),
  color: z.string().trim().min(3).max(24).optional().default('#6D8C54'),
});

const updateHabitSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  cadence: z.enum(CADENCES).optional(),
  weeklyGoalCount: z.number().int().min(1).max(7).optional(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).nullable().optional(),
  lifeArea: z.enum(LIFE_AREAS).optional(),
  icon: z.string().trim().min(1).max(40).optional(),
  color: z.string().trim().min(3).max(24).optional(),
  isArchived: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

const tickHabitSchema = z.object({
  logDate: z.string().regex(DATE_RE).optional(),
  completed: z.boolean(),
  durationMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  note: z.string().max(400).optional(),
});

const monthlyNotesSchema = z.object({
  learnings: z.array(z.string().trim().min(1).max(240)).max(25).optional(),
  habitReflection: z.string().max(1500).optional(),
  moodReflection: z.string().max(1500).optional(),
  reminders: z.array(z.string().trim().min(1).max(180)).max(20).optional(),
});

export function createHabitsRouter(options: {
  growthStore: GrowthStore;
  lifeStore: LifeStore;
  authJwt: RequestHandler;
}): Router {
  const { growthStore, lifeStore, authJwt } = options;
  const router = Router();

  // 1. List Habits
  router.get('/', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const includeArchived = req.query.includeArchived !== 'false';
      const habits = await growthStore.listHabits(req.authUser!.id, includeArchived);
      res.json({ data: { habits }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'HABITS_LIST_ERROR', message: 'Could not load your habits.' },
      });
    }
  });

  // 2. Create Habit
  router.post('/', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createHabitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: {
          code: 'INVALID_HABIT',
          message: parsed.error.issues[0]?.message || 'Please enter a habit name.',
        },
      });
      return;
    }

    try {
      const userId = req.authUser!.id;
      const existing = await growthStore.listHabits(userId, false);
      const sameCadenceCount = existing.filter((h) => h.cadence === parsed.data.cadence).length;

      if (parsed.data.cadence === 'daily' && sameCadenceCount >= MAX_ACTIVE_DAILY_HABITS) {
        res.status(400).json({
          data: null,
          error: {
            code: 'HABIT_LIMIT_REACHED',
            message: `You can keep up to ${MAX_ACTIVE_DAILY_HABITS} active daily habits at once. Archive one first to make room.`,
          },
        });
        return;
      }
      if (parsed.data.cadence === 'monthly' && sameCadenceCount >= MAX_ACTIVE_MONTHLY_HABITS) {
        res.status(400).json({
          data: null,
          error: {
            code: 'HABIT_LIMIT_REACHED',
            message: `You can keep up to ${MAX_ACTIVE_MONTHLY_HABITS} active monthly habits at once.`,
          },
        });
        return;
      }
      if (parsed.data.cadence === 'yearly' && sameCadenceCount >= MAX_ACTIVE_YEARLY_HABITS) {
        res.status(400).json({
          data: null,
          error: {
            code: 'HABIT_LIMIT_REACHED',
            message: `You can keep up to ${MAX_ACTIVE_YEARLY_HABITS} active yearly habits at once.`,
          },
        });
        return;
      }

      // Pick days (ADR-041): only daily habits use them; the weekly goal follows the days.
      const daysOfWeek =
        parsed.data.cadence === 'daily' ? normalizeDaysOfWeek(parsed.data.daysOfWeek ?? null) : null;
      const habit = await growthStore.createHabit(userId, {
        ...parsed.data,
        daysOfWeek,
        weeklyGoalCount: daysOfWeek ? daysOfWeek.length : parsed.data.weeklyGoalCount,
        isArchived: false,
      });
      res.status(201).json({ data: { habit }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'HABIT_CREATE_ERROR', message: 'Could not create habit.' },
      });
    }
  });

  // 3. Monthly Habit Grid + Daily Forest + Weekly Bars + Momentum Rings
  router.get('/monthly', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.authUser!.id;
      const todayStr = getManilaDateString();
      const year = Math.max(2020, Math.min(2100, Number(req.query.year) || Number(todayStr.slice(0, 4))));
      const month = Math.max(1, Math.min(12, Number(req.query.month) || Number(todayStr.slice(5, 7))));

      const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
      const daysInMonth = getDaysInMonth(year, month);
      const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
      // Fetch extra history for cross-month streaks plus the full selected year so Yearly Q1–Q4 ticks always display
      const lookbackStart = addCalendarDays(monthStart, -60);
      const yearStart = `${year}-01-01`;
      const yearEnd = `${year}-12-31`;
      const queryStart = lookbackStart < yearStart ? lookbackStart : yearStart;
      let queryEnd = monthEnd > todayStr ? monthEnd : todayStr;
      if (yearEnd > queryEnd) queryEnd = yearEnd;

      const [habits, logs, monthlyLearning] = await Promise.all([
        growthStore.listHabits(userId, true),
        growthStore.listHabitLogs(userId, queryStart, queryEnd),
        growthStore.getMonthlyLearning(userId, year, month),
      ]);

      const analytics = computeMonthlyHabitAnalytics({
        habits,
        logs,
        year,
        month,
        todayStr,
      });

      res.json({
        data: {
          year,
          month,
          todayStr,
          habits,
          logs,
          analytics,
          monthlyLearning,
        },
        error: null,
      });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'HABITS_MONTHLY_ERROR', message: 'Could not load monthly habit tracker.' },
      });
    }
  });

  // 4. Monthly Learning, Reflections & Reminders
  router.put(
    '/monthly/:year/:month/notes',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      const year = Number(req.params.year);
      const month = Number(req.params.month);
      if (!Number.isInteger(year) || year < 2020 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
        res.status(400).json({
          data: null,
          error: { code: 'INVALID_MONTH', message: 'Please provide a valid year and month.' },
        });
        return;
      }

      const parsed = monthlyNotesSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          data: null,
          error: { code: 'INVALID_MONTHLY_NOTES', message: 'Please check your monthly notes.' },
        });
        return;
      }

      try {
        const monthlyLearning = await growthStore.upsertMonthlyLearning(
          req.authUser!.id,
          year,
          month,
          parsed.data
        );
        res.json({ data: { monthlyLearning }, error: null });
      } catch {
        res.status(500).json({
          data: null,
          error: { code: 'MONTHLY_NOTES_SAVE_ERROR', message: 'Could not save monthly notes.' },
        });
      }
    }
  );

  // 5. Yearly Dashboard (12 Monthly Trees + Year in Numbers + Sleep & Mood Breakdown)
  router.get('/yearly/:year', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const todayStr = getManilaDateString();
    const year = Number(req.params.year) || Number(todayStr.slice(0, 4));
    if (!Number.isInteger(year) || year < 2020 || year > 2100) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_YEAR', message: 'Please choose a valid year.' },
      });
      return;
    }

    try {
      const userId = req.authUser!.id;
      const fromDate = `${year}-01-01`;
      const toDate = `${year}-12-31`;

      const [habits, logs, energyLogs] = await Promise.all([
        growthStore.listHabits(userId, true),
        growthStore.listHabitLogs(userId, fromDate, toDate),
        lifeStore.listDailyEnergyLogs(userId, fromDate, toDate),
      ]);

      const dashboard = computeYearlyHabitDashboard({
        habits,
        logs,
        energyLogs,
        year,
        todayStr,
      });

      res.json({ data: { dashboard }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'HABITS_YEARLY_ERROR', message: 'Could not load yearly habit overview.' },
      });
    }
  });

  // 6. One-Click Habit Tick / Untick + Recalculated Tree Stage
  router.put('/:id/tick', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = tickHabitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_TICK', message: 'Please provide a valid tick payload.' },
      });
      return;
    }

    try {
      const userId = req.authUser!.id;
      const habitId = String(req.params.id || '');
      const habits = await growthStore.listHabits(userId, true);
      const targetHabit = habits.find((h) => h.id === habitId);
      if (!targetHabit) {
        res.status(404).json({
          data: null,
          error: { code: 'HABIT_NOT_FOUND', message: 'Habit not found.' },
        });
        return;
      }

      const logDate = parsed.data.logDate || getManilaDateString();
      const log = await growthStore.upsertHabitLog(userId, {
        habitId,
        logDate,
        completed: parsed.data.completed,
        durationMinutes: parsed.data.durationMinutes,
        note: parsed.data.note,
      });

      // Compute fresh day bloom stage for immediate UI response
      const activeDaily = habits.filter((h) => h.cadence === 'daily' && !h.isArchived);
      const dayLogs = await growthStore.listHabitLogs(userId, logDate, logDate);
      const doneCount = activeDaily.filter((h) =>
        dayLogs.some((l) => l.habitId === h.id && l.completed)
      ).length;
      const dayPct =
        activeDaily.length === 0 ? 0 : Math.round((doneCount / activeDaily.length) * 100);
      const dayTree = getHabitTreeStage(dayPct);

      res.json({
        data: {
          log,
          dayPct,
          dayTree,
        },
        error: null,
      });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'HABIT_TICK_ERROR', message: 'Could not update habit check.' },
      });
    }
  });

  // 7. Update & Delete Habit
  router.patch('/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateHabitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_HABIT_UPDATE', message: 'Invalid habit update.' },
      });
      return;
    }

    try {
      const patch: Parameters<GrowthStore['updateHabit']>[2] = { ...parsed.data };
      if (parsed.data.daysOfWeek !== undefined) {
        const days = normalizeDaysOfWeek(parsed.data.daysOfWeek);
        patch.daysOfWeek = days;
        if (days) patch.weeklyGoalCount = days.length;
      }
      if (parsed.data.cadence !== undefined && parsed.data.cadence !== 'daily') {
        patch.daysOfWeek = null;
      }
      const habit = await growthStore.updateHabit(
        req.authUser!.id,
        String(req.params.id || ''),
        patch
      );
      if (!habit) {
        res.status(404).json({
          data: null,
          error: { code: 'HABIT_NOT_FOUND', message: 'Habit not found.' },
        });
        return;
      }
      res.json({ data: { habit }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'HABIT_UPDATE_ERROR', message: 'Could not update habit.' },
      });
    }
  });

  router.delete('/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const deleted = await growthStore.deleteHabit(req.authUser!.id, String(req.params.id || ''));
      if (!deleted) {
        res.status(404).json({
          data: null,
          error: { code: 'HABIT_NOT_FOUND', message: 'Habit not found.' },
        });
        return;
      }
      res.json({ data: { deleted: true }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'HABIT_DELETE_ERROR', message: 'Could not delete habit.' },
      });
    }
  });

  return router;
}
