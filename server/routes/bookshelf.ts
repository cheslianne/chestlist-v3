import crypto from 'node:crypto';
import express, { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/authJwt.ts';
import type { BookshelfStore } from '../services/bookshelfStore.ts';
import {
  buildMemoryStorageKeys,
  hasWebpMagicBytes,
  MAX_BOOK_QUOTE_LENGTH,
  MAX_BOOK_TITLE_LENGTH,
  MAX_MEMORY_CAPTION_LENGTH,
  MAX_MEMORY_PHOTO_BYTES,
  validateMemoryPhotoUpload,
} from '../../src/domain/bookshelf.ts';
import { getManilaDateString } from '../../src/domain/dates.ts';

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

export function createBookshelfRouter(options: {
  store: BookshelfStore;
  authJwt: RequestHandler;
}): Router {
  const { store, authJwt } = options;
  const router = Router();

  // 1. Shelf of Years (Unlocked — strictly user-scoped via JWT, NO Diary PIN)
  router.get('/years', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const defaultYear = Number(getManilaDateString().slice(0, 4));
      const rawYear = Number(req.query.year) || defaultYear;
      const year = Math.max(2000, Math.min(2100, Math.floor(rawYear)));
      const shelf = await store.listShelfForYear(req.authUser!.id, year);
      res.json({ data: shelf, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'BOOKSHELF_YEARS_ERROR',
          message: 'Could not load your bookshelf right now.',
        },
      });
    }
  });

  // 2. Get Monthly Book + Calendar Days + 1-hour Signed Photo URLs
  router.get('/books/:year/:month', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const year = Number(req.params.year);
    const month = Number(req.params.month);
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_BOOK_PERIOD', message: 'Choose a valid year and month (1–12).' },
      });
      return;
    }

    try {
      const detail = await store.getMonthlyBook(req.authUser!.id, year, month);
      res.json({ data: detail, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'BOOK_LOAD_ERROR', message: 'Could not open this monthly book right now.' },
      });
    }
  });

  // 3. Customize Monthly Book Spine, Title & Favorite Quote
  router.put('/books/:year/:month', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const year = Number(req.params.year);
    const month = Number(req.params.month);
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_BOOK_PERIOD', message: 'Choose a valid year and month (1–12).' },
      });
      return;
    }

    const parsed = updateBookSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: {
          code: 'INVALID_BOOK_UPDATE',
          message: 'Please check your book title, spine style, or quote length.',
        },
      });
      return;
    }

    try {
      const book = await store.upsertMonthlyBook(req.authUser!.id, year, month, parsed.data);
      res.json({ data: { book }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'BOOK_SAVE_ERROR', message: 'Could not save your monthly book details.' },
      });
    }
  });

  // 4. Upsert Day Memory Card (Frame Style, Accent, Sticker, Caption, Favorite)
  router.put('/days/:date', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const memoryDate = String(req.params.date || '');
    if (!DATE_RE.test(memoryDate)) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_MEMORY_DATE', message: 'Use YYYY-MM-DD date format.' },
      });
      return;
    }

    const parsed = updateDaySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: {
          code: 'INVALID_DAY_UPDATE',
          message: 'Please keep captions under 280 characters and choose a valid frame style.',
        },
      });
      return;
    }

    try {
      const day = await store.upsertMemoryDay(req.authUser!.id, memoryDate, parsed.data);
      res.json({ data: { day }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'DAY_SAVE_ERROR', message: 'Could not save your day memory right now.' },
      });
    }
  });

  // 4b. Delete Day Memory (Removes Day Row, Attached Photos & Private Storage Objects)
  router.delete('/days/:date', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const memoryDate = String(req.params.date || '');
    if (!DATE_RE.test(memoryDate)) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_MEMORY_DATE', message: 'Use YYYY-MM-DD date format.' },
      });
      return;
    }

    try {
      const deleted = await store.deleteMemoryDay(req.authUser!.id, memoryDate);
      res.json({ data: { deleted }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'DAY_DELETE_ERROR', message: 'Could not delete this day memory right now.' },
      });
    }
  });

  // 5. Request Signed Upload URL (Strictly Enforces R-47: <= 5 WebP photos/day, <= 500 KB)
  router.post('/upload-url', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = requestUploadUrlSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: {
          code: 'INVALID_UPLOAD_REQUEST',
          message: 'Photo upload requires WebP format, dimensions, and size under 500 KB.',
        },
      });
      return;
    }

    try {
      const userId = req.authUser!.id;
      const existingCount = await store.countPhotosForDate(userId, parsed.data.memoryDate);
      const check = validateMemoryPhotoUpload({
        mimeType: parsed.data.mimeType,
        byteSize: parsed.data.byteSize,
        existingPhotosCount: existingCount,
        width: parsed.data.width,
        height: parsed.data.height,
      });

      if (!check.ok) {
        res.status(check.status ?? 400).json({
          data: null,
          error: {
            code: check.code ?? 'INVALID_PHOTO',
            message: check.message ?? 'Invalid photo upload.',
          },
        });
        return;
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

      res.status(201).json({
        data: {
          photoId,
          storageKey,
          thumbKey,
          mode: grant.mode,
          uploadUrl: grant.uploadUrl,
          thumbUploadUrl: grant.thumbUploadUrl,
        },
        error: null,
      });
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'UPLOAD_URL_ERROR',
          message: 'Could not prepare a private photo upload link right now.',
        },
      });
    }
  });

  // 6. Commit Uploaded Photo Metadata (and validate magic bytes if sent directly in dev/test mode)
  router.post(
    '/photos',
    authJwt, // verify the session before buffering a large body
    express.json({ limit: '1.5mb' }),
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = commitPhotoSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          data: null,
          error: {
            code: 'INVALID_PHOTO_COMMIT',
            message: 'Photo details are incomplete or exceed the 500 KB WebP cap.',
          },
        });
        return;
      }

      const userId = req.authUser!.id;
      const expectedPrefix = `${userId}/`;
      if (
        !parsed.data.storageKey.startsWith(expectedPrefix) ||
        !parsed.data.thumbKey.startsWith(expectedPrefix) ||
        parsed.data.storageKey.includes('..') ||
        parsed.data.thumbKey.includes('..')
      ) {
        res.status(403).json({
          data: null,
          error: {
            code: 'INVALID_STORAGE_SCOPE',
            message: 'Storage path does not match your private account folder.',
          },
        });
        return;
      }

      let imageDataUrl: string | undefined;
      let thumbDataUrl: string | undefined;
      if (parsed.data.imageBase64) {
        const verified = parseBase64Webp(parsed.data.imageBase64);
        if (!verified) {
          res.status(400).json({
            data: null,
            error: {
              code: 'INVALID_WEBP_PAYLOAD',
              message: 'Only valid WebP images under 500 KB are accepted.',
            },
          });
          return;
        }
        imageDataUrl = verified.dataUrl;
      }
      if (parsed.data.thumbBase64) {
        const verifiedThumb = parseBase64Webp(parsed.data.thumbBase64);
        if (!verifiedThumb) {
          res.status(400).json({
            data: null,
            error: {
              code: 'INVALID_WEBP_THUMBNAIL',
              message: 'Thumbnail must be a valid WebP image.',
            },
          });
          return;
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
          res.status(check.status ?? 400).json({
            data: null,
            error: {
              code: check.code ?? 'INVALID_PHOTO',
              message: check.message ?? 'Invalid photo upload.',
            },
          });
          return;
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

        res.status(201).json({ data: { photo }, error: null });
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code === 'DAILY_PHOTO_LIMIT_REACHED') {
          res.status(409).json({
            data: null,
            error: {
              code: 'DAILY_PHOTO_LIMIT_REACHED',
              message: 'Each day holds up to 5 photos so your monthly book stays fast.',
            },
          });
          return;
        }
        res.status(500).json({
          data: null,
          error: { code: 'PHOTO_SAVE_ERROR', message: 'Could not save your photo right now.' },
        });
      }
    }
  );

  // 7. Delete Photo (Removes DB row + Underlying Private Storage Objects)
  router.delete('/photos/:id', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const deleted = await store.deleteMemoryPhoto(req.authUser!.id, String(req.params.id));
      if (!deleted) {
        res.status(404).json({
          data: null,
          error: { code: 'PHOTO_NOT_FOUND', message: 'Photo not found.' },
        });
        return;
      }
      res.json({ data: { deleted: true }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: { code: 'PHOTO_DELETE_ERROR', message: 'Could not remove that photo right now.' },
      });
    }
  });

  return router;
}
