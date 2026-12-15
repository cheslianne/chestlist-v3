import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { isEncryptedPayload } from '../../apps/api/src/services/crypto';
import type { HuaweiScreenshotExtractor } from '../../apps/api/src/hono/routes/energyCycle';

const USERS: Record<string, { id: string; email: string }> = {
  'token-user-a': { id: 'user-a', email: 'ches@example.com' },
  'token-user-b': { id: 'user-b', email: 'friend@example.com' },
};

// Minimal valid PNG magic header + padding bytes
const VALID_PNG_BASE64 = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('0000000d494844520000000100000001', 'hex'),
]).toString('base64');

function setupEnergyServer(extractor?: HuaweiScreenshotExtractor) {
  const encKey = crypto.randomBytes(32).toString('hex');
  const config = loadServerConfig({
    NODE_ENV: 'test',
    DIARY_ENCRYPTION_KEY: encKey,
  });
  const lifeStore = new InMemoryLifeStore(encKey);

  const { app } = createApp({
    config,
    lifeStore,
    enableRateLimits: false,
    huaweiScreenshotExtractor:
      extractor ??
      (async () => ({
        sleepMinutes: 460,
        bedtime: '23:10',
        wakeTime: '06:50',
        sleepScore: 86,
        sleepStages: { deepMin: 120, lightMin: 245, remMin: 95, awakeMin: 10 },
        confidence: 0.94,
        summary: 'Detected 7h 40m of restorative sleep from Huawei Health.',
      })),
    verifyToken: async (token) => USERS[token] ?? null,
  });

  return { app, lifeStore };
}

