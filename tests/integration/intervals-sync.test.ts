import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { createIntervalsClient, IntervalsKeyError } from '../../apps/api/src/hono/routes/intervals';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';

const today = getManilaDateString();
const day = (n: number) => addCalendarDays(today, -n);

function setup(env: Record<string, string> = {}) {
  const diaryKey = crypto.randomBytes(32).toString('hex');
  const lifeStore = new InMemoryLifeStore(diaryKey);
  const client = {
    fetchWellness: vi.fn(async (_oldest: string, _newest: string): Promise<unknown> => [
      { id: day(2), sleepSecs: 27000, sleepScore: 80, restingHR: 55, steps: 9000 },
      { id: day(1), sleepSecs: 24000, sleepScore: 75, restingHR: 56, steps: 7000 },
    ]),
    fetchActivities: vi.fn(async (_oldest: string, _newest: string): Promise<unknown> => [
      {
        id: 'a1',
        type: 'Walk',
        start_date: `${day(1)}T02:00:00Z`,
        moving_time: 1800,
        distance: 2000,
      },
      {
        id: 'a2',
        type: 'Run',
        start_date: `${day(1)}T09:00:00Z`,
        moving_time: 900,
        distance: 2500,
      },
    ]),
  };
  const { app } = createApp({
    config: loadServerConfig({
      NODE_ENV: 'test',
      DIARY_ENCRYPTION_KEY: diaryKey,
      HEALTH_TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
      INTERVALS_API_KEY: 'icu-key',
      INTERVALS_USER_EMAIL: 'Ches@Example.com',
      ...env,
    }),
    lifeStore,
    intervalsClient: client,
    enableRateLimits: false,
    verifyToken: async (t) => ({
      id: `user-${t}`,
      email: t === 'a' ? 'ches@example.com' : 'b@x.com',
    }),
  });
  const sync = (body: object = {}, who = 'a') =>
    request(app)
      .post('/api/v1/integrations/intervals/sync')
      .set('Authorization', `Bearer ${who}`)
      .send(body);
  const status = (who = 'a') =>
    request(app).get('/api/v1/integrations/intervals/status').set('Authorization', `Bearer ${who}`);
  return { app, lifeStore, client, sync, status };
}

describe('Integration: watch data through Intervals.icu (ADR-069)', () => {
  it('fills missing days, keeps sleep she typed, and adds workouts once', async () => {
    const { lifeStore, sync, status } = setup();
    await lifeStore.upsertDailyEnergyLog('user-a', day(2), { sleepMinutes: 400, source: 'manual' });
    await lifeStore.upsertFitnessActivities('user-a', [
      {
        externalId: 'gps_export',
        activityDate: day(1),
        kind: 'walk',
        startAt: `${day(1)}T02:01:00.000Z`,
        durationMinutes: 31,
        distanceMeters: 2010,
        steps: 2700,
        source: 'huawei_export',
      },
    ]);

    const res = await sync();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ skipped: false, daysUpdated: 2, workoutsAdded: 1 });
    const logs = await lifeStore.listDailyEnergyLogs('user-a', day(2), today);
    const byDate = new Map(logs.map((l) => [l.logDate, l]));
    expect(byDate.get(day(2))).toMatchObject({ sleepMinutes: 400, steps: 9000, source: 'manual' });
    expect(byDate.get(day(1))).toMatchObject({ sleepMinutes: 400, sleepScore: 75, steps: 7000 });

    expect((await sync()).body.data).toEqual({ skipped: false, daysUpdated: 0, workoutsAdded: 0 });
    expect((await status()).body.data.lastSyncedAt).toBeTruthy();
  });

  it('serves only the account the key belongs to', async () => {
    const { client, sync, status } = setup();
    expect((await status('b')).body.data.connected).toBe(false);
    expect((await sync({}, 'b')).status).toBe(400);
    expect(client.fetchWellness).not.toHaveBeenCalled();

    const noEmail = setup({ INTERVALS_USER_EMAIL: '' });
    expect((await noEmail.status()).body.data.connected).toBe(false);
    expect((await noEmail.sync()).status).toBe(400);
  });

  it('re-reads 30 days, or back to the last day with steps after a longer break', async () => {
    const recent = setup();
    await recent.lifeStore.upsertDailyEnergyLog('user-a', day(3), { steps: 10 });
    await recent.sync();
    expect(recent.client.fetchWellness).toHaveBeenCalledWith(day(29), today);

    const longBreak = setup();
    await longBreak.lifeStore.upsertDailyEnergyLog('user-a', day(80), { steps: 10 });
    await longBreak.sync();
    expect(longBreak.client.fetchWellness).toHaveBeenCalledWith(day(80), today);
  });

  it('waits 15 minutes between automatic syncs, but a manual one always runs', async () => {
    const { client, sync } = setup();
    expect((await sync({ auto: true })).body.data.skipped).toBe(false);
    expect((await sync({ auto: true })).body.data.skipped).toBe(true);
    expect((await sync()).body.data.skipped).toBe(false);
    expect(client.fetchWellness).toHaveBeenCalledTimes(2);
  });

  it('keeps sleep and steps when workouts fail, and explains a refused key', async () => {
    const { client, sync } = setup();
    client.fetchActivities.mockRejectedValueOnce(new Error('500'));
    expect((await sync()).body.data).toMatchObject({ daysUpdated: 2, workoutsAdded: 0 });

    client.fetchWellness.mockRejectedValueOnce(new IntervalsKeyError());
    const refused = await sync();
    expect(refused.status).toBe(502);
    expect(refused.body.error.code).toBe('INTERVALS_KEY_REFUSED');
  });

  it('sends the key only as basic auth to intervals.icu', async () => {
    const fetchFn = vi.fn(async () => new Response('[]', { status: 200 }));
    await createIntervalsClient('k', fetchFn as unknown as typeof fetch).fetchWellness(
      '2026-12-01',
      '2026-12-02'
    );
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://intervals.icu/api/v1/athlete/0/wellness?oldest=2026-12-01&newest=2026-12-02'
    );
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('API_KEY:k').toString('base64')}`
    );
  });
});
