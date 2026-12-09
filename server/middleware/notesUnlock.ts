import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from './authJwt.ts';
import type { NotesSecurityStore } from '../services/notesStore.ts';
import { hashUnlockToken } from '../services/pin.ts';

export const NOTES_UNLOCK_COOKIE_NAME = 'chestlist_notes_unlock';

/**
 * Verifies an active, non-expired 10-minute sliding Diary unlock session cookie.
 * Responds `423 NOTES_LOCKED` if missing, revoked, or timed out.
 */
export function createNotesUnlockMiddleware(store: NotesSecurityStore, nowFn: () => number = () => Date.now()) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const userId = req.authUser?.id;
    if (!userId) {
      res.status(401).json({
        data: null,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Please sign in to continue.',
        },
      });
      return;
    }

    const rawToken =
      typeof req.cookies?.[NOTES_UNLOCK_COOKIE_NAME] === 'string'
        ? req.cookies[NOTES_UNLOCK_COOKIE_NAME]
        : '';

    if (!rawToken) {
      res.status(423).json({
        data: null,
        error: {
          code: 'NOTES_LOCKED',
          message: 'Your Private Diary is locked. Enter your 4-digit PIN to continue.',
        },
      });
      return;
    }

    try {
      const tokenHash = hashUnlockToken(rawToken);
      const valid = await store.validateAndSlideSession(userId, tokenHash, nowFn());
      if (!valid) {
        res.clearCookie(NOTES_UNLOCK_COOKIE_NAME, { path: '/' });
        res.status(423).json({
          data: null,
          error: {
            code: 'NOTES_LOCKED',
            message: 'Your Private Diary auto-locked after inactivity. Enter your PIN to unlock.',
          },
        });
        return;
      }
      next();
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Something went wrong checking your Diary lock.',
        },
      });
    }
  };
}
