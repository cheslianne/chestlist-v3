/**
 * Achievements (trophy shelf), Cravings vs actual buys (ADR-031), and Sealed Future Letters.
 *   /api/v1/achievements      GET, POST, PUT /:id, DELETE /:id
 *   /api/v1/cravings          GET ?year=, POST, PUT /:id/decision, DELETE /:id
 *   /api/v1/letters/:year     GET, PUT
 */
import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  ACHIEVEMENT_KINDS,
  canWriteLetterFor,
  computeCravingTotals,
  countWords,
  letterOpensOn,
  MAX_ACHIEVEMENT_NOTE,
  MAX_ACHIEVEMENT_TITLE,
  MAX_CRAVING_ITEM,
  MAX_CRAVING_PRICE,
  MAX_LETTER_LENGTH,
  MAX_PROOF_URL,
  normalizeProofUrl,
} from '@chestlist/domain/achievementsCravings';
import type { AchievementKind, FutureLetterStatus } from '@chestlist/domain/types';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import {
  buildProofPhotoKey,
  isOwnProofPhotoKey,
  type ExtrasStore,
} from '../../services/extrasStore.ts';
import { createHonoAuthMiddleware, createValidationHook, type HonoAuthEnv } from '../middleware.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KIND_KEYS = ACHIEVEMENT_KINDS.map((k) => k.key) as [AchievementKind, ...AchievementKind[]];

const achievementSchema = z.object({
  title: z.string().trim().min(1).max(MAX_ACHIEVEMENT_TITLE),
  kind: z.enum(KIND_KEYS).optional().default('milestone'),
  achievedOn: z.string().regex(DATE_RE),
  proofUrl: z.string().max(MAX_PROOF_URL).nullable().optional(),
  note: z.string().max(MAX_ACHIEVEMENT_NOTE).optional().default(''),
});

/** Same cap as other memory photos: one WebP of at most 500 KB (ADR-063). */
const PROOF_PHOTO_MAX_BYTES = 524_288;
const proofPhotoUploadSchema = z.object({
  mimeType: z.literal('image/webp'),
  byteSize: z.number().int().positive().max(PROOF_PHOTO_MAX_BYTES),
});
const proofPhotoCommitSchema = z.object({
  storageKey: z.string().min(10).max(200),
  // Only used by the local in-memory store (no Supabase Storage); capped near 500 KB as base64.
  imageBase64: z.string().startsWith('data:image/webp;base64,').max(700_000).optional(),
});

const cravingSchema = z.object({
  item: z.string().trim().min(1).max(MAX_CRAVING_ITEM),
  price: z.number().min(0).max(MAX_CRAVING_PRICE),
  wantedOn: z.string().regex(DATE_RE).optional(),
});

const decisionSchema = z.object({
  status: z.enum(['waiting', 'bought', 'resisted']),
});

const letterBodySchema = z.object({
  body: z.string().trim().min(1).max(MAX_LETTER_LENGTH),
});

function parseLetterYear(raw: string): number | null {
  const y = Number(raw);
  return Number.isInteger(y) && y >= 2020 && y <= 2100 ? y : null;
}

