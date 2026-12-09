import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/authJwt.ts';
import type { LifeStore } from '../services/lifeStore.ts';
import { addCalendarDays, getManilaDateString, getManilaWeekBounds } from '../../src/domain/dates.ts';
import { computePersonalPatternStats } from '../../src/domain/energy.ts';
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

export function createPlannerRouter(options: {
  store: LifeStore;
  authJwt: RequestHandler;
}): Router {
  const { store, authJwt } = options;
  const router = Router();

  // 1. Planner Unified Dashboard
  router.get('/planner/dashboard', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.authUser!.id;
      const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const date = DATE_RE.test(rawDate) ? rawDate : getManilaDateString();
      const { weekStart, weekEnd, isSunday } = getManilaWeekBounds(date);

      const [dailyPlan, weekBlocks, tasks, projects, thisWeekReview] = await Promise.all([
        store.getDailyPlan(userId, date),
        store.listTimeBlocks(userId, weekStart, weekEnd),
        store.listTasks(userId),
        store.listProjects(userId),
        store.getWeeklyReview(userId, weekStart),
      ]);

      const todayBlocks = sortTimeBlocks(weekBlocks.filter((b) => b.planDate === date));
      const queues = categorizeSmartQueues(tasks, date);
      const priorityBuckets = bucketTasksByPriority(tasks);
      const projectsWithProgress = projects.map((project) => ({
        ...project,
        progress: computeProjectProgress(project, tasks, date),
      }));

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
          tasks,
          queues,
          priorityBuckets,
          projects: projectsWithProgress,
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

  return router;
}
