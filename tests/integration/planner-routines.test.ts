import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';

const USERS: Record<string, { id: string; email: string }> = {
  'token-a': { id: 'user-a', email: 'ches@example.com' },
  'token-b': { id: 'user-b', email: 'friend@example.com' },
};

function setup() {
  const key = crypto.randomBytes(32).toString('hex');
  const { app } = createApp({
    config: loadServerConfig({
      NODE_ENV: 'test',
      APP_URL: 'http://localhost:3000',
      DIARY_ENCRYPTION_KEY: key,
    }),
    lifeStore: new InMemoryLifeStore(key),
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });
  return app;
}
const A = { Authorization: 'Bearer token-a' };
const B = { Authorization: 'Bearer token-b' };

describe('Integration: Planner routines (ADR-056)', () => {
  it('starts with empty Morning and Night routines, adds steps, and ticks them per day', async () => {
    const app = setup();
    const first = await request(app).get('/api/v1/planner/routines?date=2026-12-18').set(A);
    expect(first.status).toBe(200);
    expect(first.body.data.routines.map((r: { name: string }) => r.name)).toEqual([
      'Morning routine',
      'Night routine',
    ]);
    expect(first.body.data.routines[0].items).toEqual([]);
    const again = await request(app).get('/api/v1/planner/routines').set(A);
    expect(again.body.data.routines).toHaveLength(2);

    const morning = first.body.data.routines[0].id;
    expect(
      (
        await request(app)
          .post(`/api/v1/planner/routines/${morning}/items`)
          .set(A)
          .send({ title: 'Make the bed' })
      ).status
    ).toBe(201);
    const listed = await request(app).get('/api/v1/planner/routines?date=2026-12-18').set(A);
    const itemId = listed.body.data.routines[0].items[0].id;

    const tick = await request(app)
      .put(`/api/v1/planner/routine-items/${itemId}/check`)
      .set(A)
      .send({ date: '2026-12-18', done: true });
    expect(tick.status).toBe(200);
    const today = await request(app).get('/api/v1/planner/routines?date=2026-12-18').set(A);
    expect(today.body.data.routines[0].items[0].done).toBe(true);
    const tomorrow = await request(app).get('/api/v1/planner/routines?date=2026-12-19').set(A);
    expect(tomorrow.body.data.routines[0].items[0].done).toBe(false);

    // Renaming keeps the icon
    await request(app)
      .patch(`/api/v1/planner/routines/${morning}`)
      .set(A)
      .send({ name: 'Slow morning' });
    const renamed = await request(app).get('/api/v1/planner/routines').set(A);
    expect(renamed.body.data.routines[0]).toMatchObject({ name: 'Slow morning', icon: 'sun' });
  });

  it("keeps each person's routines private", async () => {
    const app = setup();
    const mine = await request(app).get('/api/v1/planner/routines').set(A);
    const morning = mine.body.data.routines[0].id;
    await request(app)
      .post(`/api/v1/planner/routines/${morning}/items`)
      .set(A)
      .send({ title: 'Stretch' });
    const itemId = (await request(app).get('/api/v1/planner/routines').set(A)).body.data.routines[0]
      .items[0].id;

    expect(
      (
        await request(app)
          .post(`/api/v1/planner/routines/${morning}/items`)
          .set(B)
          .send({ title: 'x' })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .put(`/api/v1/planner/routine-items/${itemId}/check`)
          .set(B)
          .send({ date: '2026-12-18', done: true })
      ).status
    ).toBe(404);
    expect((await request(app).delete(`/api/v1/planner/routines/${morning}`).set(B)).status).toBe(
      404
    );
    expect((await request(app).get('/api/v1/planner/routines')).status).toBe(401);
  });

  it('validates names, steps and days', async () => {
    const app = setup();
    expect(
      (await request(app).post('/api/v1/planner/routines').set(A).send({ name: '' })).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/planner/routines')
          .set(A)
          .send({ name: 'Study', icon: 'rocket' })
      ).status
    ).toBe(400);
    const r = await request(app)
      .post('/api/v1/planner/routines')
      .set(A)
      .send({ name: 'Study', icon: 'book' });
    expect(r.status).toBe(201);
    expect(
      (
        await request(app)
          .post(`/api/v1/planner/routines/${r.body.data.routine.id}/items`)
          .set(A)
          .send({ title: 'x'.repeat(81) })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .put('/api/v1/planner/routine-items/nope/check')
          .set(A)
          .send({ date: 'today', done: true })
      ).status
    ).toBe(400);
  });
});
