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
  const { app } = createApp({
    config,
    lifeStore: new InMemoryLifeStore(encKey),
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });
  return app;
}

describe('Integration: month view gets Planner activities', () => {
  it('returns the whole month of activities, not only this week, per user', async () => {
    const app = setup();
    for (const planDate of ['2026-12-15', '2026-12-23', '2027-02-01']) {
      await request(app)
        .post('/api/v1/planner/time-blocks')
        .set('Authorization', 'Bearer token-user-a')
        .send({ planDate, title: 'Simbang Gabi', startMinute: 1230, endMinute: 1290 })
        .expect(201);
    }

    const res = await request(app)
      .get('/api/v1/planner/dashboard?date=2026-12-14')
      .set('Authorization', 'Bearer token-user-a');
    expect(res.status).toBe(200);
    const week = res.body.data.weekBlocks.map((b: { planDate: string }) => b.planDate);
    const month = res.body.data.monthBlocks.map((b: { planDate: string }) => b.planDate);
    expect(week).toEqual(['2026-12-15']);
    expect(month).toEqual(['2026-12-15', '2026-12-23']);

    const other = await request(app)
      .get('/api/v1/planner/dashboard?date=2026-12-14')
      .set('Authorization', 'Bearer token-user-b');
    expect(other.body.data.monthBlocks).toEqual([]);
  });
});
