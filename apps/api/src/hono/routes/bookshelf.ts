import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  buildMemoryStorageKeys,
  hasWebpMagicBytes,
  MAX_BOOK_QUOTE_LENGTH,
  MAX_BOOK_TITLE_LENGTH,
  MAX_MEMORY_CAPTION_LENGTH,
  MAX_MEMORY_PHOTO_BYTES,
  validateMemoryPhotoUpload,
} from '@chestlist/domain/bookshelf';
import { getManilaDateString } from '@chestlist/domain/dates';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import type { BookshelfStore } from '../../services/bookshelfStore.ts';
import { createHonoAuthMiddleware, readJsonBodySafe, type HonoAuthEnv } from '../middleware.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SPINE_PATTERNS = ['linen', 'stripes', 'dots', 'ribbon'] as const;
const FRAME_STYLES = ['instant_print', 'postage_stamp', 'clean_minimal'] as const;

const updateBookSchema = z.object({
  title: z.string().trim().min(1).max(MAX_BOOK_TITLE_LENGTH).optional(),
  spineColor: z.string().trim().min(3).max(24).optional(),
  spinePattern: z.enum(SPINE_PATTERNS).optional(),
  favoriteQuote: z.string().max(MAX_BOOK_QUOTE_LENGTH).optional(),
});

const updateDaySchema = z.object({
  accentColor: z.string().trim().min(3).max(24).optional(),
  stickerKey: z.string().max(32).optional(),
  frameStyle: z.enum(FRAME_STYLES).optional(),
  caption: z.string().max(MAX_MEMORY_CAPTION_LENGTH).optional(),
  isFavorite: z.boolean().optional(),
});

const requestUploadUrlSchema = z.object({
  memoryDate: z.string().regex(DATE_RE),
  mimeType: z.string().min(1).max(40),
  byteSize: z.number().int().min(1),
  width: z.number().int().min(1).max(4096),
  height: z.number().int().min(1).max(4096),
});

const commitPhotoSchema = z.object({
  photoId: z.string().uuid(),
  memoryDate: z.string().regex(DATE_RE),
  storageKey: z.string().min(5).max(260),
  thumbKey: z.string().min(5).max(260),
  width: z.number().int().min(1).max(4096),
  height: z.number().int().min(1).max(4096),
  byteSize: z.number().int().min(1).max(MAX_MEMORY_PHOTO_BYTES),
  imageBase64: z.string().max(1_000_000).optional(),
  thumbBase64: z.string().max(350_000).optional(),
});

function parseBase64Webp(raw?: string): { buffer: Buffer; dataUrl: string } | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const base64Part = trimmed.startsWith('data:image/webp;base64,')
    ? trimmed.slice('data:image/webp;base64,'.length)
    : trimmed;
  try {
    const buffer = Buffer.from(base64Part, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_MEMORY_PHOTO_BYTES) return null;
    if (!hasWebpMagicBytes(buffer)) return null;
    return { buffer, dataUrl: `data:image/webp;base64,${base64Part}` };
  } catch {
    return null;
  }
}

