import crypto from 'node:crypto';
import { Router, type RequestHandler, type Response } from 'express';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { ServerConfig } from '../config.ts';
import type { AuthenticatedRequest } from '../middleware/authJwt.ts';
import {
  NOTES_UNLOCK_COOKIE_NAME,
  createNotesUnlockMiddleware,
} from '../middleware/notesUnlock.ts';
import {
  DiaryEntryOwnershipError,
  type NotesSecurityStore,
  type StoredDiaryEntry,
} from '../services/notesStore.ts';
import {
  NOTES_UNLOCK_TTL_MS,
  computeFailedPinTransition,
  generateUnlockToken,
  hashPinScrypt,
  hashUnlockToken,
  verifyPinScrypt,
} from '../services/pin.ts';

const pinSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN must be exactly 4 digits.'),
});

const resetPinSchema = z.object({
  password: z.string().min(1, 'Account password is required.').max(256),
  newPin: z.string().regex(/^\d{4}$/, 'New PIN must be exactly 4 digits.'),
});

const upsertDiarySchema = z.object({
  id: z.string().min(1).max(120).optional(),
  title: z.string().max(180).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD.'),
  formattedDate: z.string().max(120).optional(),
  content: z.string().max(40000),
  mood: z
    .enum([
      'Happy',
      'Calm',
      'Excited',
      'Grateful',
      'Inspired',
      'Tired',
      'Anxious',
      'Sad',
      'Frustrated',
      'Yearning',
    ])
    .default('Calm'),
  moodSource: z.enum(['auto', 'user', 'ai', 'estimate']).default('auto'),
  detectedLanguage: z.enum(['English', 'Tagalog', 'Taglish']).optional(),
  aiSummary: z.string().max(240).optional(),
  aiEnergy: z.enum(['low', 'medium', 'high']).optional(),
  aiThemes: z.array(z.string().max(40)).max(5).optional(),
  analyzedHash: z.string().max(120).optional(),
  location: z.string().max(120).optional(),
  stickers: z.array(z.unknown()).max(40).default([]),
  attachedSong: z.unknown().optional(),
  createdAt: z.number().int().positive().optional(),
});

export type PasswordVerifier = (email: string, password: string) => Promise<boolean>;

export function createSupabasePasswordVerifier(config: ServerConfig): PasswordVerifier {
  return async (email: string, password: string): Promise<boolean> => {
    if (!email || !config.supabaseUrl || !config.supabaseAnonKey) {
      return false;
    }
    const client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    return !error && Boolean(data?.user?.id);
  };
}

function setUnlockCookie(res: Response, rawToken: string, isProd: boolean): void {
  res.cookie(NOTES_UNLOCK_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: NOTES_UNLOCK_TTL_MS,
  });
}

/**
 * Runs PIN checks for the same user one at a time. Without this, parallel guesses all read the
 * same failed-attempt count before any of them writes, so the 5-attempt lockout never triggers.
 */
function createPerUserQueue() {
  const tails = new Map<string, Promise<unknown>>();
  return async function runExclusive<T>(userId: string, task: () => Promise<T>): Promise<T> {
    const previous = tails.get(userId) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(task);
    tails.set(userId, run);
    try {
      return await run;
    } finally {
      if (tails.get(userId) === run) tails.delete(userId);
    }
  };
}

