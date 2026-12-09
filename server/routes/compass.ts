import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/authJwt.ts';
import type { GrowthStore } from '../services/growthStore.ts';
import { getManilaDateString } from '../../src/domain/dates.ts';
import {
  computeGoalProgress,
  computeSixAreaGoalSummary,
  computeYearGoalDonut,
} from '../../src/domain/goals.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LIFE_AREAS = ['finances', 'career', 'growth', 'health', 'relationships', 'home'] as const;
const DIMENSIONS = [
  'current_reality',
  'ideal_vision',
  'non_negotiable',
  'challenge',
  'opportunity',
] as const;
const GOAL_STATUSES = ['not_started', 'in_progress', 'achieved'] as const;

const createCompassSchema = z.object({
  lifeArea: z.enum(LIFE_AREAS),
  dimension: z.enum(DIMENSIONS),
  title: z.string().trim().min(1).max(160),
  description: z.string().max(600).optional().default(''),
  icon: z.string().trim().max(40).optional().default('compass'),
});

const updateCompassSchema = z.object({
  lifeArea: z.enum(LIFE_AREAS).optional(),
  dimension: z.enum(DIMENSIONS).optional(),
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().max(600).optional(),
  icon: z.string().trim().max(40).optional(),
});

const createGoalSchema = z.object({
  title: z.string().trim().min(1).max(180),
  lifeArea: z.enum(LIFE_AREAS),
  year: z.number().int().min(2020).max(2100).optional(),
  month: z.number().int().min(1).max(12).nullable().optional().default(null),
  status: z.enum(GOAL_STATUSES).optional().default('not_started'),
  targetDate: z.string().regex(DATE_RE).nullable().optional().default(null),
});

const updateGoalSchema = z.object({
  title: z.string().trim().min(1).max(180).optional(),
  lifeArea: z.enum(LIFE_AREAS).optional(),
  year: z.number().int().min(2020).max(2100).optional(),
  month: z.number().int().min(1).max(12).nullable().optional(),
  status: z.enum(GOAL_STATUSES).optional(),
  targetDate: z.string().regex(DATE_RE).nullable().optional(),
});

const createSubgoalSchema = z.object({
  title: z.string().trim().min(1).max(180),
});

const updateSubgoalSchema = z.object({
  title: z.string().trim().min(1).max(180).optional(),
  completed: z.boolean().optional(),
});

const visionYearSchema = z.object({
  wordOfYear: z.string().max(80).optional(),
  yearlyFocus: z.string().max(260).optional(),
  bigVision: z.array(z.string().trim().min(1).max(220)).max(12).optional(),
  nonNegotiables: z.array(z.string().trim().min(1).max(220)).max(12).optional(),
  gratitudeIntentions: z.array(z.string().trim().min(1).max(220)).max(12).optional(),
});