export function createHonoBookshelfRouter(options: {
  store: BookshelfStore;
  verifyToken: TokenVerifier;
}) {
  const { store, verifyToken } = options;
  const auth = createHonoAuthMiddleware(verifyToken);

  return (
    new Hono<HonoAuthEnv>()
      .use('*', auth)
      // 1. Shelf of Years (Unlocked — strictly user-scoped via JWT, NO Diary PIN)
      .get('/years', async (c) => {
        try {
          const defaultYear = Number(getManilaDateString().slice(0, 4));
          const rawYear = Number(c.req.query('year')) || defaultYear;
          const year = Math.max(2000, Math.min(2100, Math.floor(rawYear)));
          const shelf = await store.listShelfForYear(c.get('auth').userId, year);
          return c.json({ data: shelf, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'BOOKSHELF_YEARS_ERROR',
                message: 'Could not load your bookshelf right now.',
              },
            },
            500
          );
        }
      })
      // 2. Get Monthly Book + Calendar Days + 1-hour Signed Photo URLs
      .get('/books/:year/:month', async (c) => {
        const year = Number(c.req.param('year'));
        const month = Number(c.req.param('month'));
        if (
          !Number.isInteger(year) ||
          year < 2000 ||
          year > 2100 ||
          !Number.isInteger(month) ||
          month < 1 ||
          month > 12
        ) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_BOOK_PERIOD',
                message: 'Choose a valid year and month (1–12).',
              },
            },
            400
          );
        }

        try {
          const detail = await store.getMonthlyBook(c.get('auth').userId, year, month);
          return c.json({ data: detail, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'BOOK_LOAD_ERROR',
                message: 'Could not open this monthly book right now.',
              },
            },
            500
          );
        }
      })
      // 3. Customize Monthly Book Spine, Title & Favorite Quote
      .put('/books/:year/:month', async (c) => {
        const year = Number(c.req.param('year'));
        const month = Number(c.req.param('month'));
        if (
          !Number.isInteger(year) ||
          year < 2000 ||
          year > 2100 ||
          !Number.isInteger(month) ||
          month < 1 ||
          month > 12
        ) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_BOOK_PERIOD',
                message: 'Choose a valid year and month (1–12).',
              },
            },
            400
          );
        }

        const rawBody = await readJsonBodySafe(c);
        const parsed = updateBookSchema.safeParse(rawBody ?? {});
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_BOOK_UPDATE',
                message: 'Please check your book title, spine style, or quote length.',
              },
            },
            400
          );
        }

        try {
          const book = await store.upsertMonthlyBook(
            c.get('auth').userId,
            year,
            month,
            parsed.data
          );
          return c.json({ data: { book }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'BOOK_SAVE_ERROR',
                message: 'Could not save your monthly book details.',
              },
            },
            500
          );
        }
      })
      // 4. Upsert Day Memory Card (Frame Style, Accent, Sticker, Caption, Favorite)
      .put('/days/:date', async (c) => {
        const memoryDate = String(c.req.param('date') || '');
        if (!DATE_RE.test(memoryDate)) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_MEMORY_DATE', message: 'Use YYYY-MM-DD date format.' },
            },
            400
          );
        }

        const rawBody = await readJsonBodySafe(c);
        const parsed = updateDaySchema.safeParse(rawBody ?? {});
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_DAY_UPDATE',
                message:
                  'Please keep captions under 280 characters and choose a valid frame style.',
              },
            },
            400
          );
        }

        try {
          const day = await store.upsertMemoryDay(c.get('auth').userId, memoryDate, parsed.data);
          return c.json({ data: { day }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'DAY_SAVE_ERROR',
                message: 'Could not save your day memory right now.',
              },
            },
            500
          );
        }
      })
      // 4b. Delete Day Memory (Removes Day Row, Attached Photos & Private Storage Objects)
      .delete('/days/:date', async (c) => {
        const memoryDate = String(c.req.param('date') || '');
        if (!DATE_RE.test(memoryDate)) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_MEMORY_DATE', message: 'Use YYYY-MM-DD date format.' },
            },
            400
          );
        }

        try {
          const deleted = await store.deleteMemoryDay(c.get('auth').userId, memoryDate);
          return c.json({ data: { deleted }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'DAY_DELETE_ERROR',
                message: 'Could not delete this day memory right now.',
              },
            },
            500
          );
        }
      })
      // 5. Request Signed Upload URL (Strictly Enforces R-47: <= 5 WebP photos/day, <= 500 KB)
      .post('/upload-url', async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = requestUploadUrlSchema.safeParse(rawBody ?? {});
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_UPLOAD_REQUEST',
                message: 'Photo upload requires WebP format, dimensions, and size under 500 KB.',
              },
            },
            400
          );
        }

        try {
          const userId = c.get('auth').userId;
          const existingCount = await store.countPhotosForDate(userId, parsed.data.memoryDate);
          const check = validateMemoryPhotoUpload({
            mimeType: parsed.data.mimeType,
            byteSize: parsed.data.byteSize,
            existingPhotosCount: existingCount,
            width: parsed.data.width,
            height: parsed.data.height,
          });

          if (!check.ok) {
            return c.json(
              {
                data: null,
                error: {
                  code: check.code ?? 'INVALID_PHOTO',
                  message: check.message ?? 'Invalid photo upload.',
                },
              },
              (check.status ?? 400) as 400 | 409 | 413 | 415
            );
          }

          const [yearStr, monthStr] = parsed.data.memoryDate.split('-');
          const photoId = crypto.randomUUID();
          const { storageKey, thumbKey } = buildMemoryStorageKeys(
            userId,
            Number(yearStr),
            Number(monthStr),
            photoId
          );
          const grant = await store.createSignedUploadUrls(storageKey, thumbKey);

          return c.json(
            {
              data: {
                photoId,
                storageKey,
                thumbKey,
                mode: grant.mode,
                uploadUrl: grant.uploadUrl,
                thumbUploadUrl: grant.thumbUploadUrl,
              },
              error: null,
            },
            201
          );
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'UPLOAD_URL_ERROR',
                message: 'Could not prepare a private photo upload link right now.',
              },
            },
            500
          );
        }
      })
      // 6. Commit Uploaded Photo Metadata (and validate magic bytes if sent directly in dev/test mode)
      .post('/photos', async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = commitPhotoSchema.safeParse(rawBody ?? {});
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_PHOTO_COMMIT',
                message: 'Photo details are incomplete or exceed the 500 KB WebP cap.',
              },
            },
            400
          );
        }

        const userId = c.get('auth').userId;
        const expectedPrefix = `${userId}/`;
        if (
          !parsed.data.storageKey.startsWith(expectedPrefix) ||
          !parsed.data.thumbKey.startsWith(expectedPrefix) ||
          parsed.data.storageKey.includes('..') ||
          parsed.data.thumbKey.includes('..')
        ) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_STORAGE_SCOPE',
                message: 'Storage path does not match your private account folder.',
              },
            },
            403
          );
        }

        let imageDataUrl: string | undefined;
        let thumbDataUrl: string | undefined;
        if (parsed.data.imageBase64) {
          const verified = parseBase64Webp(parsed.data.imageBase64);
          if (!verified) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'INVALID_WEBP_PAYLOAD',
                  message: 'Only valid WebP images under 500 KB are accepted.',
                },
              },
              400
            );
          }
          imageDataUrl = verified.dataUrl;
        }
        if (parsed.data.thumbBase64) {
          const verifiedThumb = parseBase64Webp(parsed.data.thumbBase64);
          if (!verifiedThumb) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'INVALID_WEBP_THUMBNAIL',
                  message: 'Thumbnail must be a valid WebP image.',
                },
              },
              400
            );
          }
          thumbDataUrl = verifiedThumb.dataUrl;
        }

        try {
          const existingCount = await store.countPhotosForDate(userId, parsed.data.memoryDate);
          const check = validateMemoryPhotoUpload({
            mimeType: 'image/webp',
            byteSize: parsed.data.byteSize,
            existingPhotosCount: existingCount,
            width: parsed.data.width,
            height: parsed.data.height,
          });
          if (!check.ok) {
            return c.json(
              {
                data: null,
                error: {
                  code: check.code ?? 'INVALID_PHOTO',
                  message: check.message ?? 'Invalid photo upload.',
                },
              },
              (check.status ?? 400) as 400 | 409 | 413 | 415
            );
          }

          const photo = await store.createMemoryPhoto(userId, {
            photoId: parsed.data.photoId,
            memoryDate: parsed.data.memoryDate,
            storageKey: parsed.data.storageKey,
            thumbKey: parsed.data.thumbKey,
            width: parsed.data.width,
            height: parsed.data.height,
            byteSize: parsed.data.byteSize,
            imageDataUrl,
            thumbDataUrl,
          });

          return c.json({ data: { photo }, error: null }, 201);
        } catch (err) {
          const code = (err as { code?: string })?.code;
          if (code === 'DAILY_PHOTO_LIMIT_REACHED') {
            return c.json(
              {
                data: null,
                error: {
                  code: 'DAILY_PHOTO_LIMIT_REACHED',
                  message: 'Each day holds up to 5 photos so your monthly book stays fast.',
                },
              },
              409
            );
          }
          return c.json(
            {
              data: null,
              error: { code: 'PHOTO_SAVE_ERROR', message: 'Could not save your photo right now.' },
            },
            500
          );
        }
      })
      // 7. Delete Photo (Removes DB row + Underlying Private Storage Objects)
      .delete('/photos/:id', async (c) => {
        try {
          const deleted = await store.deleteMemoryPhoto(
            c.get('auth').userId,
            String(c.req.param('id'))
          );
          if (!deleted) {
            return c.json(
              {
                data: null,
                error: { code: 'PHOTO_NOT_FOUND', message: 'Photo not found.' },
              },
              404
            );
          }
          return c.json({ data: { deleted: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'PHOTO_DELETE_ERROR',
                message: 'Could not remove that photo right now.',
              },
            },
            500
          );
        }
      })
  );
}
