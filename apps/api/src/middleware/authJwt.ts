import { createClient } from '@supabase/supabase-js';
import type { ServerConfig } from '../config.ts';

export interface AuthUser {
  id: string;
  email: string;
}

export type TokenVerifier = (token: string) => Promise<AuthUser | null>;

/**
 * Creates a Supabase Bearer JWT verifier used by Hono auth middleware.
 * Never trusts client-provided `user_id` fields in request bodies or queries.
 */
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
