import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { getManilaDateString, addCalendarDays } from '@chestlist/domain/dates';

function setup() {
  const key = crypto.randomBytes(32).toString('hex');
  const lifeStore = new InMemoryLifeStore(key);
  const { app } = createApp({
    config: loadServerConfig({ NODE_ENV: 'test', DIARY_ENCRYPTION_KEY: key }),
    lifeStore,
    enableRateLimits: false,
    verifyToken: async (t) =>
      t === 'b' ? { id: 'user-b', email: 'b@x.y' } : { id: 'user-a', email: 'a@x.y' },
  });
  return { app, lifeStore };
}
const as = (t = 'a') => ({ Authorization: `Bearer ${t}` });
const today = getManilaDateString();

describe('Integration: daily check-ins (ADR-030)', () => {
  it('saves morning then night, shows Huawei values, and pays Chesty once', async () => {
    const { app, lifeStore } = setup();
    await lifeStore.upsertDailyEnergyLog('user-a', today, { sleepMinutes: 412, steps: 6100 });

    const empty = await request(app).get(`/api/v1/checkins/day?date=${today}`).set(as());
    expect(empty.status).toBe(200);
    expect(empty.body.data.checkin.morningDoneAt).toBeNull();
    expect(empty.body.data.auto).toMatchObject({ sleepMinutes: 412, steps: 6100 });

    const morning = await request(app)
      .put('/api/v1/checkins/day')
      .set(as())
      .send({
        part: 'morning',
        sleepQuality: 4,
        energy: 3,
        priorities: [{ text: 'Capstone docs' }, { text: '' }],
      });
    expect(morning.status).toBe(200);
    expect(morning.body.data.checkin.priorities).toEqual([{ text: 'Capstone docs', done: false }]);
    expect(morning.body.data.checkin.morningDoneAt).toBeTruthy();
    expect(morning.body.data.starsAwarded).toBe(0);

    const night = await request(app)
      .put('/api/v1/checkins/day')
      .set(as())
      .send({
        part: 'night',
        emotions: ['happy', 'nervous', 'stressed'],
        criedCount: 1,
        positive: 'Finished chapter 3!',
        song: { title: 'Some Song', artist: 'Some Artist' },
        priorities: [{ text: 'Capstone docs', done: true }],
        habits: { studied: true, read: false },
        screenTimeMinutes: 245,
        moments: { fastFood: true },
      });
    expect(night.status).toBe(200);
    expect(night.body.data.checkin).toMatchObject({
      sleepQuality: 4,
      emotions: ['happy', 'nervous', 'stressed'],
      criedCount: 1,
      positive: 'Finished chapter 3!',
      habits: { studied: true, prayed: null, read: false },
    });
    expect(night.body.data.starsAwarded).toBe(5);
    expect(night.body.data.streak.current).toBe(1);

    // Editing tonight again doesn't pay twice
    const again = await request(app)
      .put('/api/v1/checkins/day')
      .set(as())
      .send({ part: 'night', waterGlasses: 6 });
    expect(again.body.data.starsAwarded).toBe(0);
    expect(again.body.data.checkin.emotions).toEqual(['happy', 'nervous', 'stressed']);
  });

  it('rejects bad answers and future days', async () => {
    const { app } = setup();
    const tooMany = await request(app)
      .put('/api/v1/checkins/day')
      .set(as())
      .send({ part: 'night', emotions: ['happy', 'nervous', 'tired', 'bored'] });
    expect(tooMany.status).toBe(400);
    const unknown = await request(app)
      .put('/api/v1/checkins/day')
      .set(as())
      .send({ part: 'night', emotions: ['joyful'] });
    expect(unknown.status).toBe(400);
    const future = await request(app)
      .put('/api/v1/checkins/day')
      .set(as())
      .send({ part: 'morning', date: addCalendarDays(today, 1), energy: 3 });
    expect(future.status).toBe(400);
  });

  it('builds the year grid without free text, and keeps users apart', async () => {
    const { app, lifeStore } = setup();
    const yesterday = addCalendarDays(today, -1);
    await request(app)
      .put('/api/v1/checkins/day')
      .set(as())
      .send({ part: 'edit', date: yesterday, emotions: ['sad'], positive: 'secret line' });
    await lifeStore.upsertDailyEnergyLog('user-a', today, { steps: 9000 });

    const year =
      today.slice(0, 4) === yesterday.slice(0, 4)
        ? Number(today.slice(0, 4))
        : Number(yesterday.slice(0, 4));
    const res = await request(app).get(`/api/v1/checkins/year?year=${year}`).set(as());
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('secret line');
    expect(
      res.body.data.days.find((d: { logDate: string }) => d.logDate === yesterday).emotions
    ).toEqual(['sad']);

    expect(res.body.data.habits).toEqual([]);

    const other = await request(app).get(`/api/v1/checkins/year?year=${year}`).set(as('b'));
    expect(other.body.data.days).toEqual([]);
  });

  it('requires sign-in', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/v1/checkins/day');
    expect(res.status).toBe(401);
  });

  it('shows Planner daily habits as their own year grids', async () => {
    const { app } = setup();
    const created = await request(app)
      .post('/api/v1/habits')
      .set(as())
      .send({ title: 'Read a book', cadence: 'daily', color: '#3FB8AF' });
    expect(created.status).toBeLessThan(300);
    const habitId = created.body.data.habit?.id ?? created.body.data.id;
    await request(app)
      .put(`/api/v1/habits/${habitId}/tick`)
      .set(as())
      .send({ logDate: today, completed: true });
    const res = await request(app)
      .get(`/api/v1/checkins/year?year=${today.slice(0, 4)}`)
      .set(as());
    expect(res.body.data.habits).toEqual([{ id: habitId, title: 'Read a book', color: '#3FB8AF' }]);
    expect(
      res.body.data.days.find((d: { logDate: string }) => d.logDate === today).habitsDone
    ).toEqual([habitId]);
  });

  it('shares one water count with the Planner hydration tracker', async () => {
    const { app, lifeStore } = setup();
    await lifeStore.upsertDailyPlan('user-a', today, { hydrationCups: 3 });
    const before = await request(app).get(`/api/v1/checkins/day?date=${today}`).set(as());
    expect(before.body.data.auto.hydrationCups).toBe(3);

    await request(app)
      .put('/api/v1/checkins/day')
      .set(as())
      .send({ part: 'night', waterGlasses: 6 });
    expect((await lifeStore.getDailyPlan('user-a', today)).hydrationCups).toBe(6);

    const yesterday = addCalendarDays(today, -1);
    await lifeStore.upsertDailyPlan('user-a', yesterday, { hydrationCups: 5 });
    const year = await request(app)
      .get(`/api/v1/checkins/year?year=${yesterday.slice(0, 4)}`)
      .set(as());
    expect(
      year.body.data.days.find((d: { logDate: string }) => d.logDate === yesterday).waterGlasses
    ).toBe(5);
  });
});
