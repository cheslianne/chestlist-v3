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
