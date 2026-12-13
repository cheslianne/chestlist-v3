import crypto from 'node:crypto';

/** OAuth `state` lifetime: the user has 10 minutes to finish signing in. */
const STATE_TTL_MS = 10 * 60 * 1000;

/**
 * Signed, expiring OAuth state that binds the callback to the signed-in Chestlist user (CSRF
 * protection). `purpose` stops a state made for one provider being replayed on another.
 */
export function signOAuthState(userId: string, purpose: string, secretHex: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      p: purpose,
      exp: Date.now() + STATE_TTL_MS,
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secretHex).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/** Returns the user id, or null when the state is forged, expired or for another purpose. */
export function verifyOAuthState(state: string, purpose: string, secretHex: string): string | null {
  const parts = state.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expected = crypto.createHmac('sha256', secretHex).update(payloadB64).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: unknown;
      p?: unknown;
      exp?: unknown;
    };
    if (typeof parsed.uid !== 'string' || !parsed.uid) return null;
    if (parsed.p !== purpose) return null;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}
