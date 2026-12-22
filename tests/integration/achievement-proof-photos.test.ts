import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { getManilaDateString } from '@chestlist/domain/dates';
import { isOwnProofPhotoKey } from '../../apps/api/src/services/extrasStore';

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
const PHOTO = 'data:image/webp;base64,UklGRhIAAABXRUJQVlA4TAYAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

describe('Achievement proof photos (ADR-063)', () => {
  it('only accepts a key in her own folder for that achievement', () => {
    expect(isOwnProofPhotoKey('u1', 'a1', 'u1/achievements/a1-xyz.webp')).toBe(true);
    expect(isOwnProofPhotoKey('u1', 'a1', 'u2/achievements/a1-xyz.webp')).toBe(false);
    expect(isOwnProofPhotoKey('u1', 'a1', 'u1/achievements/a2-xyz.webp')).toBe(false);
    expect(isOwnProofPhotoKey('u1', 'a1', 'u1/achievements/a1-../x.webp')).toBe(false);
    expect(isOwnProofPhotoKey('u1', 'a1', 'u1/achievements/a1-xyz.png')).toBe(false);
  });

  it('adds, shows and removes a proof photo; others cannot touch it', async () => {
    const app = setup();
    const created = await request(app)
      .post('/api/v1/achievements')
      .set(as())
      .send({ title: 'Passed the defense', achievedOn: getManilaDateString() });
    const id = created.body.data.achievement.id;
    expect(created.body.data.achievement.proofPhotoUrl).toBeNull();

    const grant = await request(app)
      .post(`/api/v1/achievements/${id}/photo/upload-url`)
      .set(as())
      .send({ mimeType: 'image/webp', byteSize: 2000 });
    expect(grant.status).toBe(201);
    const { storageKey } = grant.body.data;
    expect(storageKey.startsWith(`user-a/achievements/${id}-`)).toBe(true);

    const tooBig = await request(app)
      .post(`/api/v1/achievements/${id}/photo/upload-url`)
      .set(as())
      .send({ mimeType: 'image/webp', byteSize: 2_000_000 });
    expect(tooBig.status).toBe(400);

    const foreign = await request(app)
      .put(`/api/v1/achievements/${id}/photo`)
      .set(as('b'))
      .send({ storageKey, imageBase64: PHOTO });
    expect(foreign.status).toBe(403);

    const saved = await request(app)
      .put(`/api/v1/achievements/${id}/photo`)
      .set(as())
      .send({ storageKey, imageBase64: PHOTO });
    expect(saved.status).toBe(200);
    expect(saved.body.data.achievement.proofPhotoUrl).toBe(PHOTO);

    const list = await request(app).get('/api/v1/achievements').set(as());
    expect(list.body.data.achievements[0].proofPhotoUrl).toBe(PHOTO);

    expect(
      (await request(app).delete(`/api/v1/achievements/${id}/photo`).set(as('b'))).status
    ).toBe(404);
    const removed = await request(app).delete(`/api/v1/achievements/${id}/photo`).set(as());
    expect(removed.body.data.achievement.proofPhotoUrl).toBeNull();
  });
});
