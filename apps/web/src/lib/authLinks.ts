/**
 * Reads what an emailed sign-in link says in the address, before Supabase clears it.
 * `recovery` comes from "Forgot password"; `expired` means the link was used or is too old.
 */
export type AuthLink = 'recovery' | 'expired' | null;

export function readAuthLink(url: string): AuthLink {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const hash = new URLSearchParams(parsed.hash.replace(/^#/, ''));
  if (hash.get('error_code') === 'otp_expired') return 'expired';
  return hash.get('type') === 'recovery' ? 'recovery' : null;
}
