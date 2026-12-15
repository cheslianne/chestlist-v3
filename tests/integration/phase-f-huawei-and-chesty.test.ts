import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { InMemoryPhaseFStore } from '../../apps/api/src/services/phaseFStore';
import { isEncryptedPayload } from '../../apps/api/src/services/crypto';
import type { HuaweiCloudClient } from '../../apps/api/src/hono/routes/huawei';

const USERS: Record<string, { id: string; email: string }> = {
  'token-user-a': { id: 'user-a', email: 'ches@example.com' },
  'token-user-b': { id: 'user-b', email: 'friend@example.com' },
};

function setupPhaseFServer(overrides?: { huaweiClient?: HuaweiCloudClient }) {
  const diaryKey = crypto.randomBytes(32).toString('hex');
  const healthKey = crypto.randomBytes(32).toString('hex');
  const config = loadServerConfig({
    NODE_ENV: 'test',
    APP_URL: 'http://localhost:3000',
    DIARY_ENCRYPTION_KEY: diaryKey,
    HEALTH_TOKEN_ENCRYPTION_KEY: healthKey,
    HUAWEI_CLIENT_ID: 'hw-test-client-id',
    HUAWEI_CLIENT_SECRET: 'hw-test-client-secret',
  });

  const lifeStore = new InMemoryLifeStore(diaryKey);
  const phaseFStore = new InMemoryPhaseFStore(healthKey);

  const mockExchange = vi.fn(async () => ({
    accessToken: 'hw-secret-access-token-v1',
    refreshToken: 'hw-secret-refresh-token-v1',
    expiresInSeconds: 3600,
    scopes: [
      'https://www.huawei.com/healthkit/sleep.read',
      'https://www.huawei.com/healthkit/step.read',
    ],
  }));

  const mockRefresh = vi.fn(async () => ({
    accessToken: 'hw-refreshed-access-token-v2',
    refreshToken: 'hw-refreshed-refresh-token-v2',
    expiresInSeconds: 3600,
    scopes: [
      'https://www.huawei.com/healthkit/sleep.read',
      'https://www.huawei.com/healthkit/step.read',
    ],
  }));

  // Mirrors the documented Health Service Kit `sampleSet:polymerize` response shape:
  // nanosecond times and `{ fieldName, integerValue | floatValue }` values.
  const MANILA = 8 * 60 * 60 * 1000;
  const ns = (isoLocal: string) => (Date.parse(`${isoLocal}:00Z`) - MANILA) * 1e6;
  const point = (dataTypeName: string, start: string, end: string, value: object[]) => ({
    startTime: ns(start),
    endTime: ns(end),
    dataTypeName,
    value,
  });
  const cloudPayload = {
    group: [
      {
        sampleSet: [
          {
            samplePoints: [
              point(
                'com.huawei.continuous.sleep.fragment',
                '2026-12-08T23:05',
                '2026-12-09T01:05',
                [{ fieldName: 'sleep_state', integerValue: 1 }]
              ),
              point(
                'com.huawei.continuous.sleep.fragment',
                '2026-12-09T01:05',
                '2026-12-09T03:05',
                [{ fieldName: 'sleep_state', integerValue: 3 }]
              ),
              point(
                'com.huawei.continuous.sleep.fragment',
                '2026-12-09T03:05',
                '2026-12-09T03:15',
                [{ fieldName: 'sleep_state', integerValue: 4 }]
              ),
              point(
                'com.huawei.continuous.sleep.fragment',
                '2026-12-09T03:15',
                '2026-12-09T04:55',
                [{ fieldName: 'sleep_state', integerValue: 2 }]
              ),
              point(
                'com.huawei.continuous.sleep.fragment',
                '2026-12-09T04:55',
                '2026-12-09T06:50',
                [{ fieldName: 'sleep_state', integerValue: 1 }]
              ),
              // Afternoon nap (state 5) is not counted as night sleep
              point(
                'com.huawei.continuous.sleep.fragment',
                '2026-12-09T13:00',
                '2026-12-09T13:40',
                [{ fieldName: 'sleep_state', integerValue: 5 }]
              ),
            ],
          },
          {
            samplePoints: [
              point('com.huawei.continuous.steps.delta', '2026-12-09T08:00', '2026-12-09T09:00', [
                { fieldName: 'steps_delta', integerValue: 5000 },
              ]),
              point('com.huawei.continuous.steps.delta', '2026-12-09T17:00', '2026-12-09T18:00', [
                { fieldName: 'steps_delta', integerValue: 3120 },
              ]),
              point(
                'com.huawei.instantaneous.resting_heart_rate',
                '2026-12-09T07:00',
                '2026-12-09T07:00',
                [{ fieldName: 'resting_heart_rate', floatValue: 60 }]
              ),
              point('com.huawei.instantaneous.stress', '2026-12-09T10:00', '2026-12-09T10:00', [
                { fieldName: 'score', integerValue: 28 },
              ]),
            ],
          },
        ],
      },
    ],
  };

  const mockFetchSamples = vi.fn(
    async (_input: { accessToken: string; clientId: string; startMs: number; endMs: number }) =>
      cloudPayload
  );

  const huaweiCloudClient: HuaweiCloudClient = overrides?.huaweiClient ?? {
    exchangeAuthCode: mockExchange,
    refreshAccessToken: mockRefresh,
    fetchSamples: mockFetchSamples,
    fetchActivityRecords: vi.fn(async () => ({ activityRecord: [] })),
  };

  const { app } = createApp({
    config,
    lifeStore,
    phaseFStore,
    huaweiCloudClient,
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });

  return { app, lifeStore, phaseFStore, mockExchange, mockRefresh, mockFetchSamples };
}

