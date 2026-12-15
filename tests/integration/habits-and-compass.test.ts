import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { InMemoryGrowthStore } from '../../apps/api/src/services/growthStore';

const USERS: Record<string, { id: string; email: string }> = {
  'token-user-a': { id: 'user-a', email: 'ches@example.com' },
  'token-user-b': { id: 'user-b', email: 'friend@example.com' },
};

function setupGrowthServer() {
  const encKey = crypto.randomBytes(32).toString('hex');
  const config = loadServerConfig({
    NODE_ENV: 'test',
    DIARY_ENCRYPTION_KEY: encKey,
  });
  const lifeStore = new InMemoryLifeStore(encKey);
  const growthStore = new InMemoryGrowthStore();

  const { app } = createApp({
    config,
    lifeStore,
    growthStore,
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });

  return { app };
}

describe('Integration: Phase C Habits, Growing Tree, Life Compass & Goals', () => {
  it('ticks habits to grow the 5-stage tree, computes monthly/yearly stats, and enforces user isolation', async () => {
    const { app } = setupGrowthServer();

    // Create 2 daily habits for User A
    const h1 = await request(app)
      .post('/api/v1/habits')
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'Drink water', cadence: 'daily', weeklyGoalCount: 7, lifeArea: 'health' });
    const h2 = await request(app)
      .post('/api/v1/habits')
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'Study 30m', cadence: 'daily', weeklyGoalCount: 5, lifeArea: 'career' });
    expect(h1.status).toBe(201);
    expect(h2.status).toBe(201);

    const id1 = h1.body.data.habit.id as string;
    const id2 = h2.body.data.habit.id as string;

    // Tick 1 of 2 -> 50% (Stage 3: Sapling)
    const tick1 = await request(app)
      .put(`/api/v1/habits/${id1}/tick`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ logDate: '2026-12-09', completed: true, durationMinutes: 10 });
    expect(tick1.status).toBe(200);
    expect(tick1.body.data.dayPct).toBe(50);
    expect(tick1.body.data.dayTree.stage).toBe(3);

    // Tick 2 of 2 -> 100% (Stage 5: Full Bloom!)
    const tick2 = await request(app)
      .put(`/api/v1/habits/${id2}/tick`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ logDate: '2026-12-09', completed: true, durationMinutes: 35 });
    expect(tick2.status).toBe(200);
    expect(tick2.body.data.dayPct).toBe(100);
    expect(tick2.body.data.dayTree.stage).toBe(5);
    expect(tick2.body.data.dayTree.name).toBe('Full Bloom');

    // Save Monthly Learning notes
    const notesRes = await request(app)
      .put('/api/v1/habits/monthly/2026/12/notes')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        learnings: ['Small daily blocks win'],
        habitReflection: 'Felt calm and steady',
      });
    expect(notesRes.status).toBe(200);
    expect(notesRes.body.data.monthlyLearning.learnings).toEqual(['Small daily blocks win']);

    // Monthly & Yearly dashboards aggregate cleanly
    const monthly = await request(app)
      .get('/api/v1/habits/monthly?year=2026&month=12')
      .set('Authorization', 'Bearer token-user-a');
    expect(monthly.status).toBe(200);
    expect(monthly.body.data.analytics.momentumRings.totalDone).toBe(2);

    const yearly = await request(app)
      .get('/api/v1/habits/yearly/2026')
      .set('Authorization', 'Bearer token-user-a');
    expect(yearly.status).toBe(200);
    expect(yearly.body.data.dashboard.yearInNumbers.habitsTicked).toBe(2);
    expect(yearly.body.data.dashboard.yearInNumbers.perfectDaysCount).toBe(1);

    // Cross-user isolation: User B cannot see or tick User A's habits
    const userBTick = await request(app)
      .put(`/api/v1/habits/${id1}/tick`)
      .set('Authorization', 'Bearer token-user-b')
      .send({ logDate: '2026-12-09', completed: true });
    expect(userBTick.status).toBe(404);
  });

  it('manages Life Compass, Goals & Sub-Goals (auto-updating status), Word of the Year, and isolates users', async () => {
    const { app } = setupGrowthServer();

    // Save Word of the Year
    const vision = await request(app)
      .put('/api/v1/vision/2026')
      .set('Authorization', 'Bearer token-user-a')
      .send({ wordOfYear: 'Steadiness', yearlyFocus: 'Calm consistent systems' });
    expect(vision.status).toBe(200);
    expect(vision.body.data.visionYear.wordOfYear).toBe('Steadiness');

    // Create Compass Item
    const comp = await request(app)
      .post('/api/v1/compass/items')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        lifeArea: 'finances',
        dimension: 'ideal_vision',
        title: 'Stress-free emergency fund',
      });
    expect(comp.status).toBe(201);

    // Create Goal + 2 Sub-Goals
    const goal = await request(app)
      .post('/api/v1/compass/goals')
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'Save ₱10,000', lifeArea: 'finances', year: 2026 });
    expect(goal.status).toBe(201);
    const goalId = goal.body.data.goal.id as string;

    const sg1 = await request(app)
      .post(`/api/v1/compass/goals/${goalId}/subgoals`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'First ₱5,000' });
    const sg2 = await request(app)
      .post(`/api/v1/compass/goals/${goalId}/subgoals`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'Final ₱5,000' });
    expect(sg1.status).toBe(201);
    expect(sg2.status).toBe(201);

    // Completing both sub-goals promotes goal to achieved!
    await request(app)
      .patch(`/api/v1/compass/subgoals/${sg1.body.data.subgoal.id}`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ completed: true });
    await request(app)
      .patch(`/api/v1/compass/subgoals/${sg2.body.data.subgoal.id}`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ completed: true });

    const goalsView = await request(app)
      .get('/api/v1/compass/goals?year=2026')
      .set('Authorization', 'Bearer token-user-a');
    expect(goalsView.status).toBe(200);
    expect(goalsView.body.data.goals[0].status).toBe('achieved');
    expect(goalsView.body.data.yearDonut.achievedPct).toBe(100);
    expect(goalsView.body.data.visionYear.wordOfYear).toBe('Steadiness');

    // User B cannot see or mutate User A's goals
    const userBGoals = await request(app)
      .get('/api/v1/compass/goals?year=2026')
      .set('Authorization', 'Bearer token-user-b');
    expect(userBGoals.status).toBe(200);
    expect(userBGoals.body.data.goals).toHaveLength(0);

    const userBDelete = await request(app)
      .delete(`/api/v1/compass/goals/${goalId}`)
      .set('Authorization', 'Bearer token-user-b');
    expect(userBDelete.status).toBe(404);
  });

  it('persists weekly and yearly habits, keeps Q1 ticks visible in December monthly payload, and supports cadence edits', async () => {
    const { app } = setupGrowthServer();

    const weeklyRes = await request(app)
      .post('/api/v1/habits')
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'Sunday room reset', cadence: 'weekly', lifeArea: 'home' });
    expect(weeklyRes.status).toBe(201);
    const weeklyId = weeklyRes.body.data.habit.id as string;

    const yearlyRes = await request(app)
      .post('/api/v1/habits')
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'Read 12 books', cadence: 'yearly', lifeArea: 'growth' });
    expect(yearlyRes.status).toBe(201);
    const yearlyId = yearlyRes.body.data.habit.id as string;

    // Tick Week 2 in December and Q1 (Jan 1) for the yearly habit
    await request(app)
      .put(`/api/v1/habits/${weeklyId}/tick`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ logDate: '2026-12-08', completed: true });
    await request(app)
      .put(`/api/v1/habits/${yearlyId}/tick`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ logDate: '2026-01-01', completed: true });

    const decPayload = await request(app)
      .get('/api/v1/habits/monthly?year=2026&month=12')
      .set('Authorization', 'Bearer token-user-a');
    expect(decPayload.status).toBe(200);

    const habitIds = (decPayload.body.data.habits as Array<{ id: string }>).map((h) => h.id);
    expect(habitIds).toContain(weeklyId);
    expect(habitIds).toContain(yearlyId);

    const logPairs = (
      decPayload.body.data.logs as Array<{ habitId: string; logDate: string; completed: boolean }>
    )
      .filter((l) => l.completed)
      .map((l) => `${l.habitId}:${l.logDate}`);
    expect(logPairs).toContain(`${weeklyId}:2026-12-08`);
    expect(logPairs).toContain(`${yearlyId}:2026-01-01`);

    // Allow switching a habit's cadence via PATCH
    const patchRes = await request(app)
      .patch(`/api/v1/habits/${weeklyId}`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'Monthly deep clean', cadence: 'monthly' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.habit.cadence).toBe('monthly');
    expect(patchRes.body.data.habit.title).toBe('Monthly deep clean');
  });
});