export function createCompassRouter(options: {
  growthStore: GrowthStore;
  authJwt: RequestHandler;
}): Router {
  const { growthStore, authJwt } = options;
  const router = Router();

  // 1. Life Compass Items CRUD
  router.get('/compass/items', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const items = await growthStore.listCompassItems(req.authUser!.id);
      res.json({ data: { items }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'COMPASS_LIST_ERROR', message: 'Could not load Life Compass.' },
      });
    }
  });

  router.post('/compass/items', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createCompassSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_COMPASS_ITEM', message: 'Please enter a title and life area.' },
      });
      return;
    }

    try {
      const item = await growthStore.createCompassItem(req.authUser!.id, parsed.data);
      res.status(201).json({ data: { item }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'COMPASS_CREATE_ERROR', message: 'Could not save compass card.' },
      });
    }
  });

  router.patch('/compass/items/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateCompassSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_COMPASS_UPDATE', message: 'Invalid compass update.' },
      });
      return;
    }

    try {
      const item = await growthStore.updateCompassItem(
        req.authUser!.id,
        String(req.params.id || ''),
        parsed.data
      );
      if (!item) {
        res.status(404).json({
          data: null,
          error: { code: 'COMPASS_ITEM_NOT_FOUND', message: 'Compass card not found.' },
        });
        return;
      }
      res.json({ data: { item }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'COMPASS_UPDATE_ERROR', message: 'Could not update compass card.' },
      });
    }
  });

  router.delete('/compass/items/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const deleted = await growthStore.deleteCompassItem(
        req.authUser!.id,
        String(req.params.id || '')
      );
      if (!deleted) {
        res.status(404).json({
          data: null,
          error: { code: 'COMPASS_ITEM_NOT_FOUND', message: 'Compass card not found.' },
        });
        return;
      }
      res.json({ data: { deleted: true }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'COMPASS_DELETE_ERROR', message: 'Could not remove compass card.' },
      });
    }
  });

  // 2. Goals & Sub-Goals + 6-Area Summary + Year Donut + Word of the Year
  router.get('/compass/goals', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.authUser!.id;
      const currentYear = Number(getManilaDateString().slice(0, 4));
      const year = Math.max(2020, Math.min(2100, Number(req.query.year) || currentYear));

      const [goals, compassItems, visionYear] = await Promise.all([
        growthStore.listGoals(userId, year),
        growthStore.listCompassItems(userId),
        growthStore.getVisionYear(userId, year),
      ]);

      const allSubgoals = goals.flatMap((g) => g.subgoals);
      const sixAreaSummary = computeSixAreaGoalSummary(goals, allSubgoals);
      const yearDonut = computeYearGoalDonut(goals);

      res.json({
        data: {
          year,
          goals,
          compassItems,
          visionYear,
          sixAreaSummary,
          yearDonut,
        },
        error: null,
      });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'GOALS_FETCH_ERROR', message: 'Could not load your goals.' },
      });
    }
  });

  router.post('/compass/goals', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createGoalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_GOAL', message: 'Please enter a goal title and area of life.' },
      });
      return;
    }

    try {
      const year = parsed.data.year ?? Number(getManilaDateString().slice(0, 4));
      const goal = await growthStore.createGoal(req.authUser!.id, {
        ...parsed.data,
        year,
      });
      res.status(201).json({ data: { goal }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'GOAL_CREATE_ERROR', message: 'Could not create goal.' },
      });
    }
  });

  router.patch('/compass/goals/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateGoalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_GOAL_UPDATE', message: 'Invalid goal update.' },
      });
      return;
    }

    try {
      const goal = await growthStore.updateGoal(
        req.authUser!.id,
        String(req.params.id || ''),
        parsed.data
      );
      if (!goal) {
        res.status(404).json({
          data: null,
          error: { code: 'GOAL_NOT_FOUND', message: 'Goal not found.' },
        });
        return;
      }
      res.json({ data: { goal }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'GOAL_UPDATE_ERROR', message: 'Could not update goal.' },
      });
    }
  });

  router.delete('/compass/goals/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const deleted = await growthStore.deleteGoal(req.authUser!.id, String(req.params.id || ''));
      if (!deleted) {
        res.status(404).json({
          data: null,
          error: { code: 'GOAL_NOT_FOUND', message: 'Goal not found.' },
        });
        return;
      }
      res.json({ data: { deleted: true }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'GOAL_DELETE_ERROR', message: 'Could not delete goal.' },
      });
    }
  });

  // 3. Sub-Goals CRUD (auto-syncs parent goal status when sub-goals change)
  router.post(
    '/compass/goals/:goalId/subgoals',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = createSubgoalSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          data: null,
          error: { code: 'INVALID_SUBGOAL', message: 'Please enter a sub-goal step.' },
        });
        return;
      }

      try {
        const userId = req.authUser!.id;
        const goalId = String(req.params.goalId || '');
        const subgoal = await growthStore.createSubgoal(userId, goalId, parsed.data.title);
        if (!subgoal) {
          res.status(404).json({
            data: null,
            error: { code: 'GOAL_NOT_FOUND', message: 'Goal not found.' },
          });
          return;
        }
        res.status(201).json({ data: { subgoal }, error: null });
      } catch {
        res.status(500).json({
          data: null,
          error: { code: 'SUBGOAL_CREATE_ERROR', message: 'Could not add sub-goal.' },
        });
      }
    }
  );

  router.patch(
    '/compass/subgoals/:id',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = updateSubgoalSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          data: null,
          error: { code: 'INVALID_SUBGOAL_UPDATE', message: 'Invalid sub-goal update.' },
        });
        return;
      }

      try {
        const userId = req.authUser!.id;
        const subgoal = await growthStore.updateSubgoal(
          userId,
          String(req.params.id || ''),
          parsed.data
        );
        if (!subgoal) {
          res.status(404).json({
            data: null,
            error: { code: 'SUBGOAL_NOT_FOUND', message: 'Sub-goal not found.' },
          });
          return;
        }

        // Keep parent goal status smoothly aligned with subgoal completion
        const goals = await growthStore.listGoals(userId);
        const parent = goals.find((g) => g.id === subgoal.goalId);
        if (parent) {
          const { suggestedStatus } = computeGoalProgress(parent, parent.subgoals);
          if (suggestedStatus !== parent.status) {
            await growthStore.updateGoal(userId, parent.id, { status: suggestedStatus });
          }
        }

        res.json({ data: { subgoal }, error: null });
      } catch {
        res.status(500).json({
          data: null,
          error: { code: 'SUBGOAL_UPDATE_ERROR', message: 'Could not update sub-goal.' },
        });
      }
    }
  );

  router.delete(
    '/compass/subgoals/:id',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const deleted = await growthStore.deleteSubgoal(
          req.authUser!.id,
          String(req.params.id || '')
        );
        if (!deleted) {
          res.status(404).json({
            data: null,
            error: { code: 'SUBGOAL_NOT_FOUND', message: 'Sub-goal not found.' },
          });
          return;
        }
        res.json({ data: { deleted: true }, error: null });
      } catch {
        res.status(500).json({
          data: null,
          error: { code: 'SUBGOAL_DELETE_ERROR', message: 'Could not delete sub-goal.' },
        });
      }
    }
  );

  // 4. Word of the Year & Yearly Focus
  router.get('/vision/:year', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const year = Number(req.params.year) || Number(getManilaDateString().slice(0, 4));
    try {
      const visionYear = await growthStore.getVisionYear(req.authUser!.id, year);
      res.json({ data: { visionYear }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'VISION_FETCH_ERROR', message: 'Could not load Word of the Year.' },
      });
    }
  });

  router.put('/vision/:year', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const year = Number(req.params.year);
    if (!Number.isInteger(year) || year < 2020 || year > 2100) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_YEAR', message: 'Please provide a valid year.' },
      });
      return;
    }

    const parsed = visionYearSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_VISION', message: 'Please check your yearly focus fields.' },
      });
      return;
    }

    try {
      const visionYear = await growthStore.upsertVisionYear(req.authUser!.id, year, parsed.data);
      res.json({ data: { visionYear }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'VISION_SAVE_ERROR', message: 'Could not save Word of the Year.' },
      });
    }
  });

  return router;
}
