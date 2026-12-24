import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { InMemoryPhaseFStore } from '../../apps/api/src/services/phaseFStore';
import type { HuaweiCloudClient } from '../../apps/api/src/hono/routes/huawei';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';

const MANILA = 8 * 60 * 60 * 1000;
const dayStartMs = (date: string) => Date.parse(`${date}T00:00:00Z`) - MANILA;

async function setup(
  activityRecords: unknown = { activityRecord: [] },
  connectedAt = new Date(Date.now() - 40 * 24 * 3600_000).toISOString()
) {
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
  const fetchSamples = vi.fn(
    async (_input: {
      accessToken: string;
      clientId: string;
      startMs: number;
      endMs: number;
    }): Promise<unknown> => ({ group: [] })
  );
  const fetchActivityRecords = vi.fn(async (_input: { startMs: number }) => activityRecords);
  const fetchDailyStats = vi.fn(async (_input: { startDay: string }): Promise<unknown> => ({}));
  const client: HuaweiCloudClient = {
    exchangeAuthCode: vi.fn(),
    refreshAccessToken: vi.fn(),
    fetchSamples,
    fetchActivityRecords,
    fetchDailyStats,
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
    connectedAt,
  });
  return { app, lifeStore, phaseFStore, fetchSamples, fetchActivityRecords, fetchDailyStats };
}

const sync = (app: Parameters<typeof request>[0], body: object = {}) =>
  request(app).post('/api/v1/integrations/huawei/sync').set('Authorization', 'Bearer t').send(body);

