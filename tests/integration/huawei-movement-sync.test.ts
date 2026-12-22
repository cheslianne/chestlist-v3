import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { InMemoryPhaseFStore } from '../../apps/api/src/services/phaseFStore';
import type { HuaweiCloudClient } from '../../apps/api/src/hono/routes/huawei';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';

const today = getManilaDateString();
const yyyymmdd = (d: string) => Number(d.replaceAll('-', ''));
const f = (fieldName: string, integerValue: number) => ({ fieldName, integerValue });

async function setup(opts: { cycleOn?: boolean; failGoals?: boolean } = {}) {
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
  const periodStart = addCalendarDays(today, -10);
  const client: HuaweiCloudClient = {
    exchangeAuthCode: vi.fn(),
    refreshAccessToken: vi.fn(),
    fetchSamples: vi.fn(async () => ({ group: [] })),
    fetchActivityRecords: vi.fn(async () => ({ activityRecord: [] })),
    fetchDailyStats: vi.fn(async () => ({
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
                  ],
                },
              ],
            },
          ],
        },
      ],
    })),
    fetchSampleTypes: vi.fn(async () => ({ sampleSet: [] })),
    fetchGoal: vi.fn(async () => {
      if (opts.failGoals) throw new Error('403');
      return { sampleConfigs: [{ goals: [{ metricGoal: { value: 30 } }] }] };
    }),
    fetchHealthRecords: vi.fn(async () => ({
      healthRecords: [0, 1, 2, 3].map((i) => ({
        value: [f('recordDay', yyyymmdd(addCalendarDays(periodStart, i))), f('status', 1)],
      })),
    })),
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
  });
  if (opts.cycleOn) {
    await lifeStore.upsertCycleSettings('user-a', {
      trackingEnabled: true,
      avgCycleLength: 28,
      avgPeriodLength: 5,
      consentAcceptedAt: new Date().toISOString(),
    });
  }
  return { app, lifeStore, client, periodStart };
}

const auth = { Authorization: 'Bearer t' };

describe('Integration: Huawei movement, goals and periods (ADR-047)', () => {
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

  it('keeps syncing when goals are refused', async () => {
    const { app } = await setup({ failGoals: true });
    const res = await request(app)
      .post('/api/v1/integrations/huawei/sync')
      .set(auth)
      .send({ days: 1 });
    expect(res.status).toBe(200);
    expect(res.body.data.movementDaysSynced).toBe(1);
  });

  it('imports periods only with cycle tracking consent, and never over her own entries', async () => {
    const off = await setup();
    await request(off.app).post('/api/v1/integrations/huawei/sync').set(auth).send({ days: 1 });
    expect(off.client.fetchHealthRecords).not.toHaveBeenCalled();
    expect(await off.lifeStore.listCycleLogs('user-a')).toHaveLength(0);

    const on = await setup({ cycleOn: true });
    const res = await request(on.app)
      .post('/api/v1/integrations/huawei/sync')
      .set(auth)
      .send({ days: 1 });
    expect(res.body.data.periodsImported).toBe(1);
    const logs = await on.lifeStore.listCycleLogs('user-a');
    expect(logs[0]).toMatchObject({
      periodStartDate: on.periodStart,
      periodEndDate: addCalendarDays(on.periodStart, 3),
      source: 'huawei_api',
    });

    const mine = await setup({ cycleOn: true });
    await mine.lifeStore.upsertCycleLog('user-a', {
      periodStartDate: addCalendarDays(mine.periodStart, 1),
    });
    await request(mine.app).post('/api/v1/integrations/huawei/sync').set(auth).send({ days: 1 });
    const kept = await mine.lifeStore.listCycleLogs('user-a');
    expect(kept).toHaveLength(1);
    expect(kept[0].source).toBe('manual');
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
