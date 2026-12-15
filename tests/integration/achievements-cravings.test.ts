import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import { computeCravingTotals, normalizeProofUrl } from '@chestlist/domain/achievementsCravings';

function setup() {
  const key = crypto.randomBytes(32).toString('hex');
  const { app } = createApp({
    config: loadServerConfig({ NODE_ENV: 'test', DIARY_ENCRYPTION_KEY: key }),
    enableRateLimits: false,
    verifyToken: async (t) =>
      t === 'b' ? { id: 'user-b', email: 'b@x.y' } : { id: 'user-a', email: 'a@x.y' },
  });
  return app;
}
const as = (t = 'a') => ({ Authorization: `Bearer ${t}` });
const today = getManilaDateString();

describe('Achievements + cravings (ADR-031)', () => {
  it('only accepts https proof links', () => {
    expect(normalizeProofUrl('https://coursera.org/verify/ABC')).toBe(
      'https://coursera.org/verify/ABC'
    );
    expect(normalizeProofUrl('')).toBeNull();
    expect(normalizeProofUrl('javascript:alert(1)')).toBe('invalid');
    expect(normalizeProofUrl('http://x.com')).toBe('invalid');
  });

  it('adds, edits and removes achievements, kept per user', async () => {
    const app = setup();
    const created = await request(app)
      .post('/api/v1/achievements')
      .set(as())
      .send({
        title: 'Google UX Certificate',
        kind: 'certificate',
        achievedOn: today,
        proofUrl: 'https://example.com/c',
        note: 'Finally!',
      });
    expect(created.status).toBe(201);
    const id = created.body.data.achievement.id;
    expect(created.body.data.achievement.note).toBe('Finally!');

    const future = await request(app)
      .post('/api/v1/achievements')
      .set(as())
      .send({ title: 'x', achievedOn: addCalendarDays(today, 2) });
    expect(future.status).toBe(400);
    const badLink = await request(app)
      .post('/api/v1/achievements')
      .set(as())
      .send({ title: 'x', achievedOn: today, proofUrl: 'javascript:alert(1)' });
    expect(badLink.body.error.code).toBe('INVALID_PROOF_URL');

    const edited = await request(app)
      .put(`/api/v1/achievements/${id}`)
      .set(as())
      .send({ title: 'Google UX Design Certificate', kind: 'certificate', achievedOn: today });
    expect(edited.body.data.achievement.title).toBe('Google UX Design Certificate');

    expect(
      (await request(app).get('/api/v1/achievements').set(as('b'))).body.data.achievements
    ).toEqual([]);
    expect((await request(app).delete(`/api/v1/achievements/${id}`).set(as('b'))).status).toBe(404);
    expect((await request(app).delete(`/api/v1/achievements/${id}`).set(as())).status).toBe(200);
  });

  it('logs cravings, decides them, and totals the year', async () => {
    const app = setup();
    const a = await request(app)
      .post('/api/v1/cravings')
      .set(as())
      .send({ item: 'New sneakers', price: 3499.5 });
    const b = await request(app)
      .post('/api/v1/cravings')
      .set(as())
      .send({ item: 'Milk tea', price: 150 });
    await request(app).post('/api/v1/cravings').set(as()).send({ item: 'Keyboard', price: 2200 });
    expect(a.status).toBe(201);
    await request(app)
      .put(`/api/v1/cravings/${a.body.data.craving.id}/decision`)
      .set(as())
      .send({ status: 'resisted' });
    await request(app)
      .put(`/api/v1/cravings/${b.body.data.craving.id}/decision`)
      .set(as())
      .send({ status: 'bought' });

    const res = await request(app)
      .get(`/api/v1/cravings?year=${today.slice(0, 4)}`)
      .set(as());
    expect(res.body.data.totals).toMatchObject({
      resistedCount: 1,
      resistedTotal: 3499.5,
      boughtCount: 1,
      boughtTotal: 150,
      waitingCount: 1,
    });
    const decided = res.body.data.cravings.find((c: { item: string }) => c.item === 'New sneakers');
    expect(decided).toMatchObject({ status: 'resisted', decidedOn: today });

    const bad = await request(app).post('/api/v1/cravings').set(as()).send({ item: '', price: -1 });
    expect(bad.status).toBe(400);
  });

  it('totals only the chosen year', () => {
    const t = computeCravingTotals(
      [
        {
          id: '1',
          item: 'a',
          price: 100,
          wantedOn: '2026-05-01',
          status: 'resisted',
          decidedOn: '2026-05-02',
          createdAt: '',
        },
        {
          id: '2',
          item: 'b',
          price: 50,
          wantedOn: '2025-05-01',
          status: 'resisted',
          decidedOn: '2025-05-02',
          createdAt: '',
        },
      ],
      2026
    );
    expect(t.resistedTotal).toBe(100);
  });
});
