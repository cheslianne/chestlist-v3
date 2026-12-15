import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);

const HASH_PREFIX = 'scrypt:v1:';
const SALT_BYTES = 16;
const DERIVED_KEY_BYTES = 32;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };

export const PIN_MAX_FAILED_ATTEMPTS = 5;
export const PIN_LOCKOUT_DURATIONS_SEC = [60, 300, 900] as const;
export const NOTES_UNLOCK_TTL_MS = 10 * 60 * 1000; // 10-minute sliding inactivity timeout

export function isValidDiaryPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

/**
 * Hashes a 4-digit Diary PIN server-side using salted Node.js scrypt (ADR-006).
 */
export async function hashPinScrypt(pin: string): Promise<string> {
  if (!isValidDiaryPin(pin)) {
    throw new Error('PIN must be exactly 4 digits.');
  }
  const salt = crypto.randomBytes(SALT_BYTES);
  const derived = (await scryptAsync(pin, salt, DERIVED_KEY_BYTES)) as Buffer;
  return `${HASH_PREFIX}${salt.toString('hex')}:${derived.toString('hex')}`;
}

/**
 * Verifies a 4-digit PIN in constant time against a stored scrypt hash.
 */
export async function verifyPinScrypt(pin: string, storedHash: string): Promise<boolean> {
  if (!isValidDiaryPin(pin) || !storedHash.startsWith(HASH_PREFIX)) {
    return false;
  }

  const body = storedHash.slice(HASH_PREFIX.length);
  const [saltHex, expectedHex] = body.split(':');
  if (!saltHex || !expectedHex) return false;

  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (salt.length !== SALT_BYTES || expected.length !== DERIVED_KEY_BYTES) {
    return false;
  }

  const actual = (await scryptAsync(pin, salt, DERIVED_KEY_BYTES)) as Buffer;
  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Computes escalating lockout window after failed PIN attempts:
 * 5 attempts -> level 1 (60s), next 5 -> level 2 (300s), next 5+ -> level 3 (900s).
 */
export function computeFailedPinTransition(
  currentFailedAttempts: number,
  currentLockoutLevel: number,
  nowMs: number = Date.now()
): {
  failedAttempts: number;
  lockoutLevel: number;
  lockedUntilMs: number | null;
  lockoutDurationSec: number;
} {
  const nextAttempts = currentFailedAttempts + 1;
  if (nextAttempts < PIN_MAX_FAILED_ATTEMPTS) {
    return {
      failedAttempts: nextAttempts,
      lockoutLevel: currentLockoutLevel,
      lockedUntilMs: null,
      lockoutDurationSec: 0,
    };
  }

  const nextLevel = Math.min(currentLockoutLevel + 1, PIN_LOCKOUT_DURATIONS_SEC.length);
  const durationSec = PIN_LOCKOUT_DURATIONS_SEC[nextLevel - 1];
  return {
    failedAttempts: 0,
    lockoutLevel: nextLevel,
    lockedUntilMs: nowMs + durationSec * 1000,
    lockoutDurationSec: durationSec,
  };
}

export function generateUnlockToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashUnlockToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export { SCRYPT_OPTIONS };
