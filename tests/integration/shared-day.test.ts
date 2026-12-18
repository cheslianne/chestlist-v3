import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { getManilaDateString } from '@chestlist/domain/dates';

function setup() {
  const key = crypto.randomBytes(32).toString('hex');
  const lifeStore = new InMemoryLifeStore(key);
  const { app } = createApp({
    config: loadServerConfig({ NODE_ENV: 'test', DIARY_ENCRYPTION_KEY: key }),
    lifeStore,
    enableRateLimits: false,
    verifyToken: async () => ({ id: 'user-a', email: 'a@x.y' }),
  });
  return { app, lifeStore };
}
const auth = { Authorization: 'Bearer a' };
const today = getManilaDateString();

describe('Integration: one answer, many places (ADR-034)', () => {
  it('check-in energy, priorities and good thing show up in Overview and Planner', async () => {
    const { app, lifeStore } = setup();
    await lifeStore.upsertDailyPlan('user-a', today, { eodWin: '' });

    await request(app)
      .put('/api/v1/checkins/day')
      .set(auth)
      .send({ part: 'morning', energy: 2, priorities: [{ text: 'Capstone docs' }] })
      .expect(200);

    expect((await lifeStore.getDailyEnergyLog('user-a', today))?.energyLevel).toBe('30');
    const tasks = await lifeStore.listTasks('user-a');
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      title: 'Capstone docs',
      isTopThree: true,
      scheduledDate: today,
    });

    const night = await request(app)
      .put('/api/v1/checkins/day')
      .set(auth)
      .send({
        part: 'night',
        positive: 'Supervisor was kind',
        priorities: [{ text: 'Capstone docs', done: true }],
      })
      .expect(200);
    expect(night.body.data.checkin.priorities).toEqual([{ text: 'Capstone docs', done: true }]);
    expect((await lifeStore.listTasks('user-a'))[0].status).toBe('done');
    expect((await lifeStore.getDailyPlan('user-a', today)).eodWin).toBe('Supervisor was kind');
  });

  it('Overview energy, Planner Top 3 and End-of-Day win show up in the check-in', async () => {
    const { app, lifeStore } = setup();
    await lifeStore.upsertDailyEnergyLog('user-a', today, { energyLevel: 'rest' });
    await lifeStore.upsertDailyPlan('user-a', today, { eodWin: 'Finished OJT report' });
    await lifeStore.createTask('user-a', {
      projectId: null,
      title: 'Submit DTR',
      category: 'General',
      priority: 'high',
      status: 'not_started',
      wasStartedBefore: false,
      isTopThree: true,
      scheduledDate: today,
      dueDate: null,
      estimatedMinutes: null,
      completedAt: null,
      deferredFromWeek: null,
    });

    const res = await request(app).get(`/api/v1/checkins/day?date=${today}`).set(auth).expect(200);
    expect(res.body.data.checkin).toMatchObject({
      energy: 1,
      priorities: [{ text: 'Submit DTR', done: false }],
      positive: 'Finished OJT report',
    });
  });

  it('does not overwrite an End-of-Day win written in Planner', async () => {
    const { app, lifeStore } = setup();
    await lifeStore.upsertDailyPlan('user-a', today, { eodWin: 'Written in Planner' });
    await request(app)
      .put('/api/v1/checkins/day')
      .set(auth)
      .send({ part: 'night', positive: 'Something else' })
      .expect(200);
    expect((await lifeStore.getDailyPlan('user-a', today)).eodWin).toBe('Written in Planner');
  });

  it('feeds night check-in moods into Energy & Cycle → Mood & Patterns', async () => {
    const { app } = setup();
    await request(app)
      .put('/api/v1/checkins/day')
      .set(auth)
      .send({ part: 'night', emotions: ['happy', 'productive'] })
      .expect(200);

    const res = await request(app)
      .get(`/api/v1/energy-cycle/dashboard?date=${today}`)
      .set(auth)
      .expect(200);
    expect(res.body.data.todayCheckinMoods).toEqual(['Happy', 'Productive']);
    expect(res.body.data.moodsByDate[today]).toEqual(['Happy', 'Productive']);
    expect(res.body.data.patternStats.moodCounts).toMatchObject({ Happy: 1, Productive: 1 });
  });
});
