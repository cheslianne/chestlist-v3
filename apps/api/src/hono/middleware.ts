import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import type { TokenVerifier } from '../middleware/authJwt.ts';

export interface HonoAuthContext {
  userId: string;
  email?: string;
  accessToken: string;
}

export interface HonoAuthEnv {
  Variables: {
    auth: HonoAuthContext;
  };
}

export function createHonoAuthMiddleware(
  verifyToken: TokenVerifier
): MiddlewareHandler<HonoAuthEnv> {
  return async (c, next) => {
    const authHeader = c.req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json(
        {
          data: null,
          error: { code: 'UNAUTHORIZED', message: 'Please sign in to continue.' },
        },
        401
      );
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return c.json(
        {
          data: null,
          error: { code: 'UNAUTHORIZED', message: 'Please sign in to continue.' },
        },
        401
      );
    }

    try {
      const user = await verifyToken(token);
      if (!user) {
        return c.json(
          {
            data: null,
            error: {
              code: 'INVALID_SESSION',
              message: 'Your session expired. Please sign in again.',
            },
          },
          401
        );
      }

      c.set('auth', { userId: user.id, email: user.email, accessToken: token });
      await next();
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'INVALID_SESSION',
            message: 'Could not verify your session. Please sign in again.',
          },
        },
        401
      );
    }
  };
}

/**
 * Matches Express's strict 64 KB JSON body cap on Hono-owned routes so DoS protection
 * never regresses as routers migrate off Express.
 */
export function createJsonBodyLimitMiddleware(maxBytes = 64 * 1024): MiddlewareHandler {
  return bodyLimit({
    maxSize: maxBytes,
    onError: (c) =>
      c.json(
        {
          data: null,
          error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request payload is too large.' },
        },
        413
      ),
  });
}

const FIVE_MB_PATHS = new Set([
  '/api/v1/energy-cycle/import-huawei-screenshot',
  '/api/v1/energy-cycle/import-huawei-json',
]);

const ONE_POINT_FIVE_MB_PATHS = new Set(['/api/v1/bookshelf/photos', '/api/v1/planner/import-ics']);

/**
 * Enforces strict 64 KB JSON body limits across `/api/*`, granting elevated caps only to
 * the four dedicated upload endpoints (5 MB for Huawei screenshot/export JSON, 1.5 MB for
 * Bookshelf WebP commit and `.ics` timetable import).
 */
export function createAdaptiveBodyLimitMiddleware(): MiddlewareHandler {
  const defaultLimit = createJsonBodyLimitMiddleware(64 * 1024);
  const mediumLimit = createJsonBodyLimitMiddleware(Math.round(1.5 * 1024 * 1024));
  const largeLimit = createJsonBodyLimitMiddleware(5 * 1024 * 1024);

  return async (c, next) => {
    const normalizedPath = c.req.path.replace(/\/+$/, '') || '/';
    if (FIVE_MB_PATHS.has(normalizedPath)) {
      return largeLimit(c, next);
    }
    if (ONE_POINT_FIVE_MB_PATHS.has(normalizedPath)) {
      return mediumLimit(c, next);
    }
    return defaultLimit(c, next);
  };
}

const JSON_CONTENT_TYPE_RE = /^application\/([\w.-]+\+)?json(?:\s*;|$)/i;

/**
 * Normalizes zero-byte JSON bodies (`Content-Type: application/json` with empty body)
 * to `{}` so optional-patch routes preserve empty-body parity while malformed non-empty
 * JSON still throws HTTPException(400) and receives the standard JSON error envelope.
 */
export function createNormalizeEmptyJsonMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    const contentType = c.req.header('content-type') ?? '';
    if (
      (c.req.method === 'PATCH' || c.req.method === 'PUT' || c.req.method === 'POST') &&
      JSON_CONTENT_TYPE_RE.test(contentType)
    ) {
      const text = await c.req.text();
      if (text.length === 0) {
        (c.req.bodyCache as { text?: Promise<string> }).text = Promise.resolve('{}');
      }
    }
    await next();
  };
}

export interface ValidationIssueLike {
  path: ReadonlyArray<PropertyKey>;
  message: string;
}

export type ValidationHookResult =
  | { success: true; data: unknown }
  | { success: false; error: { issues: ReadonlyArray<ValidationIssueLike> }; data?: unknown };

export function createValidationHook(code: string, fallbackMessage: string) {
  return function validationHook(result: ValidationHookResult, c: Context) {
    if (!result.success && 'error' in result) {
      return c.json(
        {
          data: null,
          error: {
            code,
            message:
              fallbackMessage || result.error.issues[0]?.message || 'Invalid request payload.',
          },
        },
        400
      );
    }
  };
}

export function zodErrorHook(result: ValidationHookResult, c: Context) {
  if (!result.success && 'error' in result) {
    return c.json(
      {
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: result.error.issues[0]?.message ?? 'Invalid request payload.',
          issues: result.error.issues.map((issue) => ({
            path: issue.path.map((segment) => String(segment)),
            message: issue.message,
          })),
        },
      },
      400
    );
  }
}

/**
 * Reads an optional JSON request body.
 * Returns `{}` for empty or whitespace-only bodies, and throws `HTTPException(400)` when
 * non-empty JSON fails to parse so `app.onError` returns the standard `INVALID_JSON`
 * error envelope instead of letting optional/defaulted schemas silently succeed.
 */
export async function readJsonBodySafe(c: Context): Promise<unknown> {
  const text = await c.req.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HTTPException(400, { message: 'Malformed JSON in request body.' });
  }
}
