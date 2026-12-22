import { createClient } from '@supabase/supabase-js';
import { readAuthLink } from './authLinks';

const rawUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const rawAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

function isValidHttpUrl(value?: string): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const isSupabaseConfigured =
  isValidHttpUrl(rawUrl) &&
  Boolean(rawAnonKey) &&
  rawAnonKey !== 'YOUR_SUPABASE_PUBLISHABLE_ANON_KEY';

const supabaseUrl = isSupabaseConfigured ? rawUrl : 'https://placeholder.supabase.co';
const supabaseAnonKey = isSupabaseConfigured ? rawAnonKey! : 'placeholder-anon-key';

if (!isSupabaseConfigured && import.meta.env.DEV) {
  console.info(
    '[Chestlist] Running in local storage mode (set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env to enable Supabase sync).'
  );
}

/** Read before the client below, which clears the address once it has used it. */
export const openedAuthLink = typeof window === 'undefined' ? null : readAuthLink(window.location.href);

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: isSupabaseConfigured,
    autoRefreshToken: isSupabaseConfigured,
    detectSessionInUrl: isSupabaseConfigured,
  },
});

/** Checks a password without touching the current session. Null means it could not be checked. */
export async function isCurrentPassword(email: string, password: string): Promise<boolean | null> {
  const check = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: 'chestlist-password-check' },
  });
  const { error } = await check.auth.signInWithPassword({ email, password });
  if (!error) {
    await check.auth.signOut({ scope: 'local' }).catch(() => undefined);
    return true;
  }
  return error.code === 'invalid_credentials' ? false : null;
}
