import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  computeGoalProgress,
  computeSixAreaGoalSummary,
  computeYearGoalDonut,
} from '@chestlist/domain/goals';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import {
  buildVisionPhotoKey,
  isOwnVisionPhotoKey,
  type GrowthStore,
} from '../../services/growthStore.ts';
import { createHonoAuthMiddleware, createValidationHook, type HonoAuthEnv } from '../middleware.ts';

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

/** Same cap as Bookshelf photos: one WebP of at most 500 KB (ADR-051). */
const VISION_PHOTO_MAX_BYTES = 524_288;

const visionPhotoUploadSchema = z.object({
  mimeType: z.literal('image/webp'),
  byteSize: z.number().int().positive().max(VISION_PHOTO_MAX_BYTES),
  width: z.number().int().positive().max(4096),
  height: z.number().int().positive().max(4096),
});

const visionPhotoCommitSchema = z.object({
  storageKey: z.string().min(10).max(200),
  // Only used by the local in-memory store (no Supabase Storage); capped near 500 KB as base64.
  imageBase64: z.string().startsWith('data:image/webp;base64,').max(700_000).optional(),
});

const parseYear = (raw: string): number | null => {
  const year = Number(raw);
  return Number.isInteger(year) && year >= 2020 && year <= 2100 ? year : null;
};

