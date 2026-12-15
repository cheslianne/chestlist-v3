import { describe, expect, it } from 'vitest';
import {
  buildBookshelfCalendarGrid,
  buildMemoryStorageKeys,
  computeShelfYearStats,
  hasWebpMagicBytes,
  MAX_MEMORY_PHOTO_BYTES,
  MAX_PHOTOS_PER_DAY,
  validateMemoryPhotoUpload,
} from '@chestlist/domain/bookshelf';
import type { MemoryBookSummary, MemoryDayRecord } from '@chestlist/domain/types';

describe('bookshelf domain rules (Phase E — ADR-017, R-47)', () => {
  it('enforces max 5 WebP photos/day and 500 KB cap (R-47)', () => {
    expect(
      validateMemoryPhotoUpload({
        mimeType: 'image/webp',
        byteSize: 220_000,
        existingPhotosCount: 4,
        width: 1200,
        height: 900,
      })
    ).toEqual({ ok: true });

    const limitHit = validateMemoryPhotoUpload({
      mimeType: 'image/webp',
      byteSize: 120_000,
      existingPhotosCount: MAX_PHOTOS_PER_DAY,
      width: 1200,
      height: 900,
    });
    expect(limitHit.ok).toBe(false);
    if (!limitHit.ok) {
      expect(limitHit.status).toBe(409);
      expect(limitHit.code).toBe('DAILY_PHOTO_LIMIT_REACHED');
    }

    const wrongMime = validateMemoryPhotoUpload({
      mimeType: 'image/jpeg',
      byteSize: 100_000,
      existingPhotosCount: 0,
      width: 800,
      height: 600,
    });
    expect(wrongMime.ok).toBe(false);

    const tooBig = validateMemoryPhotoUpload({
      mimeType: 'image/webp',
      byteSize: MAX_MEMORY_PHOTO_BYTES + 1,
      existingPhotosCount: 0,
      width: 1440,
      height: 1080,
    });
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.status).toBe(413);
  });

  it('verifies real WebP RIFF....WEBP magic bytes and user-scoped storage keys', () => {
    const validWebp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    const fakeJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    expect(hasWebpMagicBytes(validWebp)).toBe(true);
    expect(hasWebpMagicBytes(fakeJpeg)).toBe(false);

    const keys = buildMemoryStorageKeys('user-123', 2026, 3, 'photo-abc');
    expect(keys.storageKey).toBe('user-123/2026-03/photo-abc.webp');
    expect(keys.thumbKey).toBe('user-123/2026-03/photo-abc_thumb.webp');
  });

  it('builds a Monday-first monthly calendar grid and computes shelf year stats', () => {
    const sampleDay: MemoryDayRecord = {
      id: 'day-1',
      bookId: 'book-1',
      memoryDate: '2026-12-06', // Sunday
      accentColor: '#B85D43',
      stickerKey: 'coffee',
      frameStyle: 'instant_print',
      caption: 'Sunday coffee',
      isFavorite: true,
      photos: [],
      updatedAt: '2026-12-06T00:00:00Z',
    };

    const grid = buildBookshelfCalendarGrid(2026, 12, [sampleDay]);
    expect(grid.length % 7).toBe(0);
    const dec6 = grid.find((c) => c.date === '2026-12-06');
    expect(dec6?.isSunday).toBe(true);
    expect(dec6?.day?.caption).toBe('Sunday coffee');

    const summaries: MemoryBookSummary[] = [
      {
        id: 'b-1',
        year: 2026,
        month: 12,
        title: 'December 2026',
        spineColor: '#B85D43',
        spinePattern: 'linen',
        favoriteQuote: '',
        dayCount: 4,
        photoCount: 9,
        favoriteCount: 2,
        coverThumbUrl: null,
        hasCustomMeta: false,
      },
    ];
    expect(computeShelfYearStats(summaries)).toEqual({
      activeBooksCount: 1,
      totalDaysCount: 4,
      totalPhotosCount: 9,
      favoriteDaysCount: 2,
    });
  });
});