describe('Integration: Phase F — Direct Huawei Health Kit Cloud OAuth', () => {
  it('completes CSRF-verified OAuth flow, encrypts tokens with AES-256-GCM, auto-refreshes expired token on sync, and wipes tokens on disconnect', async () => {
    const { app, lifeStore, phaseFStore, mockRefresh, mockFetchSamples } = setupPhaseFServer();

    // 1. Initial status is disconnected
    const status0 = await request(app)
      .get('/api/v1/integrations/huawei/status')
      .set('Authorization', 'Bearer token-user-a');
    expect(status0.status).toBe(200);
    expect(status0.body.data.oauthConfigured).toBe(true);
    expect(status0.body.data.status).toBe('disconnected');

    // 2. Request signed authorization URL
    const authUrlRes = await request(app)
      .get('/api/v1/integrations/huawei/auth-url')
      .set('Authorization', 'Bearer token-user-a');
    expect(authUrlRes.status).toBe(200);
    const parsedUrl = new URL(authUrlRes.body.data.authUrl);
    const signedState = parsedUrl.searchParams.get('state') || '';
    expect(signedState.includes('.')).toBe(true);

    // 3. Rejects tampered CSRF state
    const badCb = await request(app)
      .get(`/api/v1/integrations/huawei/callback?code=auth-code-1&state=${signedState}tampered`)
      .set('Accept', 'application/json');
    expect(badCb.status).toBe(400);
    expect(badCb.body.error.code).toBe('INVALID_HUAWEI_STATE');

    // 4. Valid callback exchanges code and stores ONLY AES-256-GCM ciphertexts (never plaintext!)
    const okCb = await request(app)
      .get(
        `/api/v1/integrations/huawei/callback?code=auth-code-1&state=${encodeURIComponent(signedState)}`
      )
      .set('Accept', 'application/json');
    expect(okCb.status).toBe(200);
    expect(okCb.body.data.connected).toBe(true);

    const rawCipherRow = phaseFStore.rawHuaweiCiphertexts.get('user-a');
    expect(rawCipherRow).toBeDefined();
    expect(rawCipherRow?.status).toBe('connected');
    expect(isEncryptedPayload(rawCipherRow?.accessCipher || '')).toBe(true);
    expect(isEncryptedPayload(rawCipherRow?.refreshCipher || '')).toBe(true);
    expect(rawCipherRow?.accessCipher).not.toContain('hw-secret-access-token-v1');
    expect(rawCipherRow?.refreshCipher).not.toContain('hw-secret-refresh-token-v1');

    // 5. Force token expiry and verify /sync transparently refreshes token & persists daily_energy_logs
    if (rawCipherRow) {
      rawCipherRow.tokenExpiresAt = new Date(Date.now() - 60_000).toISOString();
    }

    const syncRes = await request(app)
      .post('/api/v1/integrations/huawei/sync')
      .set('Authorization', 'Bearer token-user-a')
      .send({ date: '2026-12-09', days: 1 });
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.synced).toBe(true);
    expect(syncRes.body.data.syncedDates).toEqual(['2026-12-09']);
    expect(syncRes.body.data.source).toBe('huawei_api');
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    // One window per day, starting 6h early (18:00 the evening before, Manila) for the night's sleep
    expect(mockFetchSamples).toHaveBeenCalledWith({
      accessToken: 'hw-refreshed-access-token-v2',
      clientId: 'hw-test-client-id',
      startMs: Date.parse('2026-12-08T18:00:00Z') - 8 * 60 * 60 * 1000,
      endMs: Date.parse('2026-12-10T00:00:00Z') - 8 * 60 * 60 * 1000 - 1,
    });

    const savedLog = await lifeStore.getDailyEnergyLog('user-a', '2026-12-09');
    expect(savedLog).toMatchObject({
      // light 120 + 115, deep 120, REM 100 (awake 10 and the nap are not sleep)
      sleepMinutes: 455,
      bedtime: '23:05',
      wakeTime: '06:50',
      sleepStages: { deepMin: 120, lightMin: 235, remMin: 100, awakeMin: 10 },
      steps: 8120,
      restingHr: 60,
      stressScore: 28,
      source: 'huawei_api',
    });

    // Automatic sync right after a sync is skipped (15-minute cooldown)
    const autoSync = await request(app)
      .post('/api/v1/integrations/huawei/sync')
      .set('Authorization', 'Bearer token-user-a')
      .send({ auto: true });
    expect(autoSync.status).toBe(200);
    expect(autoSync.body.data.skipped).toBe(true);
    expect(mockFetchSamples).toHaveBeenCalledTimes(1);

    // 6. User B cannot sync using User A's connection
    const userBSync = await request(app)
      .post('/api/v1/integrations/huawei/sync')
      .set('Authorization', 'Bearer token-user-b')
      .send({ date: '2026-12-09' });
    expect(userBSync.status).toBe(400);
    expect(userBSync.body.error.code).toBe('HUAWEI_NOT_CONNECTED');

    // 7. Disconnect wipes encrypted tokens and blocks future syncs
    const discRes = await request(app)
      .delete('/api/v1/integrations/huawei/disconnect')
      .set('Authorization', 'Bearer token-user-a');
    expect(discRes.status).toBe(200);
    expect(discRes.body.data.status).toBe('disconnected');
    expect(phaseFStore.rawHuaweiCiphertexts.get('user-a')?.accessCipher).toBeNull();
    expect(phaseFStore.rawHuaweiCiphertexts.get('user-a')?.refreshCipher).toBeNull();

    const syncAfterDisc = await request(app)
      .post('/api/v1/integrations/huawei/sync')
      .set('Authorization', 'Bearer token-user-a')
      .send({ date: '2026-12-09' });
    expect(syncAfterDisc.status).toBe(400);
    expect(syncAfterDisc.body.error.code).toBe('HUAWEI_NOT_CONNECTED');
  });
});

