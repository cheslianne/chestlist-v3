import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';

const USERS: Record<string, { id: string; email: string }> = {
  'token-user-a': { id: 'user-a', email: 'ches@example.com' },
  'token-user-b': { id: 'user-b', email: 'friend@example.com' },
};

function setup() {
  const encKey = crypto.randomBytes(32).toString('hex');
  const config = loadServerConfig({ NODE_ENV: 'test', DIARY_ENCRYPTION_KEY: encKey });
  const lifeStore = new InMemoryLifeStore(encKey);
  const { app } = createApp({
    config,
    lifeStore,
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });
  return { app, lifeStore };
}

describe('Integration: first-use water goal (ADR-040)', () => {
  it('starts new days with the water goal chosen in setup, per user', async () => {
    const { app, lifeStore } = setup();
    lifeStore.waterGoals.set('user-a', 10);

    const a = await request(app)
      .get('/api/v1/planner/daily/2027-01-01')
      .set('Authorization', 'Bearer token-user-a');
    expect(a.status).toBe(200);
    expect(a.body.data.dailyPlan.hydrationTarget).toBe(10);

    const b = await request(app)
      .get('/api/v1/planner/daily/2027-01-01')
      .set('Authorization', 'Bearer token-user-b');
    expect(b.body.data.dailyPlan.hydrationTarget).toBe(8);
  });

  it('keeps a saved day as it is, and the first save of a new day uses the goal', async () => {
    const { app, lifeStore } = setup();
    lifeStore.waterGoals.set('user-a', 6);

    const saved = await request(app)
      .put('/api/v1/planner/daily/2027-01-02')
      .set('Authorization', 'Bearer token-user-a')
      .send({ hydrationCups: 2 });
    expect(saved.status).toBe(200);

    lifeStore.waterGoals.set('user-a', 12);
    const again = await request(app)
      .get('/api/v1/planner/daily/2027-01-02')
      .set('Authorization', 'Bearer token-user-a');
    expect(again.body.data.dailyPlan.hydrationTarget).toBe(6);
    expect(again.body.data.dailyPlan.hydrationCups).toBe(2);
  });

  it('ignores a goal outside 1 to 20 glasses', async () => {
    const { app, lifeStore } = setup();
    lifeStore.waterGoals.set('user-a', 99);
    const res = await request(app)
      .get('/api/v1/planner/daily/2027-01-03')
      .set('Authorization', 'Bearer token-user-a');
    expect(res.body.data.dailyPlan.hydrationTarget).toBe(8);
  });
});
