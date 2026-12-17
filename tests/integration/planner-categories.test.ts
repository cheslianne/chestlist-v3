import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';

function setup() {
  const key = crypto.randomBytes(32).toString('hex');
  const lifeStore = new InMemoryLifeStore(key);
  const { app } = createApp({
    config: loadServerConfig({
      NODE_ENV: 'test',
      APP_URL: 'http://localhost:3000',
      DIARY_ENCRYPTION_KEY: key,
    }),
    lifeStore,
    enableRateLimits: false,
    verifyToken: async () => ({ id: 'user-a', email: 'ches@example.com' }),
  });
  return { app, lifeStore };
}
const auth = { Authorization: 'Bearer t' };

describe('Integration: shared categories (ADR-048)', () => {
  it('seeds defaults once, adds, rejects duplicates, and renames tasks along', async () => {
    const { app } = setup();
    const first = await request(app).get('/api/v1/planner/categories').set(auth);
    expect(first.status).toBe(200);
    const n = first.body.data.categories.length;
    expect(n).toBeGreaterThan(10);
    const again = await request(app).get('/api/v1/planner/categories').set(auth);
    expect(again.body.data.categories).toHaveLength(n);

    const created = await request(app)
      .post('/api/v1/planner/categories')
      .set(auth)
      .send({ name: '  Skin   prep ', color: 'butter' });
    expect(created.status).toBe(201);
    expect(created.body.data.category.name).toBe('Skin prep');
    const dup = await request(app)
      .post('/api/v1/planner/categories')
      .set(auth)
      .send({ name: 'skin prep' });
    expect(dup.status).toBe(409);

    const task = await request(app)
      .post('/api/v1/tasks')
      .set(auth)
      .send({ title: 'Toner', category: 'Skin prep', scheduledDate: '2027-01-01' });
    expect(task.status).toBe(201);
    const renamed = await request(app)
      .patch(`/api/v1/planner/categories/${created.body.data.category.id}`)
      .set(auth)
      .send({ name: 'Skincare AM' });
    expect(renamed.status).toBe(200);
    const dash = await request(app).get('/api/v1/planner/dashboard').set(auth);
    expect(dash.body.data.tasks.find((t: { title: string }) => t.title === 'Toner').category).toBe(
      'Skincare AM'
    );
  });

  it('saves a category on time blocks', async () => {
    const { app } = setup();
    const res = await request(app)
      .post('/api/v1/planner/time-blocks')
      .set(auth)
      .send({
        planDate: '2027-01-01',
        title: 'Simbang Gabi',
        category: 'Church',
        startMinute: 1230,
        endMinute: 1290,
      });
    expect(res.status).toBe(201);
    expect(res.body.data.timeBlock.category).toBe('Church');
  });
});
