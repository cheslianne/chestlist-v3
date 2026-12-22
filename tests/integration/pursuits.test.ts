import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { BookSearchUnavailableError, type BookCatalog } from '../../apps/api/src/services/bookSearch';
import { InMemoryPursuitsStore } from '../../apps/api/src/services/pursuitsStore';

const USERS: Record<string, { id: string; email: string }> = {
  'token-a': { id: 'user-a', email: 'ches@example.com' },
  'token-b': { id: 'user-b', email: 'friend@example.com' },
};

function setup(bookCatalog?: BookCatalog) {
  const key = crypto.randomBytes(32).toString('hex');
  const { app } = createApp({
    config: loadServerConfig({
      NODE_ENV: 'test',
      APP_URL: 'http://localhost:3000',
      DIARY_ENCRYPTION_KEY: key,
    }),
    pursuitsStore: new InMemoryPursuitsStore(),
    bookCatalog,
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

describe('Integration: book search, genres, covers and reviews (ADR-065)', () => {
  it('searches for signed-in users only and says so when it is down', async () => {
    const asked: string[] = [];
    const app = setup({ describe: async () => null, search: async (q) => {
      asked.push(q);
      if (q === 'down') throw new BookSearchUnavailableError();
      return [{ key: '/works/OL1W', title: 'Dune', author: 'Frank Herbert', year: 1965, totalPages: 604, coverId: 7, hardcoverId: null, coverUrl: null, genres: ['sci_fi'] }];
    } });
    expect((await request(app).get('/api/v1/library/search?q=dune')).status).toBe(401);
    expect((await request(app).get('/api/v1/library/search?q=d').set(A)).status).toBe(400);
    expect(asked).toEqual([]);
    const found = await request(app).get('/api/v1/library/search?q=dune').set(A);
    expect(found.body.data.results[0]).toMatchObject({ title: 'Dune', genres: ['sci_fi'] });
    const down = await request(app).get('/api/v1/library/search?q=down').set(A);
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('BOOK_SEARCH_UNAVAILABLE');
  });

  it('describes only her own books that came from the search', async () => {
    const asked: string[] = [];
    const app = setup({
      search: async () => [],
      describe: async ({ workKey, hardcoverId }) => {
        if (hardcoverId) return { text: 'Tungkol kay Reina.', source: 'Hardcover' };
        if (!workKey) return null;
        asked.push(workKey);
        if (workKey === '/works/OL2W') throw new BookSearchUnavailableError();
        return { text: 'A desert planet and a boy.', source: 'Open Library' };
      },
    });
    const add = async (title: string, workKey?: string) =>
      (await request(app).post('/api/v1/library/books').set(A).send({ title, workKey })).body.data.book.id as string;
    const about = (id: string, who = A) => request(app).get(`/api/v1/library/books/${id}/description`).set(who);
    const dune = await add('Dune', '/works/OL1W');
    expect((await about(dune)).body.data).toEqual({ description: 'A desert planet and a boy.', source: 'Open Library' });
    expect((await about(dune, B)).status).toBe(404);
    expect((await about(await add('By hand'))).body.data.description).toBeNull();
    expect((await about(await add('Down', '/works/OL2W'))).status).toBe(503);
    expect(asked).toEqual(['/works/OL1W', '/works/OL2W']);
    const odd = await request(app).post('/api/v1/library/books').set(A).send({ title: 'x', workKey: '/works/OL1W/../../admin' });
    expect(odd.status).toBe(400);
  });

  it('finds the description of a book saved before work keys, once, and never guesses', async () => {
    const asked: string[] = [];
    const hit = (key: string, title: string, author: string, coverId: number) => ({ key, title, author, year: null, totalPages: null, coverId, hardcoverId: null, coverUrl: null, genres: [] });
    const app = setup({
      search: async (q) => {
        asked.push(q);
        return q.startsWith('Twilight')
          ? [hit('/works/OL9W', 'Twilight', 'Someone Else', 1), hit('/works/OL5W', 'Twilight', 'Stephenie Meyer', 2)]
          : [hit('/works/OL8W', 'Another book', 'Nobody', 3)];
      },
      describe: async ({ workKey }) => (workKey ? { text: `About ${workKey}`, source: 'Open Library' as const } : null),
    });
    const add = async (body: object) => (await request(app).post('/api/v1/library/books').set(A).send(body)).body.data.book.id as string;
    const about = async (id: string) => (await request(app).get(`/api/v1/library/books/${id}/description`).set(A)).body.data.description;
    const twilight = await add({ title: 'Twilight', author: 'Stephenie Meyer', coverId: 2 });
    expect(await about(twilight)).toBe('About /works/OL5W');
    expect(await about(twilight)).toBe('About /works/OL5W');
    expect(asked).toEqual(['Twilight Stephenie Meyer']);
    expect(await about(await add({ title: 'Rare find', coverId: 77 }))).toBeNull();
    expect(await about(await add({ title: 'Typed by hand' }))).toBeNull();
    expect(asked).toHaveLength(2);
  });

  it('keeps a Hardcover book with its cover, and refuses covers from anywhere else', async () => {
    const app = setup({ search: async () => [], describe: async (b) => (b.hardcoverId === 1414940 ? { text: 'Tungkol kay Reina.', source: 'Hardcover' } : null) });
    const coverUrl = 'https://assets.hardcover.app/external_data/61043420/dd9f.jpeg';
    const add = (body: object) => request(app).post('/api/v1/library/books').set(A).send({ title: 'Mapapansin Kaya?', hardcoverId: 1414940, ...body });
    const made = await add({ coverUrl });
    expect(made.body.data.book).toMatchObject({ hardcoverId: 1414940, coverUrl, coverId: null, workKey: null });
    const about = await request(app).get(`/api/v1/library/books/${made.body.data.book.id}/description`).set(A);
    expect(about.body.data).toEqual({ description: 'Tungkol kay Reina.', source: 'Hardcover' });
    for (const bad of ['http://assets.hardcover.app/a.jpg', 'https://evil.example/a.jpg', 'https://assets.hardcover.app.evil.example/a.jpg', 'https://assets.hardcover.app/a.jpg?x=1'])
      expect((await add({ coverUrl: bad })).status).toBe(400);
  });

  it('saves genres, a cover and a review, and refuses made-up genres', async () => {
    const app = setup();
    const made = await request(app).post('/api/v1/library/books').set(A).send({ title: 'Dune', genres: ['sci_fi', 'sci_fi'], coverId: 7 });
    expect(made.body.data.book).toMatchObject({ genres: ['sci_fi'], coverId: 7, review: null });
    const url = `/api/v1/library/books/${made.body.data.book.id}`;
    const edited = await request(app).patch(url).set(A).send({ rating: 5, review: '  Slow start, great end. ', genres: ['classics'] });
    expect(edited.body.data.book).toMatchObject({ rating: 5, review: 'Slow start, great end.', genres: ['classics'], coverId: 7 });
    expect((await request(app).patch(url).set(A).send({ genres: ['spicy'] })).status).toBe(400);
    expect((await request(app).patch(url).set(A).send({ review: 'x'.repeat(301) })).status).toBe(400);
    const plain = await request(app).post('/api/v1/library/books').set(A).send({ title: 'Typed by hand' });
    expect(plain.body.data.book).toMatchObject({ genres: [], coverId: null });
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
