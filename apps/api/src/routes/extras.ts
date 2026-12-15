/**
 * Achievements (trophy shelf) + Cravings vs actual buys (ADR-031).
 *   /api/v1/achievements      GET, POST, PUT /:id, DELETE /:id
 *   /api/v1/cravings          GET ?year=, POST, PUT /:id/decision, DELETE /:id
 */

import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';

import type { AuthenticatedRequest } from '../middleware/authJwt.ts';
import type { ExtrasStore } from '../services/extrasStore.ts';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  ACHIEVEMENT_KINDS,
  computeCravingTotals,
  MAX_ACHIEVEMENT_NOTE,
  MAX_ACHIEVEMENT_TITLE,
  MAX_CRAVING_ITEM,
  MAX_CRAVING_PRICE,
  MAX_PROOF_URL,
  normalizeProofUrl,
  canWriteLetterFor,
  countWords,
  letterOpensOn,
  MAX_LETTER_LENGTH,
} from '@chestlist/domain/achievementsCravings';
import type { FutureLetterStatus } from '@chestlist/domain/types';
import type { AchievementKind } from '@chestlist/domain/types';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KIND_KEYS = ACHIEVEMENT_KINDS.map((k) => k.key) as [AchievementKind, ...AchievementKind[]];

const achievementSchema = z.object({
  title: z.string().trim().min(1).max(MAX_ACHIEVEMENT_TITLE),
  kind: z.enum(KIND_KEYS).optional().default('milestone'),
  achievedOn: z.string().regex(DATE_RE),
  proofUrl: z.string().max(MAX_PROOF_URL).nullable().optional(),
  note: z.string().max(MAX_ACHIEVEMENT_NOTE).optional().default(''),
});

const cravingSchema = z.object({
  item: z.string().trim().min(1).max(MAX_CRAVING_ITEM),
  price: z.number().min(0).max(MAX_CRAVING_PRICE),
  wantedOn: z.string().regex(DATE_RE).optional(),
});

const decisionSchema = z.object({ status: z.enum(['waiting', 'bought', 'resisted']) });

function bad(res: Response, code: string, message: string) {
  res.status(400).json({ data: null, error: { code, message } });
}
function oops(res: Response, code: string, message: string) {
  res.status(500).json({ data: null, error: { code, message } });
}
function missing(res: Response, message: string) {
  res.status(404).json({ data: null, error: { code: 'NOT_FOUND', message } });
}

