import type { MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie } from 'hono/cookie';
import type { NotesSecurityStore } from '../services/notesStore.ts';
import { hashUnlockToken } from '../services/pin.ts';
import type { HonoAuthEnv } from './middleware.ts';

export const NOTES_UNLOCK_COOKIE_NAME = 'chestlist_notes_unlock';

/**
 * Verifies an active, non-expired 10-minute sliding Diary unlock session cookie.
 * Responds `423 NOTES_LOCKED` if missing, revoked, or timed out.
 */
export function createHonoNotesUnlockMiddleware(
  store: NotesSecurityStore,
  nowFn: () => number = () => Date.now()
): MiddlewareHandler<HonoAuthEnv> {
  return async (c, next) => {
    const auth = c.get('auth');
    if (!auth?.userId) {
      return c.json(
        {
          data: null,
          error: {
            code: 'UNAUTHORIZED',
            message: 'Please sign in to continue.',
          },
        },
        401
      );
    }

    const rawToken = getCookie(c, NOTES_UNLOCK_COOKIE_NAME) ?? '';
    if (!rawToken) {
      return c.json(
        {
          data: null,
          error: {
            code: 'NOTES_LOCKED',
            message: 'Your Private Diary is locked. Enter your 4-digit PIN to continue.',
          },
        },
        423
      );
    }

    try {
      const tokenHash = hashUnlockToken(rawToken);
      const valid = await store.validateAndSlideSession(auth.userId, tokenHash, nowFn());
      if (!valid) {
        deleteCookie(c, NOTES_UNLOCK_COOKIE_NAME, { path: '/' });
        return c.json(
          {
            data: null,
            error: {
              code: 'NOTES_LOCKED',
              message: 'Your Private Diary auto-locked after inactivity. Enter your PIN to unlock.',
            },
          },
          423
        );
      }
      await next();
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Something went wrong checking your Diary lock.',
          },
        },
        500
      );
    }
  };
}
