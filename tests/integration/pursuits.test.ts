import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryPursuitsStore } from '../../apps/api/src/services/pursuitsStore';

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
    pursuitsStore: new InMemoryPursuitsStore(),
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });
  return app;
}
const A = { Authorization: 'Bearer token-a' };
const B = { Authorization: 'Bearer token-b' };

describe('Integration: Library (ADR-064)', () => {
  it('moves the bookmark, logs pages per day and finishes the book', async () => {
    const app = setup();
    const made = await request(app)
      .post('/api/v1/library/books')
      .set(A)
      .send({ title: 'Atomic Habits', author: 'James Clear', totalPages: 300 });
    expect(made.status).toBe(201);
    const id = made.body.data.book.id as string;

    await request(app).post(`/api/v1/library/books/${id}/page`).set(A).send({ page: 40, date: '2027-01-02' });
    await request(app).post(`/api/v1/library/books/${id}/page`).set(A).send({ page: 35, date: '2027-01-02' });
    const done = await request(app)
      .post(`/api/v1/library/books/${id}/page`)
      .set(A)
      .send({ page: 999, date: '2027-01-03' });
    expect(done.body.data.book).toMatchObject({ currentPage: 300, status: 'finished', finishedOn: '2027-01-03' });

    const lib = await request(app).get('/api/v1/library?year=2027').set(A);
    expect(lib.body.data.logs).toEqual([
      { bookId: id, date: '2027-01-02', pages: 35 },
      { bookId: id, date: '2027-01-03', pages: 265 },
    ]);

    const quote = await request(app)
      .post('/api/v1/library/quotes')
      .set(A)
      .send({ bookId: id, quote: 'You do not rise to the level of your goals.', page: 27 });
    expect(quote.status).toBe(201);
    await request(app).put('/api/v1/library/goal').set(A).send({ year: 2027, targetBooks: 12 });
    const again = await request(app).get('/api/v1/library?year=2027').set(A);
    expect(again.body.data.goalBooks).toBe(12);
    expect(again.body.data.quotes).toHaveLength(1);

    // Someone else sees nothing and can't touch it.
    expect((await request(app).get('/api/v1/library?year=2027').set(B)).body.data.books).toEqual([]);
    expect((await request(app).post(`/api/v1/library/books/${id}/page`).set(B).send({ page: 1 })).status).toBe(404);
    expect((await request(app).post('/api/v1/library/quotes').set(B).send({ bookId: id, quote: 'x' })).status).toBe(404);
    expect((await request(app).get('/api/v1/library')).status).toBe(401);
  });
});

describe('Integration: Learning (ADR-064)', () => {
  it('tracks modules and study minutes, and refuses non-https links', async () => {
    const app = setup();
    const bad = await request(app)
      .post('/api/v1/learning/courses')
      .set(A)
      .send({ title: 'SQL basics', url: 'javascript:alert(1)' });
    expect(bad.status).toBe(400);

    const made = await request(app)
      .post('/api/v1/learning/courses')
      .set(A)
      .send({ title: 'Google Data Analytics', platform: 'Coursera', url: 'https://www.coursera.org/', modules: ['Foundations', 'Ask questions'] });
    expect(made.status).toBe(201);
    const course = made.body.data.course;
    expect(course.modules).toHaveLength(2);

    await request(app).patch(`/api/v1/learning/modules/${course.modules[0].id}`).set(A).send({ done: true });
    await request(app).post(`/api/v1/learning/courses/${course.id}/log`).set(A).send({ minutes: 45 });
    await request(app).post(`/api/v1/learning/courses/${course.id}/modules`).set(A).send({ title: 'Prepare data' });

    const list = await request(app).get('/api/v1/learning/courses').set(A);
    const c = list.body.data.courses[0];
    expect(c.modules.map((m: { done: boolean }) => m.done)).toEqual([true, false, false]);
    expect(c.minutesLogged).toBe(45);
    expect(c.minutesThisWeek).toBe(45);

    expect((await request(app).post(`/api/v1/learning/courses/${course.id}/log`).set(B).send({ minutes: 5 })).status).toBe(404);
  });
});

describe('Integration: Bucket list (ADR-064)', () => {
  it('adds, ticks off with a date and a photo, and keeps it private', async () => {
    const app = setup();
    const made = await request(app)
      .post('/api/v1/bucket')
      .set(A)
      .send({ title: 'See the sunrise at Mt. Pulag', category: 'travel', targetYear: 2027, costCentavos: 800000 });
    expect(made.status).toBe(201);
    const id = made.body.data.item.id as string;

    const ticked = await request(app).patch(`/api/v1/bucket/${id}`).set(A).send({ done: true, doneOn: '2027-03-01' });
    expect(ticked.body.data.item).toMatchObject({ done: true, doneOn: '2027-03-01' });

    const grant = await request(app)
      .post(`/api/v1/bucket/${id}/photo/upload-url`)
      .set(A)
      .send({ mimeType: 'image/webp', byteSize: 1000 });
    expect(grant.status).toBe(201);
    const key = grant.body.data.storageKey as string;
    expect(key.startsWith(`user-a/bucket/${id}-`)).toBe(true);

    const other = await request(app)
      .put(`/api/v1/bucket/${id}/photo`)
      .set(A)
      .send({ storageKey: `user-b/bucket/${id}-x.webp` });
    expect(other.status).toBe(403);

    const saved = await request(app)
      .put(`/api/v1/bucket/${id}/photo`)
      .set(A)
      .send({ storageKey: key, imageBase64: 'data:image/webp;base64,AAAA' });
    expect(saved.body.data.item.photoUrl).toBe('data:image/webp;base64,AAAA');

    const undone = await request(app).patch(`/api/v1/bucket/${id}`).set(A).send({ done: false });
    expect(undone.body.data.item.doneOn).toBeNull();

    expect((await request(app).get('/api/v1/bucket').set(B)).body.data.items).toEqual([]);
    expect((await request(app).delete(`/api/v1/bucket/${id}`).set(B)).status).toBe(404);
  });
});
