import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/app';
import { loadServerConfig } from '../../server/config';
import { InMemoryNotesStore } from '../../server/services/notesStore';
import { NOTES_UNLOCK_TTL_MS } from '../../server/services/pin';
import { isEncryptedPayload } from '../../server/services/crypto';

const USERS: Record<string, { id: string; email: string; password: string }> = {
  'token-user-a': { id: 'user-a', email: 'ches@example.com', password: 'Password123' },
  'token-user-b': { id: 'user-b', email: 'friend@example.com', password: 'FriendPass123' },
};

function setupTestServer() {
  let fakeNow = 1_750_000_000_000;
  const encKey = crypto.randomBytes(32).toString('hex');
  const config = loadServerConfig({
    NODE_ENV: 'test',
    DIARY_ENCRYPTION_KEY: encKey,
  });
  const store = new InMemoryNotesStore(encKey);

  const { app } = createApp({
    config,
    notesStore: store,
    enableRateLimits: false,
    nowFn: () => fakeNow,
    verifyToken: async (token) => {
      const u = USERS[token];
      return u ? { id: u.id, email: u.email } : null;
    },
    verifyPassword: async (email, password) => {
      const u = Object.values(USERS).find((rec) => rec.email === email);
      return Boolean(u && u.password === password);
    },
  });

  return {
    app,
    store,
    advanceMs(ms: number) {
      fakeNow += ms;
    },
  };
}

