/**
 * Library, Learning and Bucket list (ADR-064).
 *   /api/v1/library                    GET ?year=
 *   /api/v1/library/search             GET ?q= (Open Library and Hardcover, ADR-066)
 *   /api/v1/library/books              POST · PATCH|DELETE /:id · POST /:id/page
 *   /api/v1/library/books/:id/description   GET (Open Library, ADR-065)
 *   /api/v1/library/quotes             POST · DELETE /:id
 *   /api/v1/library/goal               PUT
 *   /api/v1/learning/courses           GET · POST · PATCH|DELETE /:id · POST /:id/modules · POST /:id/log
 *   /api/v1/learning/modules/:id       PATCH · DELETE
 *   /api/v1/bucket                     GET · POST · PATCH|DELETE /:id · photo upload-url, PUT, DELETE
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { getManilaDateString } from '@chestlist/domain/dates';
import { BOOK_GENRES, HARDCOVER_COVER_RE, MAX_BOOK_GENRES, MAX_REVIEW_LENGTH, WORK_KEY_RE, findSameBook, type BookGenre } from '@chestlist/domain/books';
import {
  BOOK_STATUSES,
  BUCKET_CATEGORIES,
  COURSE_STATUSES,
  MAX_PAGES,
  normalizeCourseUrl,
} from '@chestlist/domain/pursuits';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import {
  buildBucketPhotoKey,
  isOwnBucketPhotoKey,
  PursuitLinkNotFoundError,
  type PursuitsStore,
} from '../../services/pursuitsStore.ts';
import { BookSearchUnavailableError, type BookCatalog } from '../../services/bookSearch.ts';
import { createHonoAuthMiddleware, readJsonBodySafe, type HonoAuthEnv } from '../middleware.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const date = z.string().regex(DATE_RE);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : v === undefined ? undefined : null));

const bookSchema = z.object({
  title: z.string().trim().min(1).max(140),
  author: optText(100),
  totalPages: z.number().int().min(1).max(MAX_PAGES).nullable().optional(),
  status: z.enum(BOOK_STATUSES as [string, ...string[]]).optional(),
  startedOn: date.nullable().optional(),
  finishedOn: date.nullable().optional(),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  genres: z
    .array(z.enum(BOOK_GENRES as [BookGenre, ...BookGenre[]]))
    .max(MAX_BOOK_GENRES)
    .transform((g) => [...new Set(g)])
    .optional(),
  coverId: z.number().int().positive().max(2_147_483_647).nullable().optional(),
  workKey: z.string().regex(WORK_KEY_RE).nullable().optional(),
  hardcoverId: z.number().int().positive().max(2_147_483_647).nullable().optional(),
  coverUrl: z.string().regex(HARDCOVER_COVER_RE).nullable().optional(),
  review: optText(MAX_REVIEW_LENGTH),
});
const pageSchema = z.object({ page: z.number().int().min(0).max(MAX_PAGES), date: date.optional() });
const quoteSchema = z.object({
  bookId: z.string().uuid(),
  quote: z.string().trim().min(1).max(600),
  page: z.number().int().min(1).max(MAX_PAGES).nullable().optional(),
});
const goalSchema = z.object({
  year: z.number().int().min(2020).max(2100),
  targetBooks: z.number().int().min(1).max(365).nullable(),
});

const courseSchema = z.object({
  title: z.string().trim().min(1).max(140),
  platform: optText(60),
  url: z.string().trim().max(500).nullable().optional(),
  status: z.enum(COURSE_STATUSES as [string, ...string[]]).optional(),
  targetDate: date.nullable().optional(),
  modules: z.array(z.string().trim().min(1).max(140)).max(100).optional(),
});
const moduleSchema = z.object({ title: z.string().trim().min(1).max(140) });
const modulePatchSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  done: z.boolean().optional(),
});
const logSchema = z.object({ minutes: z.number().int().min(-1440).max(1440), date: date.optional() });

const bucketSchema = z.object({
  title: z.string().trim().min(1).max(140),
  category: z.enum(BUCKET_CATEGORIES as [string, ...string[]]).optional(),
  targetYear: z.number().int().min(2020).max(2100).nullable().optional(),
  costCentavos: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
  savingsGoalId: z.string().uuid().nullable().optional(),
  done: z.boolean().optional(),
  doneOn: date.nullable().optional(),
  note: optText(500),
});
const PHOTO_MAX_BYTES = 524_288;
const photoUploadSchema = z.object({
  mimeType: z.literal('image/webp'),
  byteSize: z.number().int().positive().max(PHOTO_MAX_BYTES),
});
const photoCommitSchema = z.object({
  storageKey: z.string().min(10).max(200),
  imageBase64: z.string().startsWith('data:image/webp;base64,').max(700_000).optional(),
});

type Ctx = Context<HonoAuthEnv>;
const fail = (c: Ctx, status: 400 | 403 | 404 | 409 | 500 | 503, code: string, message: string) =>
  c.json({ data: null, error: { code, message } }, status);

async function parse<T extends z.ZodTypeAny>(c: Ctx, schema: T): Promise<z.infer<T> | null> {
  const r = schema.safeParse(await readJsonBodySafe(c));
  return r.success ? r.data : null;
}

export function createHonoPursuitsRouter(options: {
  store: PursuitsStore;
  verifyToken: TokenVerifier;
  bookCatalog: BookCatalog;
}) {
  const { store } = options;
  const auth = createHonoAuthMiddleware(options.verifyToken);
  const uid = (c: Ctx) => c.get('auth').userId;
  const pid = (c: Ctx) => c.req.param('id') ?? '';

  /** Runs a handler and turns unexpected errors into a friendly 500 (or 400 for a bad link). */
  const safely =
    (message: string, fn: (c: Ctx) => Promise<Response>) =>
    async (c: Ctx): Promise<Response> => {
      try {
        return await fn(c);
      } catch (err) {
        if (err instanceof PursuitLinkNotFoundError) return fail(c, 400, 'INVALID_LINK', err.message);
        return fail(c, 500, 'PURSUITS_ERROR', message);
      }
    };

  return (
    new Hono<HonoAuthEnv>()
      // ---------------- Library ----------------
      .get(
        '/library',
        auth,
        safely('Could not load your library.', async (c) => {
          const y = Number(c.req.query('year'));
          const year = Number.isInteger(y) && y >= 2020 && y <= 2100 ? y : Number(getManilaDateString().slice(0, 4));
          return c.json({ data: await store.getLibrary(uid(c), year), error: null }, 200);
        })
      )
      .get(
        '/library/search',
        auth,
        safely('Could not search for books.', async (c) => {
          const q = (c.req.query('q') ?? '').trim();
          if (q.length < 2 || q.length > 100) return fail(c, 400, 'INVALID_QUERY', 'Type at least 2 letters.');
          try {
            return c.json({ data: { results: await options.bookCatalog.search(q) }, error: null }, 200);
          } catch (err) {
            if (err instanceof BookSearchUnavailableError) return fail(c, 503, 'BOOK_SEARCH_UNAVAILABLE', err.message);
            throw err;
          }
        })
      )
      .post(
        '/library/books',
        auth,
        safely('Could not add the book.', async (c) => {
          const b = await parse(c, bookSchema);
          if (!b) return fail(c, 400, 'INVALID_BOOK', 'Please give the book a title.');
          const status = (b.status ?? 'reading') as never;
          const book = await store.createBook(uid(c), {
            title: b.title,
            author: b.author ?? null,
            totalPages: b.totalPages ?? null,
            status,
            startedOn: b.startedOn ?? (b.status === 'want' ? null : getManilaDateString()),
            finishedOn: b.finishedOn ?? null,
            rating: b.rating ?? null,
            genres: b.genres ?? [],
            coverId: b.coverId ?? null,
            workKey: b.workKey ?? null,
            hardcoverId: b.hardcoverId ?? null,
            coverUrl: b.coverUrl ?? null,
            review: b.review ?? null,
          });
          return c.json({ data: { book }, error: null }, 201);
        })
      )
      .patch(
        '/library/books/:id',
        auth,
        safely('Could not update the book.', async (c) => {
          const b = await parse(c, bookSchema.partial());
          if (!b) return fail(c, 400, 'INVALID_BOOK', 'Invalid book update.');
          const patch = { ...b } as Parameters<PursuitsStore['updateBook']>[2];
          if (b.status === 'finished' && b.finishedOn === undefined) patch.finishedOn = getManilaDateString();
          const book = await store.updateBook(uid(c), pid(c), patch);
          return book ? c.json({ data: { book }, error: null }, 200) : fail(c, 404, 'NOT_FOUND', 'That book was not found.');
        })
      )
      .delete(
        '/library/books/:id',
        auth,
        safely('Could not remove the book.', async (c) =>
          (await store.deleteBook(uid(c), pid(c)))
            ? c.json({ data: { deleted: true }, error: null }, 200)
            : fail(c, 404, 'NOT_FOUND', 'That book was not found.')
        )
      )
      .get(
        '/library/books/:id/description',
        auth,
        safely('Could not load the description.', async (c) => {
          const book = await store.getBook(uid(c), pid(c));
          if (!book) return fail(c, 404, 'NOT_FOUND', 'That book was not found.');
          try {
            let { workKey } = book;
            if (!workKey && book.coverId) {
              // Picked from the search before work keys were saved: look it up once and remember it.
              const found = await options.bookCatalog.search([book.title, book.author].filter(Boolean).join(' ').slice(0, 100));
              const match =
                found.find((f) => f.coverId === book.coverId) ??
                found.find((f) => f.author && findSameBook([book], f.title, f.author));
              if (match && WORK_KEY_RE.test(match.key)) {
                workKey = match.key;
                await store.updateBook(uid(c), book.id, { workKey });
              }
            }
            const about = await options.bookCatalog.describe({ workKey, hardcoverId: book.hardcoverId });
            return c.json({ data: { description: about?.text ?? null, source: about?.source ?? null }, error: null }, 200);
          } catch (err) {
            if (err instanceof BookSearchUnavailableError)
              return fail(c, 503, 'BOOK_SEARCH_UNAVAILABLE', 'The description could not be loaded right now.');
            throw err;
          }
        })
      )
      .post(
        '/library/books/:id/page',
        auth,
        safely('Could not save your page.', async (c) => {
          const p = await parse(c, pageSchema);
          if (!p) return fail(c, 400, 'INVALID_PAGE', 'Please enter a page number.');
          const book = await store.setBookPage(uid(c), pid(c), p.page, p.date ?? getManilaDateString());
          return book ? c.json({ data: { book }, error: null }, 200) : fail(c, 404, 'NOT_FOUND', 'That book was not found.');
        })
      )
      .post(
        '/library/quotes',
        auth,
        safely('Could not save the quote.', async (c) => {
          const q = await parse(c, quoteSchema);
          if (!q) return fail(c, 400, 'INVALID_QUOTE', 'Please type the quote.');
          const quote = await store.addQuote(uid(c), q.bookId, q.quote, q.page ?? null);
          return quote ? c.json({ data: { quote }, error: null }, 201) : fail(c, 404, 'NOT_FOUND', 'That book was not found.');
        })
      )
      .delete(
        '/library/quotes/:id',
        auth,
        safely('Could not remove the quote.', async (c) =>
          (await store.deleteQuote(uid(c), pid(c)))
            ? c.json({ data: { deleted: true }, error: null }, 200)
            : fail(c, 404, 'NOT_FOUND', 'That quote was not found.')
        )
      )
      .put(
        '/library/goal',
        auth,
        safely('Could not save your reading goal.', async (c) => {
          const g = await parse(c, goalSchema);
          if (!g) return fail(c, 400, 'INVALID_GOAL', 'Choose between 1 and 365 books.');
          await store.setReadingGoal(uid(c), g.year, g.targetBooks);
          return c.json({ data: { year: g.year, goalBooks: g.targetBooks }, error: null }, 200);
        })
      )
      // ---------------- Learning ----------------
      .get(
        '/learning/courses',
        auth,
        safely('Could not load your courses.', async (c) =>
          c.json({ data: { courses: await store.listCourses(uid(c), getManilaDateString()) }, error: null }, 200)
        )
      )
      .post(
        '/learning/courses',
        auth,
        safely('Could not add the course.', async (c) => {
          const b = await parse(c, courseSchema);
          if (!b) return fail(c, 400, 'INVALID_COURSE', 'Please give the course a name.');
          const url = normalizeCourseUrl(b.url);
          if (b.url && !url) return fail(c, 400, 'INVALID_URL', 'Use a link that starts with https://');
          const course = await store.createCourse(
            uid(c),
            {
              title: b.title,
              platform: b.platform ?? null,
              url,
              status: (b.status ?? 'in_progress') as never,
              targetDate: b.targetDate ?? null,
            },
            b.modules ?? []
          );
          return c.json({ data: { course }, error: null }, 201);
        })
      )
      .patch(
        '/learning/courses/:id',
        auth,
        safely('Could not update the course.', async (c) => {
          const b = await parse(c, courseSchema.omit({ modules: true }).partial());
          if (!b) return fail(c, 400, 'INVALID_COURSE', 'Invalid course update.');
          const patch = { ...b } as Parameters<PursuitsStore['updateCourse']>[2];
          if (b.url !== undefined) {
            const url = normalizeCourseUrl(b.url);
            if (b.url && !url) return fail(c, 400, 'INVALID_URL', 'Use a link that starts with https://');
            patch.url = url;
          }
          return (await store.updateCourse(uid(c), pid(c), patch))
            ? c.json({ data: { updated: true }, error: null }, 200)
            : fail(c, 404, 'NOT_FOUND', 'That course was not found.');
        })
      )
      .delete(
        '/learning/courses/:id',
        auth,
        safely('Could not remove the course.', async (c) =>
          (await store.deleteCourse(uid(c), pid(c)))
            ? c.json({ data: { deleted: true }, error: null }, 200)
            : fail(c, 404, 'NOT_FOUND', 'That course was not found.')
        )
      )
      .post(
        '/learning/courses/:id/modules',
        auth,
        safely('Could not add the module.', async (c) => {
          const b = await parse(c, moduleSchema);
          if (!b) return fail(c, 400, 'INVALID_MODULE', 'Please name the module.');
          return (await store.addModule(uid(c), pid(c), b.title))
            ? c.json({ data: { added: true }, error: null }, 201)
            : fail(c, 404, 'NOT_FOUND', 'That course was not found.');
        })
      )
      .post(
        '/learning/courses/:id/log',
        auth,
        safely('Could not log your study time.', async (c) => {
          const b = await parse(c, logSchema);
          if (!b || b.minutes === 0) return fail(c, 400, 'INVALID_LOG', 'Enter the minutes you studied.');
          return (await store.logLearning(uid(c), pid(c), b.date ?? getManilaDateString(), b.minutes))
            ? c.json({ data: { logged: true }, error: null }, 200)
            : fail(c, 404, 'NOT_FOUND', 'That course was not found.');
        })
      )
      .patch(
        '/learning/modules/:id',
        auth,
        safely('Could not update the module.', async (c) => {
          const b = await parse(c, modulePatchSchema);
          if (!b) return fail(c, 400, 'INVALID_MODULE', 'Invalid module update.');
          return (await store.updateModule(uid(c), pid(c), b, getManilaDateString()))
            ? c.json({ data: { updated: true }, error: null }, 200)
            : fail(c, 404, 'NOT_FOUND', 'That module was not found.');
        })
      )
      .delete(
        '/learning/modules/:id',
        auth,
        safely('Could not remove the module.', async (c) =>
          (await store.deleteModule(uid(c), pid(c)))
            ? c.json({ data: { deleted: true }, error: null }, 200)
            : fail(c, 404, 'NOT_FOUND', 'That module was not found.')
        )
      )
      // ---------------- Bucket list ----------------
      .get(
        '/bucket',
        auth,
        safely('Could not load your bucket list.', async (c) =>
          c.json({ data: { items: await store.listBucket(uid(c)) }, error: null }, 200)
        )
      )
      .post(
        '/bucket',
        auth,
        safely('Could not add it to your bucket list.', async (c) => {
          const b = await parse(c, bucketSchema);
          if (!b) return fail(c, 400, 'INVALID_BUCKET_ITEM', 'Please name your bucket list item.');
          const done = b.done ?? false;
          const item = await store.createBucketItem(uid(c), {
            title: b.title,
            category: (b.category ?? 'experience') as never,
            targetYear: b.targetYear ?? null,
            costCentavos: b.costCentavos ?? null,
            savingsGoalId: b.savingsGoalId ?? null,
            done,
            doneOn: done ? (b.doneOn ?? getManilaDateString()) : null,
            note: b.note ?? null,
          });
          return c.json({ data: { item }, error: null }, 201);
        })
      )
      .patch(
        '/bucket/:id',
        auth,
        safely('Could not update it.', async (c) => {
          const b = await parse(c, bucketSchema.partial());
          if (!b) return fail(c, 400, 'INVALID_BUCKET_ITEM', 'Invalid update.');
          const patch = { ...b } as Parameters<PursuitsStore['updateBucketItem']>[2];
          if (b.done === true && b.doneOn === undefined) patch.doneOn = getManilaDateString();
          if (b.done === false) patch.doneOn = null;
          const item = await store.updateBucketItem(uid(c), pid(c), patch);
          return item ? c.json({ data: { item }, error: null }, 200) : fail(c, 404, 'NOT_FOUND', 'That item was not found.');
        })
      )
      .delete(
        '/bucket/:id',
        auth,
        safely('Could not remove it.', async (c) =>
          (await store.deleteBucketItem(uid(c), pid(c)))
            ? c.json({ data: { deleted: true }, error: null }, 200)
            : fail(c, 404, 'NOT_FOUND', 'That item was not found.')
        )
      )
      .post(
        '/bucket/:id/photo/upload-url',
        auth,
        safely('Could not start the upload. Try again.', async (c) => {
          const b = await parse(c, photoUploadSchema);
          if (!b) return fail(c, 400, 'INVALID_PHOTO', 'Use a WebP photo under 500 KB.');
          const storageKey = buildBucketPhotoKey(uid(c), pid(c), crypto.randomUUID());
          const grant = await store.createBucketPhotoUpload(storageKey);
          return c.json({ data: { storageKey, ...grant }, error: null }, 201);
        })
      )
      .put(
        '/bucket/:id/photo',
        auth,
        safely('Could not save the photo.', async (c) => {
          const b = await parse(c, photoCommitSchema);
          if (!b) return fail(c, 400, 'INVALID_PHOTO', 'The photo details are incomplete.');
          const id = pid(c);
          if (!isOwnBucketPhotoKey(uid(c), id, b.storageKey)) {
            return fail(c, 403, 'INVALID_STORAGE_SCOPE', 'Storage path does not match your private account folder.');
          }
          try {
            const item = await store.setBucketPhoto(uid(c), id, b.storageKey, b.imageBase64);
            return item ? c.json({ data: { item }, error: null }, 200) : fail(c, 404, 'NOT_FOUND', 'That item was not found.');
          } catch (err) {
            if ((err as { code?: string }).code === 'PHOTO_MISSING') {
              return fail(c, 409, 'PHOTO_MISSING', 'The upload did not finish. Please try again.');
            }
            throw err;
          }
        })
      )
      .delete(
        '/bucket/:id/photo',
        auth,
        safely('Could not remove the photo.', async (c) => {
          const item = await store.setBucketPhoto(uid(c), pid(c), null);
          return item ? c.json({ data: { item }, error: null }, 200) : fail(c, 404, 'NOT_FOUND', 'That item was not found.');
        })
      )
  );
}
