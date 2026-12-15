import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.ts';
import { loadServerConfig } from '../../apps/api/src/config.ts';

// Minimal valid WebP RIFF header payload for magic-byte verification
const VALID_WEBP_BASE64 = Buffer.from([
  0x52, 0x49, 0x46, 0x46, // RIFF
  0x1a, 0x00, 0x00, 0x00, // size
  0x57, 0x45, 0x42, 0x50, // WEBP
  0x56, 0x50, 0x38, 0x4c, // VP8L
  0x0d, 0x00, 0x00, 0x00,
  0x2f, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00,
]).toString('base64');

function createBookshelfTestApp() {
  const config = loadServerConfig({
    NODE_ENV: 'test',
    DIARY_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
  });

  return createApp({
    config,
    enableRateLimits: false,
    verifyToken: async (token) => {
      if (token === 'token-user-a') return { id: 'user-a', email: 'a@chestlist.app' };
      if (token === 'token-user-b') return { id: 'user-b', email: 'b@chestlist.app' };
      return null;
    },
  });
}

describe('Phase E API integration — Unlocked Monthly Photo Bookshelf (ADR-017, R-47)', () => {
  it('customizes monthly books & day memories without Diary PIN and isolates users', async () => {
    const { app } = createBookshelfTestApp();

    // Customize December 2026 book spine & quote (unlocked — JWT only, no Diary PIN cookie)
    const bookRes = await request(app)
      .put('/api/v1/bookshelf/books/2026/12')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        title: 'Finals & Warm Coffee',
        spineColor: '#2C5E5A',
        spinePattern: 'ribbon',
        favoriteQuote: 'Small quiet joys every day.',
      });
    expect(bookRes.status).toBe(200);
    expect(bookRes.body.data.book.title).toBe('Finals & Warm Coffee');
    expect(bookRes.body.data.book.spinePattern).toBe('ribbon');

    // Save a day memory card
    const dayRes = await request(app)
      .put('/api/v1/bookshelf/days/2026-12-09')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        frameStyle: 'postage_stamp',
        accentColor: '#B85D43',
        stickerKey: 'coffee',
        caption: 'Rainy afternoon study session',
        isFavorite: true,
      });
    expect(dayRes.status).toBe(200);
    expect(dayRes.body.data.day.frameStyle).toBe('postage_stamp');
    expect(dayRes.body.data.day.isFavorite).toBe(true);

    // Shelf of 2026 shows User A's book stats
    const shelfA = await request(app)
      .get('/api/v1/bookshelf/years?year=2026')
      .set('Authorization', 'Bearer token-user-a');
    expect(shelfA.status).toBe(200);
    const decBookA = shelfA.body.data.books.find((b: { month: number }) => b.month === 12);
    expect(decBookA.title).toBe('Finals & Warm Coffee');
    expect(decBookA.dayCount).toBe(1);
    expect(decBookA.favoriteCount).toBe(1);

    // User B is strictly isolated
    const shelfB = await request(app)
      .get('/api/v1/bookshelf/years?year=2026')
      .set('Authorization', 'Bearer token-user-b');
    expect(shelfB.status).toBe(200);
    const decBookB = shelfB.body.data.books.find((b: { month: number }) => b.month === 12);
    expect(decBookB.title).toBe('December 2026');
    expect(decBookB.dayCount).toBe(0);
  });

  it('enforces R-47 max 5 WebP photos/day, blocks spoofed bytes & cross-user storage keys, and frees slots on delete', async () => {
    const { app } = createBookshelfTestApp();

    // Reject non-WebP MIME in upload-url
    const badMimeRes = await request(app)
      .post('/api/v1/bookshelf/upload-url')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        memoryDate: '2026-12-09',
        mimeType: 'image/png',
        byteSize: 12000,
        width: 800,
        height: 600,
      });
    expect(badMimeRes.status).toBe(400);

    // Reject cross-user storage key tampering on commit
    const tamperRes = await request(app)
      .post('/api/v1/bookshelf/photos')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        photoId: crypto.randomUUID(),
        memoryDate: '2026-12-09',
        storageKey: 'user-b/2026-12/evil.webp',
        thumbKey: 'user-b/2026-12/evil_thumb.webp',
        width: 800,
        height: 600,
        byteSize: 12000,
      });
    expect(tamperRes.status).toBe(403);

    // Reject fake non-WebP magic bytes
    const spoofGrant = await request(app)
      .post('/api/v1/bookshelf/upload-url')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        memoryDate: '2026-12-09',
        mimeType: 'image/webp',
        byteSize: 1000,
        width: 800,
        height: 600,
      });
    expect(spoofGrant.status).toBe(201);

    const fakeBytesRes = await request(app)
      .post('/api/v1/bookshelf/photos')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        photoId: spoofGrant.body.data.photoId,
        memoryDate: '2026-12-09',
        storageKey: spoofGrant.body.data.storageKey,
        thumbKey: spoofGrant.body.data.thumbKey,
        width: 800,
        height: 600,
        byteSize: 1000,
        imageBase64: Buffer.from('not-a-webp-image').toString('base64'),
      });
    expect(fakeBytesRes.status).toBe(400);
    expect(fakeBytesRes.body.error.code).toBe('INVALID_WEBP_PAYLOAD');

    // Upload 5 valid WebP photos on 2026-12-09
    const savedPhotoIds: string[] = [];
    for (let i = 0; i < 5; i++) {
      const grant = await request(app)
        .post('/api/v1/bookshelf/upload-url')
        .set('Authorization', 'Bearer token-user-a')
        .send({
          memoryDate: '2026-12-09',
          mimeType: 'image/webp',
          byteSize: 28,
          width: 640,
          height: 480,
        });
      expect(grant.status).toBe(201);

      const commit = await request(app)
        .post('/api/v1/bookshelf/photos')
        .set('Authorization', 'Bearer token-user-a')
        .send({
          photoId: grant.body.data.photoId,
          memoryDate: '2026-12-09',
          storageKey: grant.body.data.storageKey,
          thumbKey: grant.body.data.thumbKey,
          width: 640,
          height: 480,
          byteSize: 28,
          imageBase64: VALID_WEBP_BASE64,
          thumbBase64: VALID_WEBP_BASE64,
        });
      expect(commit.status).toBe(201);
      savedPhotoIds.push(commit.body.data.photo.id);
    }

    // 6th photo on the same day MUST be rejected with 409 DAILY_PHOTO_LIMIT_REACHED (R-47)
    const sixthRes = await request(app)
      .post('/api/v1/bookshelf/upload-url')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        memoryDate: '2026-12-09',
        mimeType: 'image/webp',
        byteSize: 28,
        width: 640,
        height: 480,
      });
    expect(sixthRes.status).toBe(409);
    expect(sixthRes.body.error.code).toBe('DAILY_PHOTO_LIMIT_REACHED');

    // User B cannot delete User A's photo
    const userBDelete = await request(app)
      .delete(`/api/v1/bookshelf/photos/${savedPhotoIds[0]}`)
      .set('Authorization', 'Bearer token-user-b');
    expect(userBDelete.status).toBe(404);

    // User A deletes 1 photo -> daily slot re-opens!
    const userADelete = await request(app)
      .delete(`/api/v1/bookshelf/photos/${savedPhotoIds[0]}`)
      .set('Authorization', 'Bearer token-user-a');
    expect(userADelete.status).toBe(200);

    const retryGrant = await request(app)
      .post('/api/v1/bookshelf/upload-url')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        memoryDate: '2026-12-09',
        mimeType: 'image/webp',
        byteSize: 28,
        width: 640,
        height: 480,
      });
    expect(retryGrant.status).toBe(201);
  });

  it('deletes an entire day memory (caption, sticker & attached photos) via DELETE /api/v1/bookshelf/days/:date', async () => {
    const { app } = createBookshelfTestApp();

    // Save caption + upload 1 photo on 2026-12-10
    const saveDay = await request(app)
      .put('/api/v1/bookshelf/days/2026-12-10')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        frameStyle: 'instant_print',
        accentColor: '#B85D43',
        stickerKey: '',
        caption: 'try lang',
        isFavorite: false,
      });
    expect(saveDay.status).toBe(200);

    const grant = await request(app)
      .post('/api/v1/bookshelf/upload-url')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        memoryDate: '2026-12-10',
        mimeType: 'image/webp',
        byteSize: 28,
        width: 640,
        height: 480,
      });
    expect(grant.status).toBe(201);

    const commit = await request(app)
      .post('/api/v1/bookshelf/photos')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        photoId: grant.body.data.photoId,
        memoryDate: '2026-12-10',
        storageKey: grant.body.data.storageKey,
        thumbKey: grant.body.data.thumbKey,
        width: 640,
        height: 480,
        byteSize: 28,
        imageBase64: VALID_WEBP_BASE64,
        thumbBase64: VALID_WEBP_BASE64,
      });
    expect(commit.status).toBe(201);

    // User B cannot delete User A's day memory (idempotent false, User A's data untouched)
    const userBDelete = await request(app)
      .delete('/api/v1/bookshelf/days/2026-12-10')
      .set('Authorization', 'Bearer token-user-b');
    expect(userBDelete.status).toBe(200);
    expect(userBDelete.body.data.deleted).toBe(false);

    const beforeUserADelete = await request(app)
      .get('/api/v1/bookshelf/books/2026/12')
      .set('Authorization', 'Bearer token-user-a');
    expect(beforeUserADelete.body.data.days).toHaveLength(1);
    expect(beforeUserADelete.body.data.days[0].photos).toHaveLength(1);

    // User A deletes 2026-12-10 day memory -> day + photo removed cleanly
    const userADelete = await request(app)
      .delete('/api/v1/bookshelf/days/2026-12-10')
      .set('Authorization', 'Bearer token-user-a');
    expect(userADelete.status).toBe(200);
    expect(userADelete.body.data.deleted).toBe(true);

    // Verify December 2026 book now has 0 days & 0 photos
    const monthRes = await request(app)
      .get('/api/v1/bookshelf/books/2026/12')
      .set('Authorization', 'Bearer token-user-a');
    expect(monthRes.status).toBe(200);
    expect(monthRes.body.data.days).toHaveLength(0);

    const shelfRes = await request(app)
      .get('/api/v1/bookshelf/years?year=2026')
      .set('Authorization', 'Bearer token-user-a');
    const decBook = shelfRes.body.data.books.find((b: { month: number }) => b.month === 12);
    expect(decBook.dayCount).toBe(0);
    expect(decBook.photoCount).toBe(0);
  });
});