describe('Integration: /api/v1/notes/* PIN Security, Encryption & Isolation (ADR-006)', () => {
  it('rejects unauthenticated requests with 401 UNAUTHORIZED', async () => {
    const { app } = setupTestServer();
    const res = await request(app).get('/api/v1/notes/pin-status');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('encrypts diary prose at rest, blocks locked access with 423, and auto-locks after 10 min', async () => {
    const { app, store, advanceMs } = setupTestServer();
    const agent = request.agent(app);

    // 1. Initially unconfigured & locked
    const status0 = await agent
      .get('/api/v1/notes/pin-status')
      .set('Authorization', 'Bearer token-user-a');
    expect(status0.status).toBe(200);
    expect(status0.body.data.isConfigured).toBe(false);
    expect(status0.body.data.isUnlocked).toBe(false);

    // 2. Trying to read entries before unlock returns 423 NOTES_LOCKED
    const lockedRead = await agent
      .get('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-a');
    expect(lockedRead.status).toBe(423);
    expect(lockedRead.body.error.code).toBe('NOTES_LOCKED');

    // 3. Set 4-digit PIN (sets HttpOnly unlock cookie)
    const setRes = await agent
      .post('/api/v1/notes/pin/set')
      .set('Authorization', 'Bearer token-user-a')
      .send({ pin: '2468' });
    expect(setRes.status).toBe(200);
    expect(setRes.headers['set-cookie']?.[0]).toContain('HttpOnly');

    // 4. Save a diary entry — verify stored at rest as AES-256-GCM ciphertext (never plaintext!)
    const secretProse = 'Super secret Sunday thoughts about finals and coffee.';
    const saveRes = await agent
      .post('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        date: '2026-12-13',
        content: secretProse,
        mood: 'Calm',
      });
    expect(saveRes.status).toBe(200);
    const entryId = saveRes.body.data.entry.id as string;

    const rawCiphertext = store.getRawStoredCiphertext('user-a', entryId);
    expect(isEncryptedPayload(rawCiphertext)).toBe(true);
    expect(rawCiphertext).not.toContain('finals');

    // 5. Reading while unlocked decrypts cleanly
    const readRes = await agent
      .get('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-a');
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.entries).toHaveLength(1);
    expect(readRes.body.data.entries[0].content).toBe(secretProse);

    // 6. After 10+ minutes of inactivity, server automatically returns 423 NOTES_LOCKED
    advanceMs(NOTES_UNLOCK_TTL_MS + 1000);
    const expiredRead = await agent
      .get('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-a');
    expect(expiredRead.status).toBe(423);
    expect(expiredRead.body.error.code).toBe('NOTES_LOCKED');
  });

  it('enforces 5-attempt escalating lockout and preserves encrypted entries on Forgot PIN reset', async () => {
    const { app, advanceMs } = setupTestServer();
    const agent = request.agent(app);

    await agent
      .post('/api/v1/notes/pin/set')
      .set('Authorization', 'Bearer token-user-a')
      .send({ pin: '1234' });

    await agent
      .post('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-a')
      .send({ date: '2026-12-13', content: 'Keep me safe after PIN reset!', mood: 'Grateful' });

    await agent.post('/api/v1/notes/lock').set('Authorization', 'Bearer token-user-a');

    // 4 wrong attempts -> 401
    for (let i = 0; i < 4; i++) {
      const bad = await agent
        .post('/api/v1/notes/unlock')
        .set('Authorization', 'Bearer token-user-a')
        .send({ pin: '9999' });
      expect(bad.status).toBe(401);
      expect(bad.body.data.isLocked).toBe(false);
    }

    // 5th wrong attempt -> 429 locked for 60s
    const fifth = await agent
      .post('/api/v1/notes/unlock')
      .set('Authorization', 'Bearer token-user-a')
      .send({ pin: '9999' });
    expect(fifth.status).toBe(429);
    expect(fifth.body.data.isLocked).toBe(true);
    expect(fifth.body.data.remainingLockoutSeconds).toBe(60);

    // Wrong account password on Forgot PIN -> 401
    const badReset = await agent
      .post('/api/v1/notes/pin/reset')
      .set('Authorization', 'Bearer token-user-a')
      .send({ password: 'WrongPassword', newPin: '5678' });
    expect(badReset.status).toBe(401);

    // Correct account password resets PIN and preserves 100% of encrypted diary entries
    const goodReset = await agent
      .post('/api/v1/notes/pin/reset')
      .set('Authorization', 'Bearer token-user-a')
      .send({ password: 'Password123', newPin: '5678' });
    expect(goodReset.status).toBe(200);

    advanceMs(1000);
    const listAfterReset = await agent
      .get('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-a');
    expect(listAfterReset.status).toBe(200);
    expect(listAfterReset.body.data.entries[0].content).toBe('Keep me safe after PIN reset!');
  });

  it('prevents cross-user access and strips spoofed user_id payloads', async () => {
    const { app } = setupTestServer();
    const agentA = request.agent(app);
    const agentB = request.agent(app);

    await agentA
      .post('/api/v1/notes/pin/set')
      .set('Authorization', 'Bearer token-user-a')
      .send({ pin: '1111' });
    await agentA
      .post('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-a')
      .send({ date: '2026-12-13', content: 'User A private entry', mood: 'Calm' });

    await agentB
      .post('/api/v1/notes/pin/set')
      .set('Authorization', 'Bearer token-user-b')
      .send({ pin: '2222' });

    // User B attempts to spoof user_id = 'user-a'
    await agentB
      .post('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-b')
      .send({
        user_id: 'user-a',
        date: '2026-12-13',
        content: 'Spoof attempt',
        mood: 'Calm',
      });

    const listA = await agentA
      .get('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-a');
    const listB = await agentB
      .get('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-b');

    expect(listA.body.data.entries).toHaveLength(1);
    expect(listA.body.data.entries[0].content).toBe('User A private entry');
    expect(listB.body.data.entries).toHaveLength(1);
    expect(listB.body.data.entries[0].content).toBe('Spoof attempt');
  });

  it('refuses to overwrite another user\'s diary entry by reusing its id', async () => {
    const { app } = setupTestServer();
    const agentA = request.agent(app);
    const agentB = request.agent(app);

    await agentA
      .post('/api/v1/notes/pin/set')
      .set('Authorization', 'Bearer token-user-a')
      .send({ pin: '1111' });
    const created = await agentA
      .post('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-a')
      .send({ date: '2026-12-13', content: 'User A original', mood: 'Calm' });
    const entryId = created.body.data.entry.id as string;

    await agentB
      .post('/api/v1/notes/pin/set')
      .set('Authorization', 'Bearer token-user-b')
      .send({ pin: '2222' });
    const hijack = await agentB
      .post('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-b')
      .send({ id: entryId, date: '2026-12-13', content: 'Overwritten by B', mood: 'Sad' });
    expect(hijack.status).toBe(404);
    expect(hijack.body.error.code).toBe('DIARY_ENTRY_NOT_FOUND');

    const listA = await agentA
      .get('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-a');
    expect(listA.body.data.entries[0].content).toBe('User A original');

    // The owner can still edit their own entry by id
    const ownEdit = await agentA
      .post('/api/v1/notes/entries')
      .set('Authorization', 'Bearer token-user-a')
      .send({ id: entryId, date: '2026-12-13', content: 'User A edited', mood: 'Calm' });
    expect(ownEdit.status).toBe(200);
  });

  it('counts parallel wrong PIN guesses so they cannot bypass the lockout', async () => {
    const { app } = setupTestServer();
    const agent = request.agent(app);

    await agent
      .post('/api/v1/notes/pin/set')
      .set('Authorization', 'Bearer token-user-a')
      .send({ pin: '1234' });
    await agent.post('/api/v1/notes/lock').set('Authorization', 'Bearer token-user-a');

    const guesses = await Promise.all(
      ['0000', '0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009'].map((pin) =>
        request(app)
          .post('/api/v1/notes/unlock')
          .set('Authorization', 'Bearer token-user-a')
          .send({ pin })
      )
    );

    // Only 4 plain failures are allowed before the 5th triggers lockout; the rest are refused
    expect(guesses.filter((r) => r.status === 401)).toHaveLength(4);
    expect(guesses.filter((r) => r.status === 429)).toHaveLength(6);

    // Even the correct PIN is refused while locked out
    const correctWhileLocked = await agent
      .post('/api/v1/notes/unlock')
      .set('Authorization', 'Bearer token-user-a')
      .send({ pin: '1234' });
    expect(correctWhileLocked.status).toBe(429);
  });
});
