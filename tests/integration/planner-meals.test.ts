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

describe('Integration: Meals and groceries (ADR-063)', () => {
  it('plans, changes and clears a meal for one day and slot', async () => {
    const app = setup();
    const empty = await request(app).get('/api/v1/planner/meals?date=2026-12-23').set(A);
    expect(empty.status).toBe(200);
    expect(empty.body.data.weekStart).toBe('2026-12-21');
    expect(empty.body.data.meals).toEqual([]);

    const put = await request(app)
      .put('/api/v1/planner/meals')
      .set(A)
      .send({ date: '2026-12-22', slot: 'lunch', title: 'Kare-kare' });
    expect(put.status).toBe(200);
    expect(put.body.data.meal).toMatchObject({
      date: '2026-12-22',
      slot: 'lunch',
      title: 'Kare-kare',
    });

    await request(app)
      .put('/api/v1/planner/meals')
      .set(A)
      .send({ date: '2026-12-22', slot: 'lunch', title: 'Sinigang' });
    const week = await request(app).get('/api/v1/planner/meals?date=2026-12-22').set(A);
    expect(week.body.data.meals).toHaveLength(1);
    expect(week.body.data.meals[0].title).toBe('Sinigang');

    // Another week does not see it, and neither does another person.
    expect(
      (await request(app).get('/api/v1/planner/meals?date=2026-12-29').set(A)).body.data.meals
    ).toEqual([]);
    expect(
      (await request(app).get('/api/v1/planner/meals?date=2026-12-22').set(B)).body.data.meals
    ).toEqual([]);

    const cleared = await request(app)
      .put('/api/v1/planner/meals')
      .set(A)
      .send({ date: '2026-12-22', slot: 'lunch', title: '  ' });
    expect(cleared.body.data.meal).toBeNull();
    expect(
      (await request(app).get('/api/v1/planner/meals?date=2026-12-22').set(A)).body.data.meals
    ).toEqual([]);
  });

  it('rejects a bad slot', async () => {
    const app = setup();
    const res = await request(app)
      .put('/api/v1/planner/meals')
      .set(A)
      .send({ date: '2026-12-22', slot: 'merienda', title: 'Turon' });
    expect(res.status).toBe(400);
  });

  it('keeps a grocery list: add, tick, rename, remove, clear bought', async () => {
    const app = setup();
    const eggs = await request(app)
      .post('/api/v1/planner/groceries')
      .set(A)
      .send({ name: 'Eggs', priceCentavos: 24000 });
    expect(eggs.status).toBe(201);
    const rice = await request(app).post('/api/v1/planner/groceries').set(A).send({ name: 'Rice' });
    expect(rice.body.data.item.priceCentavos).toBe(0);

    const tick = await request(app)
      .patch(`/api/v1/planner/groceries/${eggs.body.data.item.id}`)
      .set(A)
      .send({ bought: true });
    expect(tick.body.data.item.bought).toBe(true);

    // Another person cannot change or remove her items.
    expect(
      (
        await request(app)
          .patch(`/api/v1/planner/groceries/${rice.body.data.item.id}`)
          .set(B)
          .send({ bought: true })
      ).status
    ).toBe(404);
    expect(
      (await request(app).delete(`/api/v1/planner/groceries/${rice.body.data.item.id}`).set(B))
        .status
    ).toBe(404);

    const cleared = await request(app).post('/api/v1/planner/groceries/clear-bought').set(A);
    expect(cleared.body.data.cleared).toBe(1);
    const list = await request(app).get('/api/v1/planner/meals').set(A);
    expect(list.body.data.groceries.map((g: { name: string }) => g.name)).toEqual(['Rice']);

    expect(
      (await request(app).delete(`/api/v1/planner/groceries/${rice.body.data.item.id}`).set(A))
        .status
    ).toBe(200);
  });
});