export function createNotesRouter(options: {
  config: ServerConfig;
  store: NotesSecurityStore;
  authJwt: RequestHandler;
  pinLimiter: RequestHandler;
  verifyPassword?: PasswordVerifier;
  nowFn?: () => number;
}): Router {
  const {
    config,
    store,
    authJwt,
    pinLimiter,
    verifyPassword = createSupabasePasswordVerifier(config),
    nowFn = () => Date.now(),
  } = options;

  const router = Router();
  const requireNotesUnlock = createNotesUnlockMiddleware(store, nowFn);
  const runExclusiveForUser = createPerUserQueue();

  router.use(authJwt);

  router.get('/pin-status', async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const userId = req.authUser!.id;
      const now = nowFn();
      const security = await store.getSecurity(userId);
      const rawCookie =
        typeof req.cookies?.[NOTES_UNLOCK_COOKIE_NAME] === 'string'
          ? req.cookies[NOTES_UNLOCK_COOKIE_NAME]
          : '';
      const isUnlocked = rawCookie
        ? await store.validateAndSlideSession(userId, hashUnlockToken(rawCookie), now)
        : false;

      const lockedUntil =
        security?.lockedUntilMs && security.lockedUntilMs > now ? security.lockedUntilMs : 0;

      res.status(200).json({
        data: {
          isConfigured: Boolean(security?.isConfigured),
          failedAttempts: security?.failedAttempts ?? 0,
          lockedUntil,
          lockoutDurationLevel: security?.lockoutLevel ?? 0,
          isUnlocked,
        },
        error: null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/pin/set', pinLimiter, async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const parsed = pinSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          data: null,
          error: { code: 'INVALID_PIN', message: 'PIN must be exactly 4 digits.' },
        });
        return;
      }

      const userId = req.authUser!.id;
      const now = nowFn();
      const existing = await store.getSecurity(userId);

      // If PIN is already configured, require an active unlocked session before changing it here
      if (existing?.isConfigured) {
        const rawCookie =
          typeof req.cookies?.[NOTES_UNLOCK_COOKIE_NAME] === 'string'
            ? req.cookies[NOTES_UNLOCK_COOKIE_NAME]
            : '';
        const isUnlocked = rawCookie
          ? await store.validateAndSlideSession(userId, hashUnlockToken(rawCookie), now)
          : false;
        if (!isUnlocked) {
          res.status(423).json({
            data: null,
            error: {
              code: 'NOTES_LOCKED',
              message: 'Unlock your Diary or use Forgot PIN before changing your PIN.',
            },
          });
          return;
        }
      }

      const pinHash = await hashPinScrypt(parsed.data.pin);
      await store.upsertSecurity({
        userId,
        pinHash,
        isConfigured: true,
        failedAttempts: 0,
        lockoutLevel: 0,
        lockedUntilMs: null,
      });

      await store.revokeAllUserSessions(userId);
      const rawToken = generateUnlockToken();
      await store.createUnlockSession(userId, hashUnlockToken(rawToken), now);
      setUnlockCookie(res, rawToken, config.isProd);

      res.status(200).json({
        data: { isConfigured: true, isUnlocked: true },
        error: null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/unlock', pinLimiter, async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      await runExclusiveForUser(req.authUser!.id, async () => {
        const parsed = pinSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            data: null,
            error: { code: 'INVALID_PIN', message: 'PIN must be exactly 4 digits.' },
          });
          return;
        }

        const userId = req.authUser!.id;
        const now = nowFn();
        const security = await store.getSecurity(userId);

        if (!security || !security.isConfigured || !security.pinHash) {
          res.status(409).json({
            data: null,
            error: {
              code: 'PIN_NOT_CONFIGURED',
              message: 'Set a 4-digit Diary PIN first.',
            },
          });
          return;
        }

        if (security.lockedUntilMs && security.lockedUntilMs > now) {
          const remainingLockoutSeconds = Math.ceil((security.lockedUntilMs - now) / 1000);
          res.status(429).json({
            data: {
              success: false,
              isLocked: true,
              remainingLockoutSeconds,
            },
            error: {
              code: 'PIN_LOCKED_OUT',
              message: `Too many failed attempts. Locked for ${remainingLockoutSeconds}s.`,
            },
          });
          return;
        }

        const matched = await verifyPinScrypt(parsed.data.pin, security.pinHash);
        if (!matched) {
          const transition = computeFailedPinTransition(
            security.failedAttempts,
            security.lockoutLevel,
            now
          );
          await store.upsertSecurity({
            ...security,
            failedAttempts: transition.failedAttempts,
            lockoutLevel: transition.lockoutLevel,
            lockedUntilMs: transition.lockedUntilMs,
          });

          const isLocked = transition.lockedUntilMs !== null;
          res.status(isLocked ? 429 : 401).json({
            data: {
              success: false,
              isLocked,
              remainingLockoutSeconds: transition.lockoutDurationSec,
              failedAttempts: transition.failedAttempts,
            },
            error: {
              code: isLocked ? 'PIN_LOCKED_OUT' : 'INCORRECT_PIN',
              message: isLocked
                ? `Too many failed attempts. Locked for ${transition.lockoutDurationSec}s.`
                : 'Incorrect PIN. Try again.',
            },
          });
          return;
        }

        // Reset lockout counters on successful unlock
        await store.upsertSecurity({
          ...security,
          failedAttempts: 0,
          lockoutLevel: 0,
          lockedUntilMs: null,
        });

        const rawToken = generateUnlockToken();
        await store.createUnlockSession(userId, hashUnlockToken(rawToken), now);
        setUnlockCookie(res, rawToken, config.isProd);

        res.status(200).json({
          data: {
            success: true,
            isLocked: false,
            remainingLockoutSeconds: 0,
          },
          error: null,
        });
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/lock', async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const rawCookie =
        typeof req.cookies?.[NOTES_UNLOCK_COOKIE_NAME] === 'string'
          ? req.cookies[NOTES_UNLOCK_COOKIE_NAME]
          : '';
      if (rawCookie) {
        await store.revokeUnlockSession(hashUnlockToken(rawCookie));
      }
      res.clearCookie(NOTES_UNLOCK_COOKIE_NAME, { path: '/' });
      res.status(200).json({ data: { locked: true }, error: null });
    } catch (err) {
      next(err);
    }
  });

  router.post('/pin/reset', pinLimiter, async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const parsed = resetPinSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          data: null,
          error: {
            code: 'INVALID_RESET_REQUEST',
            message: 'Enter your account password and a new 4-digit PIN.',
          },
        });
        return;
      }

      const { id: userId, email } = req.authUser!;
      const passwordOk = await verifyPassword(email, parsed.data.password);
      if (!passwordOk) {
        res.status(401).json({
          data: null,
          error: {
            code: 'INVALID_PASSWORD',
            message: 'Account password did not match. Please try again.',
          },
        });
        return;
      }

      // Diary encryption uses server-managed DIARY_ENCRYPTION_KEY, so resetting the PIN
      // safely preserves 100% of existing encrypted diary entries.
      const pinHash = await hashPinScrypt(parsed.data.newPin);
      await store.upsertSecurity({
        userId,
        pinHash,
        isConfigured: true,
        failedAttempts: 0,
        lockoutLevel: 0,
        lockedUntilMs: null,
      });

      const now = nowFn();
      await store.revokeAllUserSessions(userId);
      const rawToken = generateUnlockToken();
      await store.createUnlockSession(userId, hashUnlockToken(rawToken), now);
      setUnlockCookie(res, rawToken, config.isProd);

      res.status(200).json({
        data: { reset: true, isUnlocked: true },
        error: null,
      });
    } catch (err) {
      next(err);
    }
  });

  // --- Encrypted Diary Entries CRUD (strictly requires unlocked cookie) ---
  router.get('/entries', requireNotesUnlock, async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const entries = await store.listDiaryEntries(req.authUser!.id);
      res.status(200).json({ data: { entries }, error: null });
    } catch (err) {
      next(err);
    }
  });

  router.post('/entries', requireNotesUnlock, async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      const parsed = upsertDiarySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          data: null,
          error: {
            code: 'INVALID_DIARY_ENTRY',
            message: 'Please check your diary entry fields and try again.',
          },
        });
        return;
      }

      const now = nowFn();
      const input = parsed.data;
      const wordCount = input.content.trim()
        ? input.content.trim().split(/\s+/).length
        : 0;

      const entry: StoredDiaryEntry = {
        id: input.id || crypto.randomUUID(),
        userId: req.authUser!.id,
        title: input.title,
        date: input.date,
        formattedDate: input.formattedDate,
        content: input.content,
        wordCount,
        mood: input.mood,
        moodSource: input.moodSource,
        detectedLanguage: input.detectedLanguage,
        aiSummary: input.aiSummary,
        aiEnergy: input.aiEnergy,
        aiThemes: input.aiThemes,
        analyzedHash: input.analyzedHash,
        location: input.location,
        stickers: input.stickers,
        attachedSong: input.attachedSong,
        createdAt: input.createdAt ?? now,
        updatedAt: now,
      };

      const saved = await store.upsertDiaryEntry(req.authUser!.id, entry);
      res.status(200).json({ data: { entry: saved }, error: null });
    } catch (err) {
      if (err instanceof DiaryEntryOwnershipError) {
        res.status(404).json({
          data: null,
          error: { code: 'DIARY_ENTRY_NOT_FOUND', message: 'That diary entry was not found.' },
        });
        return;
      }
      next(err);
    }
  });

  router.delete(
    '/entries/:id',
    requireNotesUnlock,
    async (req: AuthenticatedRequest, res: Response, next) => {
      try {
        const entryId = String(req.params.id || '').trim();
        if (!entryId) {
          res.status(400).json({
            data: null,
            error: { code: 'INVALID_ID', message: 'Diary entry ID is required.' },
          });
          return;
        }
        await store.deleteDiaryEntry(req.authUser!.id, entryId);
        res.status(200).json({ data: { deleted: true }, error: null });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
