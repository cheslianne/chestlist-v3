import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app';
import { loadServerConfig } from '../../server/config';
import { InMemoryLifeStore } from '../../server/services/lifeStore';
import { InMemoryPhaseFStore } from '../../server/services/phaseFStore';
import { isEncryptedPayload } from '../../server/services/crypto';
import type { HuaweiCloudClient } from '../../server/routes/huawei';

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

  const mockFetchMetrics = vi.fn(async ({ logDate }: { accessToken: string; logDate: string }) => ({
    logDate,
    sleepMinutes: 465,
    bedtime: '23:05',
    wakeTime: '06:50',
    sleepScore: 87,
    sleepStages: { deepMin: 120, lightMin: 245, remMin: 100, awakeMin: 10 },
    restingHr: 60,
    stressScore: 28,
    steps: 8120,
  }));

  const huaweiCloudClient: HuaweiCloudClient = overrides?.huaweiClient ?? {
    exchangeAuthCode: mockExchange,
    refreshAccessToken: mockRefresh,
    fetchDayMetrics: mockFetchMetrics,
  };

  const { app } = createApp({
    config,
    lifeStore,
    phaseFStore,
    huaweiCloudClient,
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });

  return { app, lifeStore, phaseFStore, mockExchange, mockRefresh, mockFetchMetrics };
}

describe('Integration: Phase F — Direct Huawei Health Kit Cloud OAuth', () => {
  it('completes CSRF-verified OAuth flow, encrypts tokens with AES-256-GCM, auto-refreshes expired token on sync, and wipes tokens on disconnect', async () => {
    const { app, lifeStore, phaseFStore, mockRefresh, mockFetchMetrics } = setupPhaseFServer();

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
    const setCookie = ([] as string[]).concat(authUrlRes.headers['set-cookie'] ?? []);
    const oauthCookie = setCookie.find((c) => c.startsWith('chestlist_huawei_oauth='))?.split(';')[0] ?? '';
    expect(oauthCookie).not.toBe('');

    // 2b. A valid state completed in a different browser (no nonce cookie) is rejected,
    //     so an attacker cannot attach a victim's Huawei account to their own Chestlist account
    const foreignBrowserCb = await request(app)
      .get(`/api/v1/integrations/huawei/callback?code=auth-code-1&state=${encodeURIComponent(signedState)}`)
      .set('Accept', 'application/json');
    expect(foreignBrowserCb.status).toBe(400);
    expect(foreignBrowserCb.body.error.code).toBe('INVALID_HUAWEI_STATE');

    // 3. Rejects tampered CSRF state
    const badCb = await request(app)
      .get(`/api/v1/integrations/huawei/callback?code=auth-code-1&state=${signedState}tampered`)
      .set('Cookie', oauthCookie)
      .set('Accept', 'application/json');
    expect(badCb.status).toBe(400);
    expect(badCb.body.error.code).toBe('INVALID_HUAWEI_STATE');

    // 4. Valid callback exchanges code and stores ONLY AES-256-GCM ciphertexts (never plaintext!)
    const okCb = await request(app)
      .get(`/api/v1/integrations/huawei/callback?code=auth-code-1&state=${encodeURIComponent(signedState)}`)
      .set('Cookie', oauthCookie)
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
      .send({ date: '2026-12-09' });
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.synced).toBe(true);
    expect(syncRes.body.data.source).toBe('huawei_api');
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(mockFetchMetrics).toHaveBeenCalledWith({
      accessToken: 'hw-refreshed-access-token-v2',
      logDate: '2026-12-09',
    });

    const savedLog = await lifeStore.getDailyEnergyLog('user-a', '2026-12-09');
    expect(savedLog?.sleepMinutes).toBe(465);
    expect(savedLog?.steps).toBe(8120);
    expect(savedLog?.restingHr).toBe(60);
    expect(savedLog?.source).toBe('huawei_api');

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
