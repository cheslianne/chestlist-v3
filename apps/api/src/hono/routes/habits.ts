import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import {
  computeMonthlyHabitAnalytics,
  computeYearlyHabitDashboard,
  getDaysInMonth,
  getHabitTreeStage,
  MAX_ACTIVE_DAILY_HABITS,
  MAX_ACTIVE_MONTHLY_HABITS,
  MAX_ACTIVE_YEARLY_HABITS,
  normalizeDaysOfWeek,
} from '@chestlist/domain/habits';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import type { GrowthStore } from '../../services/growthStore.ts';
import type { LifeStore } from '../../services/lifeStore.ts';
import { createHonoAuthMiddleware, createValidationHook, type HonoAuthEnv } from '../middleware.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CADENCES = ['daily', 'weekly', 'monthly', 'yearly'] as const;
const LIFE_AREAS = ['finances', 'career', 'growth', 'health', 'relationships', 'home'] as const;

const createHabitSchema = z.object({
  title: z.string().trim().min(1).max(140),
  cadence: z.enum(CADENCES).optional().default('daily'),
  weeklyGoalCount: z.number().int().min(1).max(7).optional().default(5),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).nullable().optional(),
  lifeArea: z.enum(LIFE_AREAS).optional().default('growth'),
  category: z.string().trim().min(1).max(40).nullable().optional().default(null),
  icon: z.string().trim().min(1).max(40).optional().default('sprout'),
  color: z.string().trim().min(3).max(24).optional().default('#6D8C54'),
});

const updateHabitSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  cadence: z.enum(CADENCES).optional(),
  weeklyGoalCount: z.number().int().min(1).max(7).optional(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).nullable().optional(),
  lifeArea: z.enum(LIFE_AREAS).optional(),
  category: z.string().trim().min(1).max(40).nullable().optional(),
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

