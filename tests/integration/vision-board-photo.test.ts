import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { InMemoryGrowthStore } from '../../apps/api/src/services/growthStore';

const USERS: Record<string, { id: string; email: string }> = {
  'token-a': { id: 'user-a', email: 'ches@example.com' },
  'token-b': { id: 'user-b', email: 'friend@example.com' },
};

function setup() {
  const encKey = crypto.randomBytes(32).toString('hex');
  const config = loadServerConfig({ NODE_ENV: 'test', DIARY_ENCRYPTION_KEY: encKey });
  const { app } = createApp({
    config,
    lifeStore: new InMemoryLifeStore(encKey),
    growthStore: new InMemoryGrowthStore(),
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });
  return app;
}

const PHOTO = 'data:image/webp;base64,UklGRhIAAABXRUJQVlA4TAYAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

describe('Integration: vision board photo (ADR-051)', () => {
  it('gives a private key in her own folder, saves the photo, and keeps it hers', async () => {
    const app = setup();
    const grant = await request(app)
      .post('/api/v1/vision/2026/photo/upload-url')
      .set('Authorization', 'Bearer token-a')
      .send({ mimeType: 'image/webp', byteSize: 120_000, width: 1440, height: 1080 });
    expect(grant.status).toBe(201);
    expect(grant.body.data.storageKey).toMatch(/^user-a\/vision\/2026-[0-9a-f-]{36}\.webp$/);
    expect(grant.body.data.mode).toBe('direct');

    const saved = await request(app)
      .put('/api/v1/vision/2026/photo')
      .set('Authorization', 'Bearer token-a')
      .send({ storageKey: grant.body.data.storageKey, imageBase64: PHOTO });
    expect(saved.status).toBe(200);
    expect(saved.body.data.visionYear.boardPhotoUrl).toBe(PHOTO);

    const mine = await request(app)
      .get('/api/v1/vision/2026')
      .set('Authorization', 'Bearer token-a');
    expect(mine.body.data.visionYear.boardPhotoUrl).toBe(PHOTO);
    const theirs = await request(app)
      .get('/api/v1/vision/2026')
      .set('Authorization', 'Bearer token-b');
    expect(theirs.body.data.visionYear.boardPhotoUrl ?? null).toBeNull();
  });

  it("refuses another person's folder, path tricks, wrong years and oversized or non-WebP files", async () => {
    const app = setup();
    const id = crypto.randomUUID();
    for (const storageKey of [
      `user-b/vision/2026-${id}.webp`,
      `user-a/vision/../user-b/2026-${id}.webp`,
      `user-a/vision/2025-${id}.webp`,
      `user-a/notes/2026-${id}.webp`,
    ]) {
      const res = await request(app)
        .put('/api/v1/vision/2026/photo')
        .set('Authorization', 'Bearer token-a')
        .send({ storageKey, imageBase64: PHOTO });
      expect(res.status, storageKey).toBe(403);
    }

    const big = await request(app)
      .post('/api/v1/vision/2026/photo/upload-url')
      .set('Authorization', 'Bearer token-a')
      .send({ mimeType: 'image/webp', byteSize: 900_000, width: 1440, height: 1080 });
    expect(big.status).toBe(400);
    const png = await request(app)
      .post('/api/v1/vision/2026/photo/upload-url')
      .set('Authorization', 'Bearer token-a')
      .send({ mimeType: 'image/png', byteSize: 1000, width: 10, height: 10 });
    expect(png.status).toBe(400);
    const anon = await request(app)
      .post('/api/v1/vision/2026/photo/upload-url')
      .send({ mimeType: 'image/webp', byteSize: 1000, width: 10, height: 10 });
    expect(anon.status).toBe(401);
  });
});
