import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { InMemoryPhaseFStore } from '../../apps/api/src/services/phaseFStore';
import type { HuaweiCloudClient } from '../../apps/api/src/hono/routes/huawei';
import { getManilaDateString } from '@chestlist/domain/dates';

const today = getManilaDateString();
const yyyymmdd = (d: string) => Number(d.replaceAll('-', ''));
const f = (fieldName: string, integerValue: number) => ({ fieldName, integerValue });

async function setup(opts: { failSummary?: boolean } = {}) {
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
  const client: HuaweiCloudClient = {
    exchangeAuthCode: vi.fn(),
    refreshAccessToken: vi.fn(),
    fetchSamples: vi.fn(async () => ({ group: [] })),
    fetchActivityRecords: vi.fn(async () => ({ activityRecord: [] })),
    fetchDailyStats: vi.fn(async () => {
      if (opts.failSummary) throw new Error('403');
      return {
        group: [
          {
            sampleSet: [
              {
                samplePoints: [
                  {
                    dataTypeName: 'com.huawei.daily_activity_summary',
                    day: yyyymmdd(today),
                    value: [
                      f('steps', 7400),
                      f('activeCalories', 260),
                      f('exerciseTime', 35),
                      f('activeHours', 8),
                      f('stepsGoal', 8000),
                      f('exerciseTimeGoal', 30),
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };
    }),
    fetchSampleTypes: vi.fn(async () => ({ sampleSet: [] })),
  };
  const { app } = createApp({
    config,
    lifeStore,
    phaseFStore,
    huaweiCloudClient: client,
    enableRateLimits: false,
    verifyToken: async () => ({ id: 'user-a', email: 'ches@example.com' }),
  });
  await phaseFStore.saveHuaweiTokens('user-a', {
    accessToken: 'hw-access',
    refreshToken: 'hw-refresh',
    tokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
    scopes: [],
    connectedAt: new Date(Date.now() - 40 * 24 * 3600_000).toISOString(),
  });
  return { app, lifeStore, client };
}

const auth = { Authorization: 'Bearer t' };

describe('Integration: Huawei movement and goals (ADR-047)', () => {
  it('saves the daily movement with goals and serves the Today’s movement card', async () => {
    const { app } = await setup();
    const res = await request(app)
      .post('/api/v1/integrations/huawei/sync')
      .set(auth)
      .send({ days: 1 });
    expect(res.status).toBe(200);
    expect(res.body.data.movementDaysSynced).toBe(1);

    const card = await request(app)
      .get(`/api/v1/integrations/huawei/movement?date=${today}`)
      .set(auth);
    expect(card.status).toBe(200);
    expect(card.body.data.day).toMatchObject({
      steps: 7400,
      stepsGoal: 8000,
      activeMinutes: 35,
      activeMinutesGoal: 30,
    });
    expect(card.body.data.rings[0]).toMatchObject({ key: 'steps', value: 7400, goal: 8000 });
    expect(card.body.data.year.totalSteps).toBe(7400);
  });

  it('keeps syncing when the daily summary is refused', async () => {
    const { app } = await setup({ failSummary: true });
    const res = await request(app)
      .post('/api/v1/integrations/huawei/sync')
      .set(auth)
      .send({ days: 1 });
    expect(res.status).toBe(200);
    expect(res.body.data.movementDaysSynced).toBe(0);
  });
});

describe('Integration: Huawei Health Kit access not approved yet', () => {
  it('answers HUAWEI_ACCESS_PENDING with a calm message when Huawei returns 403', async () => {
    const { app, client } = await setup();
    const { HuaweiCloudForbiddenError } = await import('../../apps/api/src/hono/routes/huawei');
    (client.fetchSamples as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new HuaweiCloudForbiddenError()
    );
    const res = await request(app)
      .post('/api/v1/integrations/huawei/sync')
      .set(auth)
      .send({ days: 1 });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('HUAWEI_ACCESS_PENDING');
    expect(res.body.error.message).toMatch(/hasn't approved/);
  });

  it('waits 6 hours before trying again by itself, but a manual sync always tries', async () => {
    const { app, client } = await setup();
    const { HuaweiCloudForbiddenError } = await import('../../apps/api/src/hono/routes/huawei');
    const fetchSamples = client.fetchSamples as ReturnType<typeof vi.fn>;
    fetchSamples.mockRejectedValue(new HuaweiCloudForbiddenError());
    const sync = (body: object) =>
      request(app).post('/api/v1/integrations/huawei/sync').set(auth).send(body);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now');
    try {
      expect((await sync({ auto: true })).status).toBe(403);
      const skipped = await sync({ auto: true });
      expect(skipped.status).toBe(200);
      expect(skipped.body.data.skipped).toBe(true);
      expect(fetchSamples).toHaveBeenCalledTimes(1);

      expect((await sync({ days: 1 })).status).toBe(403);
      expect(fetchSamples).toHaveBeenCalledTimes(2);

      // Approved: the next automatic try goes through once the wait is over.
      fetchSamples.mockResolvedValue({ group: [] });
      clock.mockImplementation(() => now + 6 * 3600_000 + 60_000);
      (client.refreshAccessToken as ReturnType<typeof vi.fn>).mockResolvedValue({
        accessToken: 'new',
        refreshToken: 'new',
        expiresInSeconds: 3600,
        scopes: [],
      });
      const later = await sync({ auto: true });
      expect(later.status).toBe(200);
      expect(later.body.data.synced).toBe(true);
    } finally {
      clock.mockRestore();
    }
  });
});
