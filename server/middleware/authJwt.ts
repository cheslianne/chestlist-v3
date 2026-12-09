import { createClient } from '@supabase/supabase-js';
import type { NextFunction, Request, Response } from 'express';
import type { ServerConfig } from '../config.ts';

export interface AuthUser {
  id: string;
  email: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

export type TokenVerifier = (token: string) => Promise<AuthUser | null>;

export function createSupabaseTokenVerifier(config: ServerConfig): TokenVerifier {
  if (!config.supabaseUrl || !(config.supabaseServiceRoleKey || config.supabaseAnonKey)) {
    return async () => null;
  }

  const client = createClient(
    config.supabaseUrl,
    config.supabaseServiceRoleKey || config.supabaseAnonKey,
    {
      auth: { autoRefreshToken: false, persistSession: false },
    }
  );

  return async (token: string): Promise<AuthUser | null> => {
    const { data, error } = await client.auth.getUser(token);
    if (error || !data?.user?.id) {
      return null;
    }
    return {
      id: data.user.id,
      email: data.user.email || '',
    };
  };
}

/**
 * Enforces a verified Supabase Bearer JWT on protected API routes.
 * Never trusts client-provided `user_id` fields in request bodies or queries.
 */
export function createAuthJwtMiddleware(verifyToken: TokenVerifier) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        data: null,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Please sign in to continue.',
        },
      });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({
        data: null,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Please sign in to continue.',
        },
      });
      return;
    }

    try {
      const user = await verifyToken(token);
      if (!user) {
        res.status(401).json({
          data: null,
          error: {
            code: 'INVALID_SESSION',
            message: 'Your session expired. Please sign in again.',
          },
        });
        return;
      }

      // Strip spoofed user_id / userId fields if someone tries to pass them in the body
      if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
        delete (req.body as Record<string, unknown>).user_id;
        delete (req.body as Record<string, unknown>).userId;
      }

      req.authUser = user;
      next();
    } catch {
      res.status(401).json({
        data: null,
        error: {
          code: 'INVALID_SESSION',
          message: 'Could not verify your session. Please sign in again.',
        },
      });
    }
  };
}