export function createHonoHabitsRouter(options: {
  growthStore: GrowthStore;
  lifeStore: LifeStore;
  verifyToken: TokenVerifier;
}) {
  const { growthStore, lifeStore, verifyToken } = options;
  const auth = createHonoAuthMiddleware(verifyToken);

  return (
    new Hono<HonoAuthEnv>()
      .use('*', auth)
      // 1. List Habits
      .get('/', async (c) => {
        try {
          const includeArchived = c.req.query('includeArchived') !== 'false';
          const habits = await growthStore.listHabits(c.get('auth').userId, includeArchived);
          return c.json({ data: { habits }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'HABITS_LIST_ERROR', message: 'Could not load your habits.' },
            },
            500
          );
        }
      })
      // 2. Create Habit
      .post(
        '/',
        zValidator('json', createHabitSchema, (result, c) => {
          if (!result.success && 'error' in result) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'INVALID_HABIT',
                  message: result.error.issues[0]?.message || 'Please enter a habit name.',
                },
              },
              400
            );
          }
        }),
        async (c) => {
          try {
            const userId = c.get('auth').userId;
            const body = c.req.valid('json');
            const existing = await growthStore.listHabits(userId, false);
            const sameCadenceCount = existing.filter((h) => h.cadence === body.cadence).length;

            if (body.cadence === 'daily' && sameCadenceCount >= MAX_ACTIVE_DAILY_HABITS) {
              return c.json(
                {
                  data: null,
                  error: {
                    code: 'HABIT_LIMIT_REACHED',
                    message: `You can keep up to ${MAX_ACTIVE_DAILY_HABITS} active daily habits at once. Archive one first to make room.`,
                  },
                },
                400
              );
            }
            if (body.cadence === 'monthly' && sameCadenceCount >= MAX_ACTIVE_MONTHLY_HABITS) {
              return c.json(
                {
                  data: null,
                  error: {
                    code: 'HABIT_LIMIT_REACHED',
                    message: `You can keep up to ${MAX_ACTIVE_MONTHLY_HABITS} active monthly habits at once.`,
                  },
                },
                400
              );
            }
            if (body.cadence === 'yearly' && sameCadenceCount >= MAX_ACTIVE_YEARLY_HABITS) {
              return c.json(
                {
                  data: null,
                  error: {
                    code: 'HABIT_LIMIT_REACHED',
                    message: `You can keep up to ${MAX_ACTIVE_YEARLY_HABITS} active yearly habits at once.`,
                  },
                },
                400
              );
            }

            // Pick days (ADR-041): only daily habits use them; the weekly goal follows the days.
            const daysOfWeek =
              body.cadence === 'daily' ? normalizeDaysOfWeek(body.daysOfWeek ?? null) : null;
            const habit = await growthStore.createHabit(userId, {
              ...body,
              daysOfWeek,
              weeklyGoalCount: daysOfWeek ? daysOfWeek.length : body.weeklyGoalCount,
              isArchived: false,
            });
            return c.json({ data: { habit }, error: null }, 201);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'HABIT_CREATE_ERROR', message: 'Could not create habit.' },
              },
              500
            );
          }
        }
      )
      // 3. Monthly Habit Grid + Daily Forest + Weekly Bars + Momentum Rings
      .get('/monthly', async (c) => {
        try {
          const userId = c.get('auth').userId;
          const todayStr = getManilaDateString();
          const year = Math.max(
            2020,
            Math.min(2100, Number(c.req.query('year')) || Number(todayStr.slice(0, 4)))
          );
          const month = Math.max(
            1,
            Math.min(12, Number(c.req.query('month')) || Number(todayStr.slice(5, 7)))
          );

          const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
          const daysInMonth = getDaysInMonth(year, month);
          const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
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

          return c.json(
            {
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
            },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'HABITS_MONTHLY_ERROR',
                message: 'Could not load monthly habit tracker.',
              },
            },
            500
          );
        }
      })
      // 4. Monthly Learning, Reflections & Reminders
      .put(
        '/monthly/:year/:month/notes',
        zValidator(
          'json',
          monthlyNotesSchema,
          createValidationHook('INVALID_MONTHLY_NOTES', 'Please check your monthly notes.')
        ),
        async (c) => {
          const year = Number(c.req.param('year'));
          const month = Number(c.req.param('month'));
          if (
            !Number.isInteger(year) ||
            year < 2020 ||
            year > 2100 ||
            !Number.isInteger(month) ||
            month < 1 ||
            month > 12
          ) {
            return c.json(
              {
                data: null,
                error: { code: 'INVALID_MONTH', message: 'Please provide a valid year and month.' },
              },
              400
            );
          }

          try {
            const monthlyLearning = await growthStore.upsertMonthlyLearning(
              c.get('auth').userId,
              year,
              month,
              c.req.valid('json')
            );
            return c.json({ data: { monthlyLearning }, error: null }, 200);
          } catch {
            return c.json(
              {
                data: null,
                error: {
                  code: 'MONTHLY_NOTES_SAVE_ERROR',
                  message: 'Could not save monthly notes.',
                },
              },
              500
            );
          }
        }
      )
      // 5. Yearly Dashboard (12 Monthly Trees + Year in Numbers + Sleep & Mood Breakdown)
      .get('/yearly/:year', async (c) => {
        const todayStr = getManilaDateString();
        const year = Number(c.req.param('year')) || Number(todayStr.slice(0, 4));
        if (!Number.isInteger(year) || year < 2020 || year > 2100) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_YEAR', message: 'Please choose a valid year.' },
            },
            400
          );
        }

        try {
          const userId = c.get('auth').userId;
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

          return c.json({ data: { dashboard }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'HABITS_YEARLY_ERROR',
                message: 'Could not load yearly habit overview.',
              },
            },
            500
          );
        }
      })
      // 6. One-Click Habit Tick / Untick + Recalculated Tree Stage
      .put(
        '/:id/tick',
        zValidator(
          'json',
          tickHabitSchema,
          createValidationHook('INVALID_TICK', 'Please provide a valid tick payload.')
        ),
        async (c) => {
          try {
            const userId = c.get('auth').userId;
            const habitId = c.req.param('id') || '';
            const body = c.req.valid('json');
            const habits = await growthStore.listHabits(userId, true);
            const targetHabit = habits.find((h) => h.id === habitId);
            if (!targetHabit) {
              return c.json(
                { data: null, error: { code: 'HABIT_NOT_FOUND', message: 'Habit not found.' } },
                404
              );
            }

            const logDate = body.logDate || getManilaDateString();
            const log = await growthStore.upsertHabitLog(userId, {
              habitId,
              logDate,
              completed: body.completed,
              durationMinutes: body.durationMinutes,
              note: body.note,
            });

            const activeDaily = habits.filter((h) => h.cadence === 'daily' && !h.isArchived);
            const dayLogs = await growthStore.listHabitLogs(userId, logDate, logDate);
            const doneCount = activeDaily.filter((h) =>
              dayLogs.some((l) => l.habitId === h.id && l.completed)
            ).length;
            const dayPct =
              activeDaily.length === 0 ? 0 : Math.round((doneCount / activeDaily.length) * 100);
            const dayTree = getHabitTreeStage(dayPct);

            return c.json({ data: { log, dayPct, dayTree }, error: null }, 200);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'HABIT_TICK_ERROR', message: 'Could not update habit check.' },
              },
              500
            );
          }
        }
      )
      // 7. Update & Delete Habit
      .patch(
        '/:id',
        zValidator(
          'json',
          updateHabitSchema,
          createValidationHook('INVALID_HABIT_UPDATE', 'Invalid habit update.')
        ),
        async (c) => {
          try {
            const body = c.req.valid('json');
            const patch: Parameters<GrowthStore['updateHabit']>[2] = { ...body };
            if (body.daysOfWeek !== undefined) {
              const days = normalizeDaysOfWeek(body.daysOfWeek);
              patch.daysOfWeek = days;
              if (days) patch.weeklyGoalCount = days.length;
            }
            if (body.cadence !== undefined && body.cadence !== 'daily') {
              patch.daysOfWeek = null;
            }
            const habit = await growthStore.updateHabit(
              c.get('auth').userId,
              c.req.param('id') || '',
              patch
            );
            if (!habit) {
              return c.json(
                { data: null, error: { code: 'HABIT_NOT_FOUND', message: 'Habit not found.' } },
                404
              );
            }
            return c.json({ data: { habit }, error: null }, 200);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'HABIT_UPDATE_ERROR', message: 'Could not update habit.' },
              },
              500
            );
          }
        }
      )
      .delete('/:id', async (c) => {
        try {
          const deleted = await growthStore.deleteHabit(
            c.get('auth').userId,
            c.req.param('id') || ''
          );
          if (!deleted) {
            return c.json(
              { data: null, error: { code: 'HABIT_NOT_FOUND', message: 'Habit not found.' } },
              404
            );
          }
          return c.json({ data: { deleted: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'HABIT_DELETE_ERROR', message: 'Could not delete habit.' },
            },
            500
          );
        }
      })
  );
}
