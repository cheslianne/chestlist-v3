import crypto from 'node:crypto';

const CIPHER_PREFIX = 'aes256gcm:v1:';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;

function parseHexKey(keyHex: string): Buffer {
  if (!/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new Error('Encryption key must be a 64-character hex string (32 bytes).');
  }
  return Buffer.from(keyHex, 'hex');
}

export function isEncryptedPayload(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(CIPHER_PREFIX);
}

/**
 * Encrypts sensitive diary or cycle text using AES-256-GCM with a fresh random 96-bit IV.
 * Output format: `aes256gcm:v1:<ivHex>:<authTagHex>:<ciphertextHex>`
 */
export function encryptText(plaintext: string, keyHex: string): string {
  const key = parseHexKey(keyHex);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${CIPHER_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts an AES-256-GCM payload produced by `encryptText`.
 * Throws if the ciphertext or auth tag was tampered with or the key is wrong.
 */
export function decryptText(payload: string, keyHex: string): string {
  if (!isEncryptedPayload(payload)) {
    throw new Error('Invalid encrypted payload prefix.');
  }

  const key = parseHexKey(keyHex);
  const parts = payload.slice(CIPHER_PREFIX.length).split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload.');
  }

  const [ivHex, tagHex, dataHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(tagHex, 'hex');
  const encrypted = Buffer.from(dataHex, 'hex');

  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error('Invalid IV or authentication tag length.');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}