describe('Integration: Huawei cloud catch-up sync & workouts', () => {
  const today = getManilaDateString();

  it('first sync catches up from the newest imported day, so no gap is left after an export import', async () => {
    const { app, lifeStore, fetchSamples } = await setup();
    const lastImported = addCalendarDays(today, -10);
    await lifeStore.upsertDailyEnergyLog('user-a', lastImported, {
      steps: 6000,
      source: 'huawei_api',
    });

    const res = await sync(app, { auto: true });
    expect(res.status).toBe(200);
    expect(res.body.data.fromDate).toBe(lastImported);
    // One window per day from the last imported day through today
    expect(fetchSamples).toHaveBeenCalledTimes(11);
    expect(fetchSamples.mock.calls[0][0]).toMatchObject({
      startMs: dayStartMs(lastImported),
    });
  });

  it('later syncs catch up from the last sync date, never more than 30 days', async () => {
    const { app, phaseFStore, fetchSamples } = await setup();
    await phaseFStore.touchHuaweiLastSynced('user-a');
    const record = phaseFStore.rawHuaweiCiphertexts.get('user-a');
    // Pretend the app was last opened 90 days ago
    if (record) record.lastSyncedAt = new Date(Date.now() - 90 * 24 * 3600_000).toISOString();

    const res = await sync(app);
    expect(res.body.data.fromDate).toBe(addCalendarDays(today, -29));
    expect(fetchSamples).toHaveBeenCalledTimes(30);
  });

  it('never asks Huawei for a time before she connected, and keeps a fuller step count that day', async () => {
    const yesterday = addCalendarDays(today, -1);
    const connectedMs = dayStartMs(yesterday) + 15 * 3600_000; // 3:00 PM Manila
    const { app, lifeStore, fetchSamples, fetchActivityRecords, fetchDailyStats } = await setup(
      undefined,
      new Date(connectedMs).toISOString()
    );
    // Imported earlier from the Huawei export
    await lifeStore.upsertDailyEnergyLog('user-a', addCalendarDays(today, -10), { steps: 6000 });
    await lifeStore.upsertDailyEnergyLog('user-a', yesterday, { steps: 9000 });
    fetchSamples.mockImplementation(async ({ startMs }: { startMs: number }) => ({
      group: [
        {
          sampleSet: [
            {
              samplePoints: [
                {
                  dataTypeName: 'com.huawei.continuous.steps.delta',
                  startTime: startMs * 1e6,
                  endTime: (startMs + 60_000) * 1e6,
                  value: [{ fieldName: 'steps_delta', integerValue: 1200 }],
                },
              ],
            },
          ],
        },
      ],
    }));

    const res = await sync(app);
    expect(res.status).toBe(200);
    expect(res.body.data.fromDate).toBe(yesterday);
    expect(fetchSamples.mock.calls.map(([c]) => c.startMs)).toEqual([
      connectedMs,
      dayStartMs(today),
    ]);
    expect(fetchActivityRecords.mock.calls[0][0].startMs).toBe(connectedMs);
    expect(fetchDailyStats.mock.calls[0][0].startDay).toBe(today);

    const logs = await lifeStore.listDailyEnergyLogs('user-a', yesterday, today);
    expect(Object.fromEntries(logs.map((l) => [l.logDate, l.steps]))).toEqual({
      [yesterday]: 9000,
      [today]: 1200,
    });
  });

  it('with no history, syncs the last 3 days; an explicit `days` is honored as-is', async () => {
    const { app, fetchSamples } = await setup();
    const res = await sync(app);
    expect(res.body.data.fromDate).toBe(addCalendarDays(today, -2));
    expect(fetchSamples).toHaveBeenCalledTimes(3);

    const one = await sync(app, { days: 1 });
    expect(one.body.data.fromDate).toBe(today);
  });

  it('saves recorded workouts and skips ones already imported from the Huawei export', async () => {
    const yesterday = addCalendarDays(today, -1);
    const walkStart = dayStartMs(yesterday) + 18 * 3600_000; // 6:00 PM Manila
    const runStart = dayStartMs(yesterday) + 7 * 3600_000; // 7:00 AM Manila
    // Mirrors Huawei's documented activityRecords response (ms times, dataSummary values)
    const payload = {
      activityRecord: [
        {
          id: 'rec-walk',
          name: 'Outdoor walk',
          startTime: walkStart,
          endTime: walkStart + 101 * 60000,
          activityType: 1,
          activitySummary: {
            dataSummary: [
              {
                dataTypeName: 'com.huawei.continuous.steps.total',
                value: [{ fieldName: 'steps', integerValue: 10386 }],
              },
              {
                dataTypeName: 'com.huawei.continuous.distance.total',
                value: [{ fieldName: 'distance', floatValue: 8112 }],
              },
            ],
          },
        },
        {
          id: 'rec-run',
          name: '',
          startTime: runStart,
          endTime: runStart + 30 * 60000,
          activityType: 2,
          activitySummary: {
            dataSummary: [
              {
                dataTypeName: 'com.huawei.continuous.steps.total',
                value: [{ fieldName: 'steps', integerValue: 4800 }],
              },
              {
                dataTypeName: 'com.huawei.continuous.distance.total',
                value: [{ fieldName: 'distance', floatValue: 5000 }],
              },
            ],
          },
        },
      ],
    };
    const { app, lifeStore } = await setup(payload);
    // The same walk was already imported from the export (start differs by 30 seconds)
    await lifeStore.upsertFitnessActivities('user-a', [
      {
        externalId: 'gps_maptracking_export_walk',
        activityDate: yesterday,
        kind: 'walk',
        startAt: new Date(walkStart + 30_000).toISOString(),
        durationMinutes: 101,
        distanceMeters: 8112,
        steps: 10386,
        source: 'huawei_export',
      },
    ]);

    const res = await sync(app, { days: 3 });
    expect(res.body.data.activitiesSynced).toBe(1);

    const saved = await lifeStore.listFitnessActivities('user-a', yesterday, today);
    expect(saved.map((a) => [a.externalId, a.kind, a.source])).toEqual([
      ['gps_maptracking_export_walk', 'walk', 'huawei_export'],
      ['hk:rec-run', 'run', 'huawei_api'], // 10 km/h with steps → run
    ]);
  });

  it('still syncs steps when the workouts permission is missing', async () => {
    const { app, fetchActivityRecords } = await setup();
    fetchActivityRecords.mockRejectedValueOnce(new Error('403 insufficient scope'));
    const res = await sync(app, { days: 1 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ synced: true, activitiesSynced: 0 });
  });
});
