import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { InMemoryGrowthStore } from '../../apps/api/src/services/growthStore';

const USERS: Record<string, { id: string; email: string }> = {
  'token-user-a': { id: 'user-a', email: 'ches@example.com' },
};
const AUTH = 'Bearer token-user-a';

function setup() {
  const encKey = crypto.randomBytes(32).toString('hex');
  const config = loadServerConfig({ NODE_ENV: 'test', DIARY_ENCRYPTION_KEY: encKey });
  const { app } = createApp({
    config,
    lifeStore: new InMemoryLifeStore(encKey),
    growthStore: new InMemoryGrowthStore(),
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });
  return app;
}

describe('Integration: habit pick days (ADR-041)', () => {
  it('saves a Sunday-only habit and counts only Sundays in the month', async () => {
    const app = setup();
    const created = await request(app)
      .post('/api/v1/habits')
      .set('Authorization', AUTH)
      .send({ title: 'Went to church', cadence: 'daily', daysOfWeek: [0] });
    expect(created.status).toBe(201);
    const habit = created.body.data.habit;
    expect(habit.daysOfWeek).toEqual([0]);
    expect(habit.weeklyGoalCount).toBe(1);

    await request(app)
      .put(`/api/v1/habits/${habit.id}/tick`)
      .set('Authorization', AUTH)
      .send({ logDate: '2026-12-13', completed: true })
      .expect(200);

    const month = await request(app)
      .get('/api/v1/habits/monthly?year=2026&month=12')
      .set('Authorization', AUTH);
    const row = month.body.data.analytics.perHabit.find(
      (h: { habitId: string }) => h.habitId === habit.id
    );
    expect(row.goalDays).toBe(4); // Dec 6, 13, 20, 27
    expect(row.doneDays).toBe(1);
  });

  it('switches between picked days and every day, and drops days for non-daily habits', async () => {
    const app = setup();
    const { body } = await request(app)
      .post('/api/v1/habits')
      .set('Authorization', AUTH)
      .send({ title: 'Meal prep', cadence: 'daily', daysOfWeek: [0, 0, 3] });
    expect(body.data.habit.daysOfWeek).toEqual([0, 3]);
    const id = body.data.habit.id;

    const everyDay = await request(app)
      .patch(`/api/v1/habits/${id}`)
      .set('Authorization', AUTH)
      .send({ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], weeklyGoalCount: 7 });
    expect(everyDay.body.data.habit.daysOfWeek).toBeNull();

    const weekly = await request(app)
      .patch(`/api/v1/habits/${id}`)
      .set('Authorization', AUTH)
      .send({ cadence: 'weekly', daysOfWeek: [0] });
    expect(weekly.body.data.habit.daysOfWeek).toBeNull();

    const monthlyWithDays = await request(app)
      .post('/api/v1/habits')
      .set('Authorization', AUTH)
      .send({ title: 'Budget review', cadence: 'monthly', daysOfWeek: [0] });
    expect(monthlyWithDays.body.data.habit.daysOfWeek).toBeNull();
  });

  it('rejects days outside Sunday to Saturday', async () => {
    const app = setup();
    const res = await request(app)
      .post('/api/v1/habits')
      .set('Authorization', AUTH)
      .send({ title: 'Bad', cadence: 'daily', daysOfWeek: [7] });
    expect(res.status).toBe(400);
  });
});
