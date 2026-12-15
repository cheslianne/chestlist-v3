import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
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

/** Safely reads an optional JSON body (returning `{}` for empty or non-JSON bodies). */
export async function readJsonBodySafe(c: Context): Promise<unknown> {
  try {
    const text = await c.req.text();
    if (!text.trim()) return {};
    return JSON.parse(text);
  } catch {
    return null;
  }
}
