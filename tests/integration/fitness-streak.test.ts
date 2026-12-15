import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { InMemoryPhaseFStore } from '../../apps/api/src/services/phaseFStore';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import { HUAWEI_SUMMARY_FORMAT } from '@chestlist/domain/huaweiExport';

const USERS: Record<string, { id: string; email: string }> = {
  'token-user-a': { id: 'user-a', email: 'ches@example.com' },
  'token-user-b': { id: 'user-b', email: 'friend@example.com' },
};

function setup() {
  const encKey = crypto.randomBytes(32).toString('hex');
  const config = loadServerConfig({ NODE_ENV: 'test', DIARY_ENCRYPTION_KEY: encKey });
  const lifeStore = new InMemoryLifeStore(encKey);
  const phaseFStore = new InMemoryPhaseFStore(crypto.randomBytes(32).toString('hex'));
  const { app } = createApp({
    config,
    lifeStore,
    phaseFStore,
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });
  return { app, lifeStore, phaseFStore };
}

const today = getManilaDateString();
const day = (offset: number) => addCalendarDays(today, offset);

const summary = {
  format: HUAWEI_SUMMARY_FORMAT,
  version: 1,
  range: { from: day(-3), to: day(0) },
  days: [
    { date: day(0), steps: 6100 },
    { date: day(-1), steps: 2200, sleepMinutes: 410, bedtime: '23:30', wakeTime: '06:30' },
    { date: day(-2), steps: 7000, restingHr: 64, stressScore: 35 },
    { date: day(-3), steps: 300 },
  ],
  activities: [
    {
      externalId: 'gps_maptracking_test_1',
      date: day(-1),
      kind: 'walk',
      startAt: `${day(-1)}T10:14:11.000Z`,
      durationMinutes: 101,
      distanceMeters: 8112,
      steps: 10386,
    },
  ],
};

describe('Integration: Huawei export import + fitness streak (ADR-027)', () => {
  it('imports a browser-built summary, stores workouts, and computes the 🔥 streak', async () => {
    const { app, lifeStore } = setup();

    const imported = await request(app)
      .post('/api/v1/energy-cycle/import-huawei-json')
      .set('Authorization', 'Bearer token-user-a')
      .send({ exportData: summary });
    expect(imported.status).toBe(200);
    expect(imported.body.data).toMatchObject({
      importedCount: 4,
      activitiesImported: 1,
      latestDate: day(0),
      earliestDate: day(-3),
    });

    const yesterday = await lifeStore.getDailyEnergyLog('user-a', day(-1));
    expect(yesterday).toMatchObject({ steps: 2200, sleepMinutes: 410, bedtime: '23:30' });

    // Re-importing the same export must not duplicate workouts
    await request(app)
      .post('/api/v1/energy-cycle/import-huawei-json')
      .set('Authorization', 'Bearer token-user-a')
      .send({ exportData: summary });
    expect(await lifeStore.listFitnessActivities('user-a', day(-30), day(0))).toHaveLength(1);

    const fitness = await request(app)
      .get('/api/v1/energy-cycle/fitness')
      .set('Authorization', 'Bearer token-user-a');
    expect(fitness.status).toBe(200);
    // Default goal 5,000: today (6,100) + yesterday (walk logged) + 2 days ago (7,000) = 3
    expect(fitness.body.data.settings.dailyStepGoal).toBe(5000);
    expect(fitness.body.data.streak).toMatchObject({
      currentStreak: 3,
      bestStreak: 3,
      todayDone: true,
      todaySteps: 6100,
    });
    expect(fitness.body.data.recentActivities[0]).toMatchObject({
      kind: 'walk',
      distanceMeters: 8112,
    });

    // The dashboard payload carries the same fitness section for Overview
    const dashboard = await request(app)
      .get('/api/v1/energy-cycle/dashboard')
      .set('Authorization', 'Bearer token-user-a');
    expect(dashboard.body.data.fitness.streak.currentStreak).toBe(3);

    // Other users never see this data
    const other = await request(app)
      .get('/api/v1/energy-cycle/fitness')
      .set('Authorization', 'Bearer token-user-b');
    expect(other.body.data.streak.currentStreak).toBe(0);
    expect(other.body.data.recentActivities).toEqual([]);
  });

  it('updates the daily step goal and recomputes the streak', async () => {
    const { app } = setup();
    await request(app)
      .post('/api/v1/energy-cycle/import-huawei-json')
      .set('Authorization', 'Bearer token-user-a')
      .send({ exportData: summary });

    const raised = await request(app)
      .put('/api/v1/energy-cycle/fitness/settings')
      .set('Authorization', 'Bearer token-user-a')
      .send({ dailyStepGoal: 6500 });
    expect(raised.status).toBe(200);
    expect(raised.body.data.settings.dailyStepGoal).toBe(6500);
    // Today (6,100) misses 6,500 but stays "at risk"; yesterday's walk + 7,000 still count
    expect(raised.body.data.streak).toMatchObject({
      currentStreak: 2,
      todayDone: false,
      streakAtRisk: true,
    });

    const invalid = await request(app)
      .put('/api/v1/energy-cycle/fitness/settings')
      .set('Authorization', 'Bearer token-user-a')
      .send({ dailyStepGoal: 50 });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('INVALID_STEP_GOAL');
  });

  it('rejects files with nothing to import', async () => {
    const { app } = setup();
    const res = await request(app)
      .post('/api/v1/energy-cycle/import-huawei-json')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        exportData: { format: HUAWEI_SUMMARY_FORMAT, version: 1, days: [], activities: [] },
      });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('NO_HUAWEI_RECORDS_FOUND');
  });

  it('requires authentication for fitness endpoints', async () => {
    const { app } = setup();
    expect((await request(app).get('/api/v1/energy-cycle/fitness')).status).toBe(401);
    expect(
      (
        await request(app)
          .put('/api/v1/energy-cycle/fitness/settings')
          .send({ dailyStepGoal: 6000 })
      ).status
    ).toBe(401);
  });

  it('awards Chesty Stars once per milestone per streak run', async () => {
    const { app, lifeStore, phaseFStore } = setup();
    for (let i = 0; i < 8; i += 1) {
      await lifeStore.upsertDailyEnergyLog('user-a', day(-i), { steps: 7000 });
    }

    const first = await request(app)
      .get('/api/v1/energy-cycle/fitness')
      .set('Authorization', 'Bearer token-user-a');
    expect(first.body.data.streak.currentStreak).toBe(8);
    expect(first.body.data.newRewards).toEqual([{ days: 7, stars: 20 }]);
    expect(first.body.data.nextMilestone).toEqual({ days: 30, stars: 60 });

    // Loading again (e.g. the dashboard) never pays twice
    const again = await request(app)
      .get('/api/v1/energy-cycle/dashboard')
      .set('Authorization', 'Bearer token-user-a');
    expect(again.body.data.fitness.newRewards).toEqual([]);

    const events = await phaseFStore.listRewardEvents('user-a');
    expect(events.filter((e) => e.kind === 'walk_streak').map((e) => e.deltaStars)).toEqual([20]);
  });
});