export function createHonoExtrasRouter(options: {
  store: ExtrasStore;
  verifyToken: TokenVerifier;
}) {
  const { store, verifyToken } = options;
  const auth = createHonoAuthMiddleware(verifyToken);

  return (
    new Hono<HonoAuthEnv>()
      .use('/achievements/*', auth)
      .use('/cravings/*', auth)
      .use('/letters/*', auth)
      // ---------------- Achievements ----------------
      .get('/achievements', async (c) => {
        try {
          const achievements = await store.listAchievements(c.get('auth').userId);
          return c.json({ data: { achievements }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'ACHIEVEMENTS_LOAD_ERROR',
                message: 'Could not load your achievements.',
              },
            },
            500
          );
        }
      })
      .post(
        '/achievements',
        zValidator(
          'json',
          achievementSchema,
          createValidationHook(
            'INVALID_ACHIEVEMENT',
            'Please add a title and a date that is not in the future.'
          )
        ),
        async (c) => {
          const parsed = c.req.valid('json');
          if (parsed.achievedOn > getManilaDateString()) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'INVALID_ACHIEVEMENT',
                  message: 'Please add a title and a date that is not in the future.',
                },
              },
              400
            );
          }
          const proofUrl = normalizeProofUrl(parsed.proofUrl);
          if (proofUrl === 'invalid') {
            return c.json(
              {
                data: null,
                error: {
                  code: 'INVALID_PROOF_URL',
                  message: 'The proof link must start with https://',
                },
              },
              400
            );
          }
          try {
            const achievement = await store.createAchievement(c.get('auth').userId, {
              ...parsed,
              proofUrl,
              note: parsed.note.trim(),
            });
            return c.json({ data: { achievement }, error: null }, 201);
          } catch {
            return c.json(
              {
                data: null,
                error: {
                  code: 'ACHIEVEMENT_SAVE_ERROR',
                  message: 'Could not save that achievement.',
                },
              },
              500
            );
          }
        }
      )
      .put(
        '/achievements/:id',
        zValidator(
          'json',
          achievementSchema,
          createValidationHook(
            'INVALID_ACHIEVEMENT',
            'Please add a title and a date that is not in the future.'
          )
        ),
        async (c) => {
          const parsed = c.req.valid('json');
          if (parsed.achievedOn > getManilaDateString()) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'INVALID_ACHIEVEMENT',
                  message: 'Please add a title and a date that is not in the future.',
                },
              },
              400
            );
          }
          const proofUrl = normalizeProofUrl(parsed.proofUrl);
          if (proofUrl === 'invalid') {
            return c.json(
              {
                data: null,
                error: {
                  code: 'INVALID_PROOF_URL',
                  message: 'The proof link must start with https://',
                },
              },
              400
            );
          }
          try {
            const achievement = await store.updateAchievement(
              c.get('auth').userId,
              c.req.param('id'),
              {
                ...parsed,
                proofUrl,
                note: parsed.note.trim(),
              }
            );
            if (!achievement) {
              return c.json(
                {
                  data: null,
                  error: { code: 'NOT_FOUND', message: 'That achievement was not found.' },
                },
                404
              );
            }
            return c.json({ data: { achievement }, error: null }, 200);
          } catch {
            return c.json(
              {
                data: null,
                error: {
                  code: 'ACHIEVEMENT_SAVE_ERROR',
                  message: 'Could not save that achievement.',
                },
              },
              500
            );
          }
        }
      )
      // Proof photo (ADR-063): private upload link, then point the achievement at it.
      .post(
        '/achievements/:id/photo/upload-url',
        zValidator(
          'json',
          proofPhotoUploadSchema,
          createValidationHook('INVALID_PROOF_PHOTO', 'Use a WebP photo under 500 KB.')
        ),
        async (c) => {
          try {
            const storageKey = buildProofPhotoKey(
              c.get('auth').userId,
              c.req.param('id'),
              crypto.randomUUID()
            );
            const grant = await store.createProofPhotoUpload(storageKey);
            return c.json({ data: { storageKey, ...grant }, error: null }, 201);
          } catch {
            return c.json(
              {
                data: null,
                error: {
                  code: 'PROOF_UPLOAD_ERROR',
                  message: 'Could not start the upload. Try again.',
                },
              },
              500
            );
          }
        }
      )
      .put(
        '/achievements/:id/photo',
        zValidator(
          'json',
          proofPhotoCommitSchema,
          createValidationHook('INVALID_PROOF_PHOTO', 'The photo details are incomplete.')
        ),
        async (c) => {
          const userId = c.get('auth').userId;
          const id = c.req.param('id');
          const { storageKey, imageBase64 } = c.req.valid('json');
          if (!isOwnProofPhotoKey(userId, id, storageKey)) {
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
            const achievement = await store.setProofPhoto(userId, id, storageKey, imageBase64);
            if (!achievement) {
              return c.json(
                {
                  data: null,
                  error: { code: 'NOT_FOUND', message: 'That achievement was not found.' },
                },
                404
              );
            }
            return c.json({ data: { achievement }, error: null }, 200);
          } catch (err) {
            const missing = (err as { code?: string }).code === 'PROOF_PHOTO_MISSING';
            return c.json(
              {
                data: null,
                error: {
                  code: missing ? 'PROOF_PHOTO_MISSING' : 'PROOF_PHOTO_ERROR',
                  message: missing
                    ? 'The photo did not finish uploading. Try again.'
                    : 'Could not save the photo.',
                },
              },
              missing ? 400 : 500
            );
          }
        }
      )
      .delete('/achievements/:id/photo', async (c) => {
        try {
          const achievement = await store.setProofPhoto(
            c.get('auth').userId,
            c.req.param('id'),
            null
          );
          if (!achievement) {
            return c.json(
              {
                data: null,
                error: { code: 'NOT_FOUND', message: 'That achievement was not found.' },
              },
              404
            );
          }
          return c.json({ data: { achievement }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'PROOF_PHOTO_ERROR', message: 'Could not remove the photo.' },
            },
            500
          );
        }
      })
      .delete('/achievements/:id', async (c) => {
        try {
          const deleted = await store.deleteAchievement(c.get('auth').userId, c.req.param('id'));
          if (!deleted) {
            return c.json(
              {
                data: null,
                error: { code: 'NOT_FOUND', message: 'That achievement was not found.' },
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
                code: 'ACHIEVEMENT_DELETE_ERROR',
                message: 'Could not remove that achievement.',
              },
            },
            500
          );
        }
      })
      // ---------------- Cravings ----------------
      .get(
        '/cravings',
        zValidator(
          'query',
          z.object({ year: z.string().optional() }),
          createValidationHook('INVALID_YEAR', 'Invalid year.')
        ),
        async (c) => {
          const yearParam = c.req.valid('query').year;
          const year = Number(yearParam ?? getManilaDateString().slice(0, 4));
          if (!Number.isInteger(year) || year < 2020 || year > 2100) {
            return c.json(
              { data: null, error: { code: 'INVALID_YEAR', message: 'Invalid year.' } },
              400
            );
          }
          try {
            const cravings = await store.listCravings(c.get('auth').userId);
            return c.json(
              {
                data: {
                  cravings: cravings.filter(
                    (item) => item.wantedOn.startsWith(`${year}-`) || item.status === 'waiting'
                  ),
                  totals: computeCravingTotals(cravings, year),
                },
                error: null,
              },
              200
            );
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'CRAVINGS_LOAD_ERROR', message: 'Could not load your cravings.' },
              },
              500
            );
          }
        }
      )
      .post(
        '/cravings',
        zValidator(
          'json',
          cravingSchema,
          createValidationHook('INVALID_CRAVING', 'Please add what you want and its price.')
        ),
        async (c) => {
          const parsed = c.req.valid('json');
          const today = getManilaDateString();
          if ((parsed.wantedOn ?? today) > today) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'INVALID_CRAVING',
                  message: 'Please add what you want and its price.',
                },
              },
              400
            );
          }
          try {
            const craving = await store.createCraving(c.get('auth').userId, {
              item: parsed.item,
              price: Math.round(parsed.price * 100) / 100,
              wantedOn: parsed.wantedOn ?? today,
            });
            return c.json({ data: { craving }, error: null }, 201);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'CRAVING_SAVE_ERROR', message: 'Could not save that craving.' },
              },
              500
            );
          }
        }
      )
      .put(
        '/cravings/:id/decision',
        zValidator(
          'json',
          decisionSchema,
          createValidationHook('INVALID_DECISION', 'Choose bought, resisted or waiting.')
        ),
        async (c) => {
          const { status } = c.req.valid('json');
          try {
            const craving = await store.decideCraving(
              c.get('auth').userId,
              c.req.param('id'),
              status,
              status === 'waiting' ? null : getManilaDateString()
            );
            if (!craving) {
              return c.json(
                {
                  data: null,
                  error: { code: 'NOT_FOUND', message: 'That craving was not found.' },
                },
                404
              );
            }
            return c.json({ data: { craving }, error: null }, 200);
          } catch {
            return c.json(
              {
                data: null,
                error: { code: 'CRAVING_SAVE_ERROR', message: 'Could not update that craving.' },
              },
              500
            );
          }
        }
      )
      .delete('/cravings/:id', async (c) => {
        try {
          const deleted = await store.deleteCraving(c.get('auth').userId, c.req.param('id'));
          if (!deleted) {
            return c.json(
              { data: null, error: { code: 'NOT_FOUND', message: 'That craving was not found.' } },
              404
            );
          }
          return c.json({ data: { deleted: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'CRAVING_DELETE_ERROR', message: 'Could not remove that craving.' },
            },
            500
          );
        }
      })
      // ---------------- Letter to future me (sealed until December 1) ----------------
      .get('/letters/:year', async (c) => {
        const year = parseLetterYear(c.req.param('year'));
        if (!year) {
          return c.json(
            { data: null, error: { code: 'INVALID_YEAR', message: 'Invalid year.' } },
            400
          );
        }
        try {
          const today = getManilaDateString();
          const letter = await store.getLetter(c.get('auth').userId, year);
          const opensOn = letter?.opensOn ?? letterOpensOn(year);
          const isOpen = today >= opensOn;
          const status: FutureLetterStatus = {
            year,
            written: Boolean(letter),
            writtenOn: letter?.writtenOn ?? null,
            opensOn,
            isOpen,
            body: letter && isOpen ? letter.body : null,
            wordCount: letter && isOpen ? countWords(letter.body) : null,
          };
          return c.json({ data: status, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: { code: 'LETTER_LOAD_ERROR', message: 'Could not load your letter.' },
            },
            500
          );
        }
      })
      .put(
        '/letters/:year',
        zValidator(
          'json',
          letterBodySchema,
          createValidationHook(
            'INVALID_LETTER',
            `Write something (up to ${MAX_LETTER_LENGTH} characters).`
          )
        ),
        async (c) => {
          const year = parseLetterYear(c.req.param('year'));
          if (!year) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'INVALID_LETTER',
                  message: `Write something (up to ${MAX_LETTER_LENGTH} characters).`,
                },
              },
              400
            );
          }
          const { body } = c.req.valid('json');
          const today = getManilaDateString();
          if (!canWriteLetterFor(year, today)) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'LETTER_LOCKED',
                  message: `The ${year} letter can't be written now. Letters are written during their year and open on December 1.`,
                },
              },
              409
            );
          }
          try {
            await store.saveLetter(c.get('auth').userId, {
              year,
              body,
              writtenOn: today,
              opensOn: letterOpensOn(year),
            });
            const status: FutureLetterStatus = {
              year,
              written: true,
              writtenOn: today,
              opensOn: letterOpensOn(year),
              isOpen: false,
              body: null,
              wordCount: null,
            };
            return c.json({ data: status, error: null }, 200);
          } catch {
            return c.json(
              {
                data: null,
                error: {
                  code: 'LETTER_SAVE_ERROR',
                  message: 'Could not seal your letter. Please try again.',
                },
              },
              500
            );
          }
        }
      )
  );
}