export function createHonoCompassRouter(options: {
  growthStore: GrowthStore;
  verifyToken: TokenVerifier;
}) {
  const { growthStore, verifyToken } = options;
  const auth = createHonoAuthMiddleware(verifyToken);

  return (
    new Hono<HonoAuthEnv>()
      .use('/compass/*', auth)
      .use('/vision/*', auth)
      // 1. Life Compass Items CRUD
      .get('/compass/items', async (c) => {
        try {
          const items = await growthStore.listCompassItems(c.get('auth').userId);
          return c.json({ data: { items }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'COMPASS_LIST_ERROR', message: 'Could not load Life Compass.' },
            },
            500
          );
        }
      })
      .post(
        '/compass/items',
        zValidator(
          'json',
          createCompassSchema,
          createValidationHook('INVALID_COMPASS_ITEM', 'Please enter a title and life area.')
        ),
        async (c) => {
          try {
            const item = await growthStore.createCompassItem(
              c.get('auth').userId,
              c.req.valid('json')
            );
            return c.json({ data: { item }, error: null }, 201);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'COMPASS_CREATE_ERROR', message: 'Could not save compass card.' },
              },
              500
            );
          }
        }
      )
      .patch(
        '/compass/items/:id',
        zValidator(
          'json',
          updateCompassSchema,
          createValidationHook('INVALID_COMPASS_UPDATE', 'Invalid compass update.')
        ),
        async (c) => {
          try {
            const item = await growthStore.updateCompassItem(
              c.get('auth').userId,
              c.req.param('id') || '',
              c.req.valid('json')
            );
            if (!item) {
              return c.json(
                {
                  data: null,
                  error: { code: 'COMPASS_ITEM_NOT_FOUND', message: 'Compass card not found.' },
                },
                404
              );
            }
            return c.json({ data: { item }, error: null }, 200);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'COMPASS_UPDATE_ERROR', message: 'Could not update compass card.' },
              },
              500
            );
          }
        }
      )
      .delete('/compass/items/:id', async (c) => {
        try {
          const deleted = await growthStore.deleteCompassItem(
            c.get('auth').userId,
            c.req.param('id') || ''
          );
          if (!deleted) {
            return c.json(
              {
                data: null,
                error: { code: 'COMPASS_ITEM_NOT_FOUND', message: 'Compass card not found.' },
              },
              404
            );
          }
          return c.json({ data: { deleted: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'COMPASS_DELETE_ERROR', message: 'Could not remove compass card.' },
            },
            500
          );
        }
      })
      // 2. Goals & Sub-Goals + 6-Area Summary + Year Donut + Word of the Year
      .get('/compass/goals', async (c) => {
        try {
          const userId = c.get('auth').userId;
          const currentYear = Number(getManilaDateString().slice(0, 4));
          const year = Math.max(2020, Math.min(2100, Number(c.req.query('year')) || currentYear));

          const [goals, compassItems, visionYear] = await Promise.all([
            growthStore.listGoals(userId, year),
            growthStore.listCompassItems(userId),
            growthStore.getVisionYear(userId, year),
          ]);

          const allSubgoals = goals.flatMap((g) => g.subgoals);
          const sixAreaSummary = computeSixAreaGoalSummary(goals, allSubgoals);
          const yearDonut = computeYearGoalDonut(goals);

          return c.json(
            {
              data: {
                year,
                goals,
                compassItems,
                visionYear,
                sixAreaSummary,
                yearDonut,
              },
              error: null,
            },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'GOALS_FETCH_ERROR', message: 'Could not load your goals.' },
            },
            500
          );
        }
      })
      .post(
        '/compass/goals',
        zValidator(
          'json',
          createGoalSchema,
          createValidationHook('INVALID_GOAL', 'Please enter a goal title and area of life.')
        ),
        async (c) => {
          try {
            const body = c.req.valid('json');
            const year = body.year ?? Number(getManilaDateString().slice(0, 4));
            const goal = await growthStore.createGoal(c.get('auth').userId, { ...body, year });
            return c.json({ data: { goal }, error: null }, 201);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'GOAL_CREATE_ERROR', message: 'Could not create goal.' },
              },
              500
            );
          }
        }
      )
      .patch(
        '/compass/goals/:id',
        zValidator(
          'json',
          updateGoalSchema,
          createValidationHook('INVALID_GOAL_UPDATE', 'Invalid goal update.')
        ),
        async (c) => {
          try {
            const goal = await growthStore.updateGoal(
              c.get('auth').userId,
              c.req.param('id') || '',
              c.req.valid('json')
            );
            if (!goal) {
              return c.json(
                { data: null, error: { code: 'GOAL_NOT_FOUND', message: 'Goal not found.' } },
                404
              );
            }
            return c.json({ data: { goal }, error: null }, 200);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'GOAL_UPDATE_ERROR', message: 'Could not update goal.' },
              },
              500
            );
          }
        }
      )
      .delete('/compass/goals/:id', async (c) => {
        try {
          const deleted = await growthStore.deleteGoal(
            c.get('auth').userId,
            c.req.param('id') || ''
          );
          if (!deleted) {
            return c.json(
              { data: null, error: { code: 'GOAL_NOT_FOUND', message: 'Goal not found.' } },
              404
            );
          }
          return c.json({ data: { deleted: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'GOAL_DELETE_ERROR', message: 'Could not delete goal.' },
            },
            500
          );
        }
      })
      // 3. Sub-Goals CRUD (auto-syncs parent goal status when sub-goals change)
      .post(
        '/compass/goals/:goalId/subgoals',
        zValidator(
          'json',
          createSubgoalSchema,
          createValidationHook('INVALID_SUBGOAL', 'Please enter a sub-goal step.')
        ),
        async (c) => {
          try {
            const userId = c.get('auth').userId;
            const goalId = c.req.param('goalId') || '';
            const subgoal = await growthStore.createSubgoal(
              userId,
              goalId,
              c.req.valid('json').title
            );
            if (!subgoal) {
              return c.json(
                { data: null, error: { code: 'GOAL_NOT_FOUND', message: 'Goal not found.' } },
                404
              );
            }
            return c.json({ data: { subgoal }, error: null }, 201);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'SUBGOAL_CREATE_ERROR', message: 'Could not add sub-goal.' },
              },
              500
            );
          }
        }
      )
      .patch(
        '/compass/subgoals/:id',
        zValidator(
          'json',
          updateSubgoalSchema,
          createValidationHook('INVALID_SUBGOAL_UPDATE', 'Invalid sub-goal update.')
        ),
        async (c) => {
          try {
            const userId = c.get('auth').userId;
            const subgoal = await growthStore.updateSubgoal(
              userId,
              c.req.param('id') || '',
              c.req.valid('json')
            );
            if (!subgoal) {
              return c.json(
                {
                  data: null,
                  error: { code: 'SUBGOAL_NOT_FOUND', message: 'Sub-goal not found.' },
                },
                404
              );
            }

            const goals = await growthStore.listGoals(userId);
            const parent = goals.find((g) => g.id === subgoal.goalId);
            if (parent) {
              const { suggestedStatus } = computeGoalProgress(parent, parent.subgoals);
              if (suggestedStatus !== parent.status) {
                await growthStore.updateGoal(userId, parent.id, { status: suggestedStatus });
              }
            }

            return c.json({ data: { subgoal }, error: null }, 200);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'SUBGOAL_UPDATE_ERROR', message: 'Could not update sub-goal.' },
              },
              500
            );
          }
        }
      )
      .delete('/compass/subgoals/:id', async (c) => {
        try {
          const deleted = await growthStore.deleteSubgoal(
            c.get('auth').userId,
            c.req.param('id') || ''
          );
          if (!deleted) {
            return c.json(
              { data: null, error: { code: 'SUBGOAL_NOT_FOUND', message: 'Sub-goal not found.' } },
              404
            );
          }
          return c.json({ data: { deleted: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'SUBGOAL_DELETE_ERROR', message: 'Could not delete sub-goal.' },
            },
            500
          );
        }
      })
      // 4. Word of the Year & Yearly Focus
      .get('/vision/:year', async (c) => {
        const year = Number(c.req.param('year')) || Number(getManilaDateString().slice(0, 4));
        try {
          const visionYear = await growthStore.getVisionYear(c.get('auth').userId, year);
          return c.json({ data: { visionYear }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'VISION_FETCH_ERROR', message: 'Could not load Word of the Year.' },
            },
            500
          );
        }
      })
      .put(
        '/vision/:year',
        zValidator(
          'json',
          visionYearSchema,
          createValidationHook('INVALID_VISION', 'Please check your yearly focus fields.')
        ),
        async (c) => {
          const year = Number(c.req.param('year'));
          if (!Number.isInteger(year) || year < 2020 || year > 2100) {
            return c.json(
              {
                data: null,
                error: { code: 'INVALID_YEAR', message: 'Please provide a valid year.' },
              },
              400
            );
          }

          try {
            const visionYear = await growthStore.upsertVisionYear(
              c.get('auth').userId,
              year,
              c.req.valid('json')
            );
            return c.json({ data: { visionYear }, error: null }, 200);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'VISION_SAVE_ERROR', message: 'Could not save Word of the Year.' },
              },
              500
            );
          }
        }
      )
      // 5. Vision board photo (ADR-051): private upload link, then point the year at it.
      .post(
        '/vision/:year/photo/upload-url',
        zValidator(
          'json',
          visionPhotoUploadSchema,
          createValidationHook('INVALID_VISION_PHOTO', 'Use a WebP photo under 500 KB.')
        ),
        async (c) => {
          const year = parseYear(c.req.param('year'));
          if (year === null) {
            return c.json(
              {
                data: null,
                error: { code: 'INVALID_YEAR', message: 'Please provide a valid year.' },
              },
              400
            );
          }
          try {
            const storageKey = buildVisionPhotoKey(c.get('auth').userId, year, crypto.randomUUID());
            const grant = await growthStore.createVisionPhotoUpload(storageKey);
            return c.json({ data: { storageKey, ...grant }, error: null }, 201);
          } catch {
            return c.json(
              {
                data: null,
                error: {
                  code: 'VISION_UPLOAD_ERROR',
                  message: 'Could not start the upload. Try again.',
                },
              },
              500
            );
          }
        }
      )
      .put(
        '/vision/:year/photo',
        zValidator(
          'json',
          visionPhotoCommitSchema,
          createValidationHook('INVALID_VISION_PHOTO', 'The photo details are incomplete.')
        ),
        async (c) => {
          const year = parseYear(c.req.param('year'));
          const userId = c.get('auth').userId;
          const { storageKey, imageBase64 } = c.req.valid('json');
          if (year === null) {
            return c.json(
              {
                data: null,
                error: { code: 'INVALID_YEAR', message: 'Please provide a valid year.' },
              },
              400
            );
          }
          if (!isOwnVisionPhotoKey(userId, year, storageKey)) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'INVALID_STORAGE_SCOPE',
                  message: 'Storage path does not match your private account folder.',
                },
              },
              403
            );
          }
          try {
            const visionYear = await growthStore.setVisionPhoto(
              userId,
              year,
              storageKey,
              imageBase64
            );
            return c.json({ data: { visionYear }, error: null }, 200);
          } catch (err) {
            const missing = (err as { code?: string }).code === 'VISION_PHOTO_MISSING';
            return c.json(
              {
                data: null,
                error: missing
                  ? {
                      code: 'VISION_PHOTO_MISSING',
                      message: 'The photo did not finish uploading. Try again.',
                    }
                  : {
                      code: 'VISION_SAVE_ERROR',
                      message: 'Could not save your vision board. Try again.',
                    },
              },
              missing ? 409 : 500
            );
          }
        }
      )
  );
}
