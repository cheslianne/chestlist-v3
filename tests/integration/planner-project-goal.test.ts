import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';

const USERS: Record<string, { id: string; email: string }> = {
  'token-a': { id: 'user-a', email: 'ches@example.com' },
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
const GOAL = '6a0e3d0c-6a4f-4f5c-9a77-0b1f6e2d8c11';

describe('Integration: a project can serve a goal (ADR-063)', () => {
  it('saves, changes and clears the goal link', async () => {
    const app = setup();
    const created = await request(app)
      .post('/api/v1/projects')
      .set(A)
      .send({ title: 'Midterm study sprint', goalId: GOAL });
    expect(created.status).toBe(201);
    expect(created.body.data.project.goalId).toBe(GOAL);

    const id = created.body.data.project.id as string;
    const unlinked = await request(app)
      .patch(`/api/v1/projects/${id}`)
      .set(A)
      .send({ goalId: null });
    expect(unlinked.status).toBe(200);
    expect(unlinked.body.data.project.goalId).toBeNull();

    const list = await request(app).get('/api/v1/projects').set(A);
    expect(list.body.data.projects[0]).toMatchObject({ id, goalId: null });
  });

  it('leaves a project without a goal by default and refuses a malformed goal id', async () => {
    const app = setup();
    const plain = await request(app)
      .post('/api/v1/projects')
      .set(A)
      .send({ title: 'Clean the closet' });
    expect(plain.body.data.project.goalId).toBeNull();

    const bad = await request(app)
      .post('/api/v1/projects')
      .set(A)
      .send({ title: 'Thesis', goalId: 'not-a-goal' });
    expect(bad.status).toBe(400);
  });
});