describe('Integration: /api/v1/energy-cycle/* (RA 10173 SPI, Huawei Vision & Day Coach)', () => {
  it('blocks unauthenticated requests with 401 UNAUTHORIZED', async () => {
    const { app } = setupEnergyServer();
    const res = await request(app).get('/api/v1/energy-cycle/dashboard');
    expect(res.status).toBe(401);
  });

  it('enforces explicit RA 10173 opt-in consent, encrypts cycle notes at rest, and isolates users', async () => {
    const { app, lifeStore } = setupEnergyServer();

    // 1. Rejects enabling cycle tracking without explicit consent
    const noConsent = await request(app)
      .put('/api/v1/energy-cycle/cycle/settings')
      .set('Authorization', 'Bearer token-user-a')
      .send({ trackingEnabled: true, avgCycleLength: 29, avgPeriodLength: 5 });
    expect(noConsent.status).toBe(400);
    expect(noConsent.body.error.code).toBe('CONSENT_REQUIRED');

    // 2. Rejects logging a period before opting in
    const beforeOptIn = await request(app)
      .post('/api/v1/energy-cycle/cycle/logs')
      .set('Authorization', 'Bearer token-user-a')
      .send({ periodStartDate: '2026-12-05' });
    expect(beforeOptIn.status).toBe(403);

    // 3. Opts in with consent -> succeeds
    const optIn = await request(app)
      .put('/api/v1/energy-cycle/cycle/settings')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        trackingEnabled: true,
        avgCycleLength: 29,
        avgPeriodLength: 5,
        consentAccepted: true,
      });
    expect(optIn.status).toBe(200);
    expect(optIn.body.data.settings.trackingEnabled).toBe(true);
    expect(optIn.body.data.settings.consentAcceptedAt).toBeTruthy();

    // 4. Saves period log with sensitive note -> verified encrypted at rest
    const logRes = await request(app)
      .post('/api/v1/energy-cycle/cycle/logs')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        periodStartDate: '2026-12-08',
        periodEndDate: '2026-12-12',
        notes: 'Very private cycle note',
      });
    expect(logRes.status).toBe(201);
    const logId = logRes.body.data.log.id as string;
    const rawStored = lifeStore.rawCycleLogCiphertexts.get(logId);
    expect(isEncryptedPayload(rawStored)).toBe(true);
    expect(rawStored).not.toContain('Very private cycle note');
    expect(logRes.body.data.log.notes).toBe('Very private cycle note');

    // 5. Cross-user isolation: User B cannot read or delete User A's cycle log
    const userBLogs = await request(app)
      .get('/api/v1/energy-cycle/cycle/logs')
      .set('Authorization', 'Bearer token-user-b');
    expect(userBLogs.status).toBe(200);
    expect(userBLogs.body.data.logs).toHaveLength(0);

    const userBDelete = await request(app)
      .delete(`/api/v1/energy-cycle/cycle/logs/${logId}`)
      .set('Authorization', 'Bearer token-user-b');
    expect(userBDelete.status).toBe(404);
  });

  it('validates Huawei screenshot magic bytes, wipes buffer after RAM extraction, and handles unreadable images', async () => {
    let observedBuf: Buffer | null = null;
    const { app } = setupEnergyServer(async (buf) => {
      observedBuf = buf;
      return {
        sleepMinutes: 435,
        bedtime: '23:30',
        wakeTime: '06:45',
        sleepScore: 82,
        sleepStages: { deepMin: 105, lightMin: 240, remMin: 90, awakeMin: 12 },
        confidence: 0.9,
        summary: '7h 15m sleep extracted cleanly.',
      };
    });

    // Rejects spoofed plain text pretending to be JPEG
    const fakeImg = await request(app)
      .post('/api/v1/energy-cycle/import-huawei-screenshot')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        imageBase64: `data:image/jpeg;base64,${Buffer.from('not-a-real-image-at-all').toString('base64')}`,
      });
    expect(fakeImg.status).toBe(400);
    expect(fakeImg.body.error.code).toBe('INVALID_IMAGE_FORMAT');

    // Accepts genuine PNG header & wipes RAM buffer immediately after extraction
    const okRes = await request(app)
      .post('/api/v1/energy-cycle/import-huawei-screenshot')
      .set('Authorization', 'Bearer token-user-a')
      .send({ imageBase64: `data:image/png;base64,${VALID_PNG_BASE64}` });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.proposal.sleepMinutes).toBe(435);
    expect(observedBuf).not.toBeNull();
    expect(observedBuf!.every((b) => b === 0)).toBe(true);

    // Unreadable screenshot returns graceful 422
    const { app: unreadableApp } = setupEnergyServer(async () => null);
    const unreadable = await request(unreadableApp)
      .post('/api/v1/energy-cycle/import-huawei-screenshot')
      .set('Authorization', 'Bearer token-user-a')
      .send({ imageBase64: VALID_PNG_BASE64 });
    expect(unreadable.status).toBe(422);
    expect(unreadable.body.error.code).toBe('UNREADABLE_SCREENSHOT');
  });

  it('saves daily sleep/energy/mood check-in and generates Day Coach plan & Pattern report', async () => {
    const { app } = setupEnergyServer();

    const saveDaily = await request(app)
      .put('/api/v1/energy-cycle/daily/2026-12-09')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        sleepMinutes: 450,
        bedtime: '23:00',
        wakeTime: '06:30',
        energyLevel: '50',
        mood: 'Calm',
        weather: 'Partly Cloudy',
      });
    expect(saveDaily.status).toBe(200);
    expect(saveDaily.body.data.sleepQuality.band).toBe('sweet_spot');

    const planRes = await request(app)
      .post('/api/v1/energy-cycle/day-plan')
      .set('Authorization', 'Bearer token-user-a')
      .send({ date: '2026-12-09' });
    expect(planRes.status).toBe(200);
    expect(planRes.body.data.plan.recommendedCapacityMinutes).toBeGreaterThan(0);

    const patternsRes = await request(app)
      .post('/api/v1/energy-cycle/patterns')
      .set('Authorization', 'Bearer token-user-a')
      .send({ days: 30, endDate: '2026-12-09' });
    expect(patternsRes.status).toBe(200);
    expect(patternsRes.body.data.report.daysTracked).toBe(1);
    expect(patternsRes.body.data.report.topMood).toBe('Calm');
  });
});