export function createExtrasRouter(options: {
  store: ExtrasStore;
  authJwt: RequestHandler;
}): Router {
  const { store, authJwt } = options;
  const router = Router();

  const parseAchievement = (body: unknown, res: Response) => {
    const parsed = achievementSchema.safeParse(body ?? {});
    if (!parsed.success || parsed.data.achievedOn > getManilaDateString()) {
      bad(res, 'INVALID_ACHIEVEMENT', 'Please add a title and a date that is not in the future.');
      return null;
    }
    const proofUrl = normalizeProofUrl(parsed.data.proofUrl);
    if (proofUrl === 'invalid') {
      bad(res, 'INVALID_PROOF_URL', 'The proof link must start with https://');
      return null;
    }
    return { ...parsed.data, proofUrl, note: parsed.data.note.trim() };
  };

  // ---------------- Achievements ----------------
  router.get('/achievements', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      res.json({
        data: { achievements: await store.listAchievements(req.authUser!.id) },
        error: null,
      });
    } catch {
      oops(res, 'ACHIEVEMENTS_LOAD_ERROR', 'Could not load your achievements.');
    }
  });

  router.post('/achievements', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const input = parseAchievement(req.body, res);
    if (!input) return;
    try {
      const achievement = await store.createAchievement(req.authUser!.id, input);
      res.status(201).json({ data: { achievement }, error: null });
    } catch {
      oops(res, 'ACHIEVEMENT_SAVE_ERROR', 'Could not save that achievement.');
    }
  });

  router.put('/achievements/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const input = parseAchievement(req.body, res);
    if (!input) return;
    try {
      const achievement = await store.updateAchievement(
        req.authUser!.id,
        String(req.params.id),
        input
      );
      if (!achievement) return missing(res, 'That achievement was not found.');
      res.json({ data: { achievement }, error: null });
    } catch {
      oops(res, 'ACHIEVEMENT_SAVE_ERROR', 'Could not save that achievement.');
    }
  });

  router.delete('/achievements/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const deleted = await store.deleteAchievement(req.authUser!.id, String(req.params.id));
      if (!deleted) return missing(res, 'That achievement was not found.');
      res.json({ data: { deleted: true }, error: null });
    } catch {
      oops(res, 'ACHIEVEMENT_DELETE_ERROR', 'Could not remove that achievement.');
    }
  });

  // ---------------- Cravings ----------------
  router.get('/cravings', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const year = Number(req.query.year ?? getManilaDateString().slice(0, 4));
    if (!Number.isInteger(year) || year < 2020 || year > 2100)
      return bad(res, 'INVALID_YEAR', 'Invalid year.');
    try {
      const cravings = await store.listCravings(req.authUser!.id);
      res.json({
        data: {
          cravings: cravings.filter(
            (c) => c.wantedOn.startsWith(`${year}-`) || c.status === 'waiting'
          ),
          totals: computeCravingTotals(cravings, year),
        },
        error: null,
      });
    } catch {
      oops(res, 'CRAVINGS_LOAD_ERROR', 'Could not load your cravings.');
    }
  });

  router.post('/cravings', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = cravingSchema.safeParse(req.body ?? {});
    const today = getManilaDateString();
    if (!parsed.success || (parsed.data.wantedOn ?? today) > today) {
      return bad(res, 'INVALID_CRAVING', 'Please add what you want and its price.');
    }
    try {
      const craving = await store.createCraving(req.authUser!.id, {
        item: parsed.data.item,
        price: Math.round(parsed.data.price * 100) / 100,
        wantedOn: parsed.data.wantedOn ?? today,
      });
      res.status(201).json({ data: { craving }, error: null });
    } catch {
      oops(res, 'CRAVING_SAVE_ERROR', 'Could not save that craving.');
    }
  });

  router.put(
    '/cravings/:id/decision',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = decisionSchema.safeParse(req.body ?? {});
      if (!parsed.success)
        return bad(res, 'INVALID_DECISION', 'Choose bought, resisted or waiting.');
      try {
        const status = parsed.data.status;
        const craving = await store.decideCraving(
          req.authUser!.id,
          String(req.params.id),
          status,
          status === 'waiting' ? null : getManilaDateString()
        );
        if (!craving) return missing(res, 'That craving was not found.');
        res.json({ data: { craving }, error: null });
      } catch {
        oops(res, 'CRAVING_SAVE_ERROR', 'Could not update that craving.');
      }
    }
  );

  router.delete('/cravings/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const deleted = await store.deleteCraving(req.authUser!.id, String(req.params.id));
      if (!deleted) return missing(res, 'That craving was not found.');
      res.json({ data: { deleted: true }, error: null });
    } catch {
      oops(res, 'CRAVING_DELETE_ERROR', 'Could not remove that craving.');
    }
  });

  // ---------------- Letter to future me (sealed until December 1) ----------------
  const letterYear = (raw: unknown) => {
    const y = Number(raw);
    return Number.isInteger(y) && y >= 2020 && y <= 2100 ? y : null;
  };

  router.get('/letters/:year', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const year = letterYear(req.params.year);
    if (!year) return bad(res, 'INVALID_YEAR', 'Invalid year.');
    try {
      const today = getManilaDateString();
      const letter = await store.getLetter(req.authUser!.id, year);
      const opensOn = letter?.opensOn ?? letterOpensOn(year);
      const isOpen = today >= opensOn;
      const status: FutureLetterStatus = {
        year,
        written: Boolean(letter),
        writtenOn: letter?.writtenOn ?? null,
        opensOn,
        isOpen,
        // Sealed: the text never leaves the server before it opens.
        body: letter && isOpen ? letter.body : null,
        wordCount: letter && isOpen ? countWords(letter.body) : null,
      };
      res.json({ data: status, error: null });
    } catch {
      oops(res, 'LETTER_LOAD_ERROR', 'Could not load your letter.');
    }
  });

  router.put('/letters/:year', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const year = letterYear(req.params.year);
    const parsed = z
      .object({ body: z.string().trim().min(1).max(MAX_LETTER_LENGTH) })
      .safeParse(req.body ?? {});
    if (!year || !parsed.success) {
      return bad(res, 'INVALID_LETTER', `Write something (up to ${MAX_LETTER_LENGTH} characters).`);
    }
    const today = getManilaDateString();
    if (!canWriteLetterFor(year, today)) {
      res.status(409).json({
        data: null,
        error: {
          code: 'LETTER_LOCKED',
          message: `The ${year} letter can't be written now. Letters are written during their year and open on December 1.`,
        },
      });
      return;
    }
    try {
      await store.saveLetter(req.authUser!.id, {
        year,
        body: parsed.data.body,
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
      res.json({ data: status, error: null });
    } catch {
      oops(res, 'LETTER_SAVE_ERROR', 'Could not seal your letter. Please try again.');
    }
  });

  return router;
}