describe('Integration: Phase F — Chesty Companion, Append-Only Stars Ledger & Closet', () => {
  it('handles idempotent daily check-in, milestone Stars, Closet unlock gating, profile updates, and strict user isolation', async () => {
    const { app } = setupPhaseFServer();

    // 1. Requires auth
    const unauth = await request(app).get('/api/v1/companion');
    expect(unauth.status).toBe(401);

    // 2. First daily check-in awards +5 ★, second check-in same day is idempotent (0 ★)
    const ci1 = await request(app)
      .post('/api/v1/companion/checkin')
      .set('Authorization', 'Bearer token-user-a');
    expect(ci1.status).toBe(200);
    expect(ci1.body.data.alreadyCheckedIn).toBe(false);
    expect(ci1.body.data.starsAwarded).toBe(5);
    expect(ci1.body.data.dashboard.starsBalance).toBe(5);
    expect(ci1.body.data.dashboard.companion.currentStreak).toBe(1);

    const ci2 = await request(app)
      .post('/api/v1/companion/checkin')
      .set('Authorization', 'Bearer token-user-a');
    expect(ci2.status).toBe(200);
    expect(ci2.body.data.alreadyCheckedIn).toBe(true);
    expect(ci2.body.data.starsAwarded).toBe(0);
    expect(ci2.body.data.dashboard.starsBalance).toBe(5);

    // 3. Cannot equip locked Closet item before unlocking (403)
    const lockedEquip = await request(app)
      .patch('/api/v1/companion/profile')
      .set('Authorization', 'Bearer token-user-a')
      .send({ equippedAccessory: 'acc-glasses' });
    expect(lockedEquip.status).toBe(403);
    expect(lockedEquip.body.error.code).toBe('CLOSET_ITEM_LOCKED');

    // 4. Cannot unlock item when balance < cost (409 INSUFFICIENT_STARS)
    const tooExpensive = await request(app)
      .post('/api/v1/companion/closet/acc-glasses/unlock')
      .set('Authorization', 'Bearer token-user-a');
    expect(tooExpensive.status).toBe(409);
    expect(tooExpensive.body.error.code).toBe('INSUFFICIENT_STARS');

    // 5. Earn idempotent milestones (Sunday Reset +15 ★, Habit Bloom +10 ★ -> 30 ★ total)
    const m1 = await request(app)
      .post('/api/v1/companion/reward')
      .set('Authorization', 'Bearer token-user-a')
      .send({ kind: 'sunday_reset', date: '2026-12-09' });
    expect(m1.status).toBe(200);
    expect(m1.body.data.starsAwarded).toBe(15);

    const m1Dup = await request(app)
      .post('/api/v1/companion/reward')
      .set('Authorization', 'Bearer token-user-a')
      .send({ kind: 'sunday_reset', date: '2026-12-09' });
    expect(m1Dup.body.data.awarded).toBe(false);
    expect(m1Dup.body.data.starsAwarded).toBe(0);

    const m2 = await request(app)
      .post('/api/v1/companion/reward')
      .set('Authorization', 'Bearer token-user-a')
      .send({ kind: 'habit_bloom', date: '2026-12-09' });
    expect(m2.body.data.dashboard.starsBalance).toBe(30);

    // 6. Unlock Study Glasses (20 ★) -> auto-equips, balance drops to 10 ★, lifetime stays 30 ★!
    const unlockRes = await request(app)
      .post('/api/v1/companion/closet/acc-glasses/unlock')
      .set('Authorization', 'Bearer token-user-a');
    expect(unlockRes.status).toBe(201);
    expect(unlockRes.body.data.alreadyUnlocked).toBe(false);
    expect(unlockRes.body.data.dashboard.starsBalance).toBe(10);
    expect(unlockRes.body.data.dashboard.lifetimeStars).toBe(30);
    expect(unlockRes.body.data.dashboard.companion.equippedAccessory).toBe('acc-glasses');

    // 7. Rename Chesty cleanly
    const renameRes = await request(app)
      .patch('/api/v1/companion/profile')
      .set('Authorization', 'Bearer token-user-a')
      .send({ name: 'Mochi Chest' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data.dashboard.companion.name).toBe('Mochi Chest');

    // 8. User B sees a completely isolated fresh Chesty with 0 Stars
    const userBGet = await request(app)
      .get('/api/v1/companion')
      .set('Authorization', 'Bearer token-user-b');
    expect(userBGet.status).toBe(200);
    expect(userBGet.body.data.companion.name).toBe('Chesty');
    expect(userBGet.body.data.starsBalance).toBe(0);
    expect(userBGet.body.data.unlockedItemIds).toEqual(['hat-beret']);
  });
});
