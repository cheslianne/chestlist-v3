import { isDevDemoModeEnabled } from './demoMode';

/**
 * Social sign-in providers turned on for this deployment.
 *
 * A provider must be enabled in Supabase (Authentication -> Sign In / Providers)
 * before its button works, otherwise Supabase answers "provider is not enabled".
 * So buttons are hidden unless listed here, e.g. VITE_ENABLED_OAUTH_PROVIDERS="google,apple".
 */
export type OAuthProvider = 'google' | 'apple';

export function parseEnabledOAuthProviders(raw: string | undefined): OAuthProvider[] {
  const allowed: OAuthProvider[] = ['google', 'apple'];
  return (raw ?? '')
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter((p): p is OAuthProvider => (allowed as string[]).includes(p));
}

export const ENABLED_OAUTH_PROVIDERS: OAuthProvider[] = parseEnabledOAuthProviders(
  import.meta.env.VITE_ENABLED_OAUTH_PROVIDERS
);

/**
 * New accounts are closed (ADR-067). Supabase enforces it; this only hides the buttons.
 * To open them again: turn on "Allow new users to sign up" in Supabase and set this to "true".
 */
export const SIGNUPS_OPEN = import.meta.env.VITE_SIGNUPS_OPEN === 'true' || isDevDemoModeEnabled();
