import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptText, encryptText, isEncryptedPayload } from '../../../apps/api/src/services/crypto';
import {
  computeFailedPinTransition,
  hashPinScrypt,
  isValidDiaryPin,
  verifyPinScrypt,
} from '../../../apps/api/src/services/pin';

const TEST_KEY = crypto.randomBytes(32).toString('hex');
const OTHER_KEY = crypto.randomBytes(32).toString('hex');

describe('server/services/crypto (AES-256-GCM ADR-006)', () => {
  it('encrypts and decrypts UTF-8 Taglish diary text with unique random IVs', () => {
    const sample = 'Slow Sunday before finals — ₱185 iced coffee at Kapihan ☕✨';
    const c1 = encryptText(sample, TEST_KEY);
    const c2 = encryptText(sample, TEST_KEY);

    expect(isEncryptedPayload(c1)).toBe(true);
    expect(c1).not.toContain('finals');
    expect(c1).not.toBe(c2); // Unique random IV each time
    expect(decryptText(c1, TEST_KEY)).toBe(sample);
    expect(decryptText(c2, TEST_KEY)).toBe(sample);
  });

  it('rejects tampered ciphertexts or wrong keys', () => {
    const encrypted = encryptText('Private journal entry', TEST_KEY);
    expect(() => decryptText(encrypted, OTHER_KEY)).toThrow();

    const tampered = encrypted.slice(0, -2) + (encrypted.endsWith('aa') ? 'bb' : 'aa');
    expect(() => decryptText(tampered, TEST_KEY)).toThrow();
  });
});

describe('server/services/pin (scrypt & escalating lockouts ADR-006)', () => {
  it('validates 4-digit PIN format strictly', () => {
    expect(isValidDiaryPin('1234')).toBe(true);
    expect(isValidDiaryPin('0000')).toBe(true);
    expect(isValidDiaryPin('123')).toBe(false);
    expect(isValidDiaryPin('12345')).toBe(false);
    expect(isValidDiaryPin('12ab')).toBe(false);
  });

  it('hashes with unique random salt and verifies in constant time', async () => {
    const h1 = await hashPinScrypt('4829');
    const h2 = await hashPinScrypt('4829');
    expect(h1).not.toBe(h2);
    expect(await verifyPinScrypt('4829', h1)).toBe(true);
    expect(await verifyPinScrypt('0000', h1)).toBe(false);
  });

  it('escalates lockout duration after 5 failures: 60s -> 300s -> 900s', () => {
    const t0 = 1_700_000_000_000;
    expect(computeFailedPinTransition(3, 0, t0).lockedUntilMs).toBeNull();

    const lvl1 = computeFailedPinTransition(4, 0, t0);
    expect(lvl1.lockoutLevel).toBe(1);
    expect(lvl1.lockoutDurationSec).toBe(60);

    const lvl2 = computeFailedPinTransition(4, 1, t0);
    expect(lvl2.lockoutLevel).toBe(2);
    expect(lvl2.lockoutDurationSec).toBe(300);

    const lvl3 = computeFailedPinTransition(4, 2, t0);
    expect(lvl3.lockoutLevel).toBe(3);
    expect(lvl3.lockoutDurationSec).toBe(900);

    // Caps at 900s
    expect(computeFailedPinTransition(4, 3, t0).lockoutDurationSec).toBe(900);
  });
});
