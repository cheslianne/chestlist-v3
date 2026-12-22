import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { ServerConfig } from '../../config.ts';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import type { NotesSecurityStore, StoredDiaryEntry } from '../../services/notesStore.ts';
import {
  NOTES_UNLOCK_TTL_MS,
  computeFailedPinTransition,
  generateUnlockToken,
  hashPinScrypt,
  hashUnlockToken,
  verifyPinScrypt,
} from '../../services/pin.ts';
import { createHonoAuthMiddleware, readJsonBodySafe, type HonoAuthEnv } from '../middleware.ts';
import { createHonoNotesUnlockMiddleware, NOTES_UNLOCK_COOKIE_NAME } from '../notesUnlock.ts';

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

function setUnlockCookie(c: Context, rawToken: string, isProd: boolean): void {
  setCookie(c, NOTES_UNLOCK_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.floor(NOTES_UNLOCK_TTL_MS / 1000),
  });
}

export function createHonoNotesRouter(options: {
  config: ServerConfig;
  store: NotesSecurityStore;
  verifyToken: TokenVerifier;
  pinLimiter: MiddlewareHandler;
  verifyPassword?: PasswordVerifier;
  nowFn?: () => number;
}) {
  const {
    config,
    store,
    verifyToken,
    pinLimiter,
    verifyPassword = createSupabasePasswordVerifier(config),
    nowFn = () => Date.now(),
  } = options;

  const auth = createHonoAuthMiddleware(verifyToken);
  const requireNotesUnlock = createHonoNotesUnlockMiddleware(store, nowFn);

  // PIN tries for one account wait their turn, so guesses sent all at once are still counted
  // one by one and cannot get past the lockout (ADR-067). One server runs Chestlist.
  const pinTurns = new Map<string, Promise<void>>();
  const onePinTryAtATime: MiddlewareHandler<HonoAuthEnv> = async (c, next) => {
    const userId = c.get('auth').userId;
    const before = pinTurns.get(userId) ?? Promise.resolve();
    let finish = () => {};
    const mine = before.then(() => new Promise<void>((resolve) => (finish = resolve)));
    pinTurns.set(userId, mine);
    await before;
    try {
      await next();
    } finally {
      finish();
      if (pinTurns.get(userId) === mine) pinTurns.delete(userId);
    }
  };

  return (
    new Hono<HonoAuthEnv>()
      .use('*', auth)
      .get('/pin-status', async (c) => {
        const userId = c.get('auth').userId;
        const now = nowFn();
        const security = await store.getSecurity(userId);
        const rawCookie = getCookie(c, NOTES_UNLOCK_COOKIE_NAME) ?? '';
        const isUnlocked = rawCookie
          ? await store.validateAndSlideSession(userId, hashUnlockToken(rawCookie), now)
          : false;

        const lockedUntil =
          security?.lockedUntilMs && security.lockedUntilMs > now ? security.lockedUntilMs : 0;

        return c.json(
          {
            data: {
              isConfigured: Boolean(security?.isConfigured),
              failedAttempts: security?.failedAttempts ?? 0,
              lockedUntil,
              lockoutDurationLevel: security?.lockoutLevel ?? 0,
              isUnlocked,
            },
            error: null,
          },
          200
        );
      })
      .post('/pin/set', pinLimiter, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = pinSchema.safeParse(rawBody);
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_PIN', message: 'PIN must be exactly 4 digits.' },
            },
            400
          );
        }

        const userId = c.get('auth').userId;
        const now = nowFn();
        const existing = await store.getSecurity(userId);

        // If PIN is already configured, require an active unlocked session before changing it here
        if (existing?.isConfigured) {
          const rawCookie = getCookie(c, NOTES_UNLOCK_COOKIE_NAME) ?? '';
          const isUnlocked = rawCookie
            ? await store.validateAndSlideSession(userId, hashUnlockToken(rawCookie), now)
            : false;
          if (!isUnlocked) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'NOTES_LOCKED',
                  message: 'Unlock your Diary or use Forgot PIN before changing your PIN.',
                },
              },
              423
            );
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
        setUnlockCookie(c, rawToken, config.isProd);

        return c.json({ data: { isConfigured: true, isUnlocked: true }, error: null }, 200);
      })
      .post('/unlock', pinLimiter, onePinTryAtATime, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = pinSchema.safeParse(rawBody);
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_PIN', message: 'PIN must be exactly 4 digits.' },
            },
            400
          );
        }

        const userId = c.get('auth').userId;
        const now = nowFn();
        const security = await store.getSecurity(userId);

        if (!security || !security.isConfigured || !security.pinHash) {
          return c.json(
            {
              data: null,
              error: {
                code: 'PIN_NOT_CONFIGURED',
                message: 'Set a 4-digit Diary PIN first.',
              },
            },
            409
          );
        }

        if (security.lockedUntilMs && security.lockedUntilMs > now) {
          const remainingLockoutSeconds = Math.ceil((security.lockedUntilMs - now) / 1000);
          return c.json(
            {
              data: {
                success: false,
                isLocked: true,
                remainingLockoutSeconds,
              },
              error: {
                code: 'PIN_LOCKED_OUT',
                message: `Too many failed attempts. Locked for ${remainingLockoutSeconds}s.`,
              },
            },
            429
          );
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
          return c.json(
            {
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
            },
            isLocked ? 429 : 401
          );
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
        setUnlockCookie(c, rawToken, config.isProd);

        return c.json(
          {
            data: {
              success: true,
              isLocked: false,
              remainingLockoutSeconds: 0,
            },
            error: null,
          },
          200
        );
      })
      .post('/lock', async (c) => {
        const rawCookie = getCookie(c, NOTES_UNLOCK_COOKIE_NAME) ?? '';
        if (rawCookie) {
          await store.revokeUnlockSession(hashUnlockToken(rawCookie));
        }
        deleteCookie(c, NOTES_UNLOCK_COOKIE_NAME, { path: '/' });
        return c.json({ data: { locked: true }, error: null }, 200);
      })
      .post('/pin/reset', pinLimiter, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = resetPinSchema.safeParse(rawBody);
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_RESET_REQUEST',
                message: 'Enter your account password and a new 4-digit PIN.',
              },
            },
            400
          );
        }

        const authCtx = c.get('auth');
        const passwordOk = await verifyPassword(authCtx.email ?? '', parsed.data.password);
        if (!passwordOk) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_PASSWORD',
                message: 'Account password did not match. Please try again.',
              },
            },
            401
          );
        }

        // Diary encryption uses server-managed DIARY_ENCRYPTION_KEY, so resetting the PIN
        // safely preserves 100% of existing encrypted diary entries.
        const pinHash = await hashPinScrypt(parsed.data.newPin);
        await store.upsertSecurity({
          userId: authCtx.userId,
          pinHash,
          isConfigured: true,
          failedAttempts: 0,
          lockoutLevel: 0,
          lockedUntilMs: null,
        });

        const now = nowFn();
        await store.revokeAllUserSessions(authCtx.userId);
        const rawToken = generateUnlockToken();
        await store.createUnlockSession(authCtx.userId, hashUnlockToken(rawToken), now);
        setUnlockCookie(c, rawToken, config.isProd);

        return c.json({ data: { reset: true, isUnlocked: true }, error: null }, 200);
      })
      // --- Encrypted Diary Entries CRUD (strictly requires unlocked cookie) ---
      .get('/entries', requireNotesUnlock, async (c) => {
        const entries = await store.listDiaryEntries(c.get('auth').userId);
        return c.json({ data: { entries }, error: null }, 200);
      })
      .post('/entries', requireNotesUnlock, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = upsertDiarySchema.safeParse(rawBody);
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_DIARY_ENTRY',
                message: 'Please check your diary entry fields and try again.',
              },
            },
            400
          );
        }

        const now = nowFn();
        const input = parsed.data;
        const wordCount = input.content.trim() ? input.content.trim().split(/\s+/).length : 0;

        const entry: StoredDiaryEntry = {
          id: input.id || crypto.randomUUID(),
          userId: c.get('auth').userId,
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

        const saved = await store.upsertDiaryEntry(c.get('auth').userId, entry);
        return c.json({ data: { entry: saved }, error: null }, 200);
      })
      .delete('/entries/:id', requireNotesUnlock, async (c) => {
        const entryId = String(c.req.param('id') || '').trim();
        if (!entryId) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_ID', message: 'Diary entry ID is required.' },
            },
            400
          );
        }
        await store.deleteDiaryEntry(c.get('auth').userId, entryId);
        return c.json({ data: { deleted: true }, error: null }, 200);
      })
  );
}
