import crypto from 'node:crypto';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { canWriteLetterFor, isNewYearWindow } from '@chestlist/domain/achievementsCravings';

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
const at = (iso: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
};

afterEach(() => vi.useRealTimers());

describe('Letter to future me (ADR-032)', () => {
  it('knows when a letter can be written', () => {
    expect(canWriteLetterFor(2027, '2027-01-01')).toBe(true);
    expect(canWriteLetterFor(2027, '2026-12-31')).toBe(true); // write next year's letter in December
    expect(canWriteLetterFor(2027, '2026-11-30')).toBe(false);
    expect(canWriteLetterFor(2027, '2027-12-01')).toBe(false); // already open
    expect(isNewYearWindow('2027-01-03')).toBe(true);
    expect(isNewYearWindow('2027-02-03')).toBe(false);
  });

  it('stays sealed until December 1, then opens read-only', async () => {
    const app = setup();
    at('2027-01-01T09:00:00+08:00');
    const saved = await request(app)
      .put('/api/v1/letters/2027')
      .set(as())
      .send({ body: 'Dear December me, I hope you got the job and kept walking.' });
    expect(saved.status).toBe(200);
    expect(saved.body.data).toMatchObject({
      written: true,
      isOpen: false,
      body: null,
      opensOn: '2027-12-01',
    });

    at('2027-06-15T09:00:00+08:00');
    const sealed = await request(app).get('/api/v1/letters/2027').set(as());
    expect(sealed.body.data).toMatchObject({
      written: true,
      isOpen: false,
      body: null,
      writtenOn: '2027-01-01',
    });
    expect(JSON.stringify(sealed.body)).not.toContain('Dear December me');

    // Rewriting before it opens replaces it (still unreadable)
    const rewrite = await request(app)
      .put('/api/v1/letters/2027')
      .set(as())
      .send({ body: 'New letter' });
    expect(rewrite.status).toBe(200);

    // Other users see nothing
    expect((await request(app).get('/api/v1/letters/2027').set(as('b'))).body.data.written).toBe(
      false
    );

    at('2027-12-01T08:00:00+08:00');
    const open = await request(app).get('/api/v1/letters/2027').set(as());
    expect(open.body.data).toMatchObject({ isOpen: true, body: 'New letter', wordCount: 2 });
    const locked = await request(app)
      .put('/api/v1/letters/2027')
      .set(as())
      .send({ body: 'too late' });
    expect(locked.status).toBe(409);
  });

  it('rejects empty letters', async () => {
    const app = setup();
    at('2027-01-02T09:00:00+08:00');
    expect(
      (await request(app).put('/api/v1/letters/2027').set(as()).send({ body: '   ' })).status
    ).toBe(400);
  });
});
