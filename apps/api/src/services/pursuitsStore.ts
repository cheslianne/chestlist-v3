/**
 * Library, Learning and Bucket list store (ADR-064). Supabase with the service role,
 * always filtered by user_id (owner-only RLS is the second wall), plus an in-memory twin
 * for tests and local demo.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ServerConfig } from '../config.ts';
import type { BookGenre } from '@chestlist/domain/books';
import {
  clampPage,
  type Book,
  type BookQuote,
  type BookStatus,
  type BucketCategory,
  type BucketItem,
  type Course,
  type CourseModule,
  type CourseStatus,
  type LibraryPayload,
  type ReadingLog,
} from '@chestlist/domain/pursuits';

const PHOTO_BUCKET = 'memories';
const SIGNED_URL_TTL_SECONDS = 3600;

/** `<userId>/bucket/<itemId>-<uuid>.webp` — the only shape a bucket photo key may take. */
export function buildBucketPhotoKey(userId: string, itemId: string, id: string): string {
  return `${userId}/bucket/${itemId}-${id}.webp`;
}
export function isOwnBucketPhotoKey(userId: string, itemId: string, key: string): boolean {
  return (
    key.startsWith(`${userId}/bucket/${itemId}-`) &&
    key.endsWith('.webp') &&
    !key.includes('..') &&
    key.split('/').length === 3
  );
}

/** Thrown when a link points at something that isn't the user's (a savings goal). */
export class PursuitLinkNotFoundError extends Error {
  constructor() {
    super('That savings jar was not found.');
    this.name = 'PursuitLinkNotFoundError';
  }
}

export interface BookInput {
  title: string;
  author: string | null;
  totalPages: number | null;
  status: BookStatus;
  startedOn: string | null;
  finishedOn: string | null;
  rating: number | null;
  genres: BookGenre[];
  coverId: number | null;
  workKey: string | null;
  hardcoverId: number | null;
  coverUrl: string | null;
  review: string | null;
}
export interface CourseInput {
  title: string;
  platform: string | null;
  url: string | null;
  status: CourseStatus;
  targetDate: string | null;
}
export interface BucketInput {
  title: string;
  category: BucketCategory;
  targetYear: number | null;
  costCentavos: number | null;
  savingsGoalId: string | null;
  done: boolean;
  doneOn: string | null;
  note: string | null;
}

export interface PursuitsStore {
  getLibrary(userId: string, year: number): Promise<LibraryPayload>;
  createBook(userId: string, input: BookInput): Promise<Book>;
  getBook(userId: string, id: string): Promise<Book | null>;
  updateBook(userId: string, id: string, patch: Partial<BookInput>): Promise<Book | null>;
  deleteBook(userId: string, id: string): Promise<boolean>;
  /** Moves the bookmark and adds the pages gained (or takes back pages lost) to that day's log. */
  setBookPage(userId: string, id: string, page: number, date: string): Promise<Book | null>;
  addQuote(userId: string, bookId: string, quote: string, page: number | null): Promise<BookQuote | null>;
  deleteQuote(userId: string, id: string): Promise<boolean>;
  setReadingGoal(userId: string, year: number, targetBooks: number | null): Promise<void>;

  listCourses(userId: string, today: string): Promise<Course[]>;
  createCourse(userId: string, input: CourseInput, modules: string[]): Promise<Course>;
  updateCourse(userId: string, id: string, patch: Partial<CourseInput>): Promise<boolean>;
  deleteCourse(userId: string, id: string): Promise<boolean>;
  addModule(userId: string, courseId: string, title: string): Promise<boolean>;
  updateModule(
    userId: string,
    id: string,
    patch: { title?: string; done?: boolean },
    today: string
  ): Promise<boolean>;
  deleteModule(userId: string, id: string): Promise<boolean>;
  /** Adds minutes to that day's study log for the course. */
  logLearning(userId: string, courseId: string, date: string, minutes: number): Promise<boolean>;

  listBucket(userId: string): Promise<BucketItem[]>;
  createBucketItem(userId: string, input: BucketInput): Promise<BucketItem>;
  updateBucketItem(userId: string, id: string, patch: Partial<BucketInput>): Promise<BucketItem | null>;
  deleteBucketItem(userId: string, id: string): Promise<boolean>;
  createBucketPhotoUpload(storageKey: string): Promise<{ mode: 'signed_url' | 'direct'; uploadUrl: string | null }>;
  setBucketPhoto(
    userId: string,
    id: string,
    storageKey: string | null,
    imageBase64?: string
  ): Promise<BucketItem | null>;
}

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

function withCourseLogs(
  course: Omit<Course, 'minutesLogged' | 'minutesThisWeek' | 'lastLoggedOn'>,
  logs: { courseId: string; date: string; minutes: number }[],
  today: string
): Course {
  const weekStart = addDays(today, -6);
  let total = 0;
  let week = 0;
  let last: string | null = null;
  for (const l of logs) {
    if (l.courseId !== course.id || l.minutes <= 0) continue;
    total += l.minutes;
    if (l.date >= weekStart && l.date <= today) week += l.minutes;
    if (!last || l.date > last) last = l.date;
  }
  return { ...course, minutesLogged: total, minutesThisWeek: week, lastLoggedOn: last };
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (v == null ? null : String(v));
const num = (v: unknown) => (v == null ? null : Number(v));

export class SupabasePursuitsStore implements PursuitsStore {
  private readonly admin: SupabaseClient;

  constructor(config: ServerConfig) {
    this.admin = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }

  private mapBook(r: Row): Book {
    return {
      id: String(r.id),
      title: String(r.title),
      author: str(r.author),
      totalPages: num(r.total_pages),
      currentPage: Number(r.current_page ?? 0),
      status: r.status as BookStatus,
      startedOn: str(r.started_on),
      finishedOn: str(r.finished_on),
      rating: num(r.rating),
      genres: (r.genres as BookGenre[] | null) ?? [],
      coverId: num(r.cover_id),
      workKey: str(r.work_key),
      hardcoverId: num(r.hardcover_id),
      coverUrl: str(r.cover_url),
      review: str(r.review),
      createdAt: String(r.created_at),
    };
  }

  private bookRow(p: Partial<BookInput>): Row {
    const row: Row = {};
    if (p.title !== undefined) row.title = p.title;
    if (p.author !== undefined) row.author = p.author;
    if (p.totalPages !== undefined) row.total_pages = p.totalPages;
    if (p.status !== undefined) row.status = p.status;
    if (p.startedOn !== undefined) row.started_on = p.startedOn;
    if (p.finishedOn !== undefined) row.finished_on = p.finishedOn;
    if (p.rating !== undefined) row.rating = p.rating;
    if (p.genres !== undefined) row.genres = p.genres;
    if (p.coverId !== undefined) row.cover_id = p.coverId;
    if (p.workKey !== undefined) row.work_key = p.workKey;
    if (p.hardcoverId !== undefined) row.hardcover_id = p.hardcoverId;
    if (p.coverUrl !== undefined) row.cover_url = p.coverUrl;
    if (p.review !== undefined) row.review = p.review;
    return row;
  }

  async getLibrary(userId: string, year: number): Promise<LibraryPayload> {
    const [books, quotes, logs, goal] = await Promise.all([
      this.admin.from('books').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      this.admin
        .from('book_quotes')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(200),
      this.admin
        .from('reading_logs')
        .select('book_id, log_date, pages')
        .eq('user_id', userId)
        .gte('log_date', `${year}-01-01`)
        .lte('log_date', `${year}-12-31`),
      this.admin
        .from('reading_goals')
        .select('target_books')
        .eq('user_id', userId)
        .eq('year', year)
        .maybeSingle(),
    ]);
    for (const r of [books, quotes, logs, goal]) if (r.error) throw r.error;
    return {
      year,
      books: (books.data ?? []).map((r) => this.mapBook(r as Row)),
      quotes: (quotes.data ?? []).map((r: Row) => ({
        id: String(r.id),
        bookId: String(r.book_id),
        quote: String(r.quote),
        page: num(r.page),
        createdAt: String(r.created_at),
      })),
      logs: (logs.data ?? []).map((r: Row) => ({
        bookId: String(r.book_id),
        date: String(r.log_date),
        pages: Number(r.pages),
      })),
      goalBooks: goal.data ? Number((goal.data as Row).target_books) : null,
    };
  }

  async createBook(userId: string, input: BookInput): Promise<Book> {
    const { data, error } = await this.admin
      .from('books')
      .insert({ user_id: userId, ...this.bookRow(input) })
      .select('*')
      .single();
    if (error) throw error;
    return this.mapBook(data as Row);
  }

  async getBook(userId: string, id: string): Promise<Book | null> {
    const { data, error } = await this.admin.from('books').select('*').eq('user_id', userId).eq('id', id).maybeSingle();
    if (error) throw error;
    return data ? this.mapBook(data as Row) : null;
  }

  async updateBook(userId: string, id: string, patch: Partial<BookInput>): Promise<Book | null> {
    const { data, error } = await this.admin
      .from('books')
      .update({ ...this.bookRow(patch), updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? this.mapBook(data as Row) : null;
  }

  async deleteBook(userId: string, id: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('books')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async setBookPage(userId: string, id: string, page: number, date: string): Promise<Book | null> {
    const { data: prev, error: prevErr } = await this.admin
      .from('books')
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (prevErr) throw prevErr;
    if (!prev) return null;
    const book = this.mapBook(prev as Row);
    const next = clampPage(page, book.totalPages);
    const delta = next - book.currentPage;

    if (delta !== 0) {
      const { data: log } = await this.admin
        .from('reading_logs')
        .select('pages')
        .eq('book_id', id)
        .eq('log_date', date)
        .eq('user_id', userId)
        .maybeSingle();
      const pages = Math.max(0, Number((log as Row | null)?.pages ?? 0) + delta);
      const { error: logErr } = await this.admin
        .from('reading_logs')
        .upsert(
          { user_id: userId, book_id: id, log_date: date, pages },
          { onConflict: 'book_id,log_date' }
        );
      if (logErr) throw logErr;
    }

    const finished = book.totalPages != null && next >= book.totalPages;
    const patch: Row = { current_page: next, updated_at: new Date().toISOString() };
    if (finished && book.status !== 'finished') {
      patch.status = 'finished';
      patch.finished_on = date;
    } else if (!finished && book.status === 'want' && next > 0) {
      patch.status = 'reading';
      patch.started_on = book.startedOn ?? date;
    }
    const { data, error } = await this.admin
      .from('books')
      .update(patch)
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? this.mapBook(data as Row) : null;
  }

  async addQuote(userId: string, bookId: string, quote: string, page: number | null) {
    const { data: owned } = await this.admin
      .from('books')
      .select('id')
      .eq('id', bookId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!owned) return null;
    const { data, error } = await this.admin
      .from('book_quotes')
      .insert({ user_id: userId, book_id: bookId, quote, page })
      .select('*')
      .single();
    if (error) throw error;
    const r = data as Row;
    return {
      id: String(r.id),
      bookId,
      quote: String(r.quote),
      page: num(r.page),
      createdAt: String(r.created_at),
    };
  }

  async deleteQuote(userId: string, id: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('book_quotes')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async setReadingGoal(userId: string, year: number, targetBooks: number | null): Promise<void> {
    if (targetBooks == null) {
      const { error } = await this.admin
        .from('reading_goals')
        .delete()
        .eq('user_id', userId)
        .eq('year', year);
      if (error) throw error;
      return;
    }
    const { error } = await this.admin
      .from('reading_goals')
      .upsert({ user_id: userId, year, target_books: targetBooks }, { onConflict: 'user_id,year' });
    if (error) throw error;
  }

  async listCourses(userId: string, today: string): Promise<Course[]> {
    const [courses, modules, logs] = await Promise.all([
      this.admin.from('courses').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      this.admin
        .from('course_modules')
        .select('*')
        .eq('user_id', userId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      this.admin.from('learning_logs').select('course_id, log_date, minutes').eq('user_id', userId),
    ]);
    for (const r of [courses, modules, logs]) if (r.error) throw r.error;
    const mods: CourseModule[] = (modules.data ?? []).map((r: Row) => ({
      id: String(r.id),
      courseId: String(r.course_id),
      title: String(r.title),
      done: Boolean(r.done),
      doneOn: str(r.done_on),
      sortOrder: Number(r.sort_order ?? 0),
    }));
    const logRows = (logs.data ?? []).map((r: Row) => ({
      courseId: String(r.course_id),
      date: String(r.log_date),
      minutes: Number(r.minutes),
    }));
    return (courses.data ?? []).map((r: Row) =>
      withCourseLogs(
        {
          id: String(r.id),
          title: String(r.title),
          platform: str(r.platform),
          url: str(r.url),
          status: r.status as CourseStatus,
          targetDate: str(r.target_date),
          createdAt: String(r.created_at),
          modules: mods.filter((m) => m.courseId === String(r.id)),
        },
        logRows,
        today
      )
    );
  }

  private courseRow(p: Partial<CourseInput>): Row {
    const row: Row = {};
    if (p.title !== undefined) row.title = p.title;
    if (p.platform !== undefined) row.platform = p.platform;
    if (p.url !== undefined) row.url = p.url;
    if (p.status !== undefined) row.status = p.status;
    if (p.targetDate !== undefined) row.target_date = p.targetDate;
    return row;
  }

  private async ownsCourse(userId: string, courseId: string): Promise<boolean> {
    const { data } = await this.admin
      .from('courses')
      .select('id')
      .eq('id', courseId)
      .eq('user_id', userId)
      .maybeSingle();
    return Boolean(data);
  }

  async createCourse(userId: string, input: CourseInput, modules: string[]): Promise<Course> {
    const { data, error } = await this.admin
      .from('courses')
      .insert({ user_id: userId, ...this.courseRow(input) })
      .select('*')
      .single();
    if (error) throw error;
    const id = String((data as Row).id);
    if (modules.length) {
      const { error: modErr } = await this.admin.from('course_modules').insert(
        modules.map((title, i) => ({ user_id: userId, course_id: id, title, sort_order: i }))
      );
      if (modErr) throw modErr;
    }
    const all = await this.listCourses(userId, new Date().toISOString().slice(0, 10));
    const found = all.find((c) => c.id === id);
    if (!found) throw new Error('Course not found after saving.');
    return found;
  }

  async updateCourse(userId: string, id: string, patch: Partial<CourseInput>): Promise<boolean> {
    const { data, error } = await this.admin
      .from('courses')
      .update({ ...this.courseRow(patch), updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }

  async deleteCourse(userId: string, id: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('courses')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async addModule(userId: string, courseId: string, title: string): Promise<boolean> {
    if (!(await this.ownsCourse(userId, courseId))) return false;
    const { count } = await this.admin
      .from('course_modules')
      .select('id', { count: 'exact', head: true })
      .eq('course_id', courseId)
      .eq('user_id', userId);
    const { error } = await this.admin
      .from('course_modules')
      .insert({ user_id: userId, course_id: courseId, title, sort_order: count ?? 0 });
    if (error) throw error;
    return true;
  }

  async updateModule(
    userId: string,
    id: string,
    patch: { title?: string; done?: boolean },
    today: string
  ): Promise<boolean> {
    const row: Row = {};
    if (patch.title !== undefined) row.title = patch.title;
    if (patch.done !== undefined) {
      row.done = patch.done;
      row.done_on = patch.done ? today : null;
    }
    const { data, error } = await this.admin
      .from('course_modules')
      .update(row)
      .eq('id', id)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }

  async deleteModule(userId: string, id: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('course_modules')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async logLearning(userId: string, courseId: string, date: string, minutes: number): Promise<boolean> {
    if (!(await this.ownsCourse(userId, courseId))) return false;
    const { data: prev } = await this.admin
      .from('learning_logs')
      .select('minutes')
      .eq('course_id', courseId)
      .eq('log_date', date)
      .eq('user_id', userId)
      .maybeSingle();
    const total = Math.min(1440, Math.max(0, Number((prev as Row | null)?.minutes ?? 0) + minutes));
    const { error } = await this.admin
      .from('learning_logs')
      .upsert(
        { user_id: userId, course_id: courseId, log_date: date, minutes: total },
        { onConflict: 'course_id,log_date' }
      );
    if (error) throw error;
    return true;
  }

  private mapBucket(r: Row, photoUrl: string | null): BucketItem {
    return {
      id: String(r.id),
      title: String(r.title),
      category: r.category as BucketCategory,
      targetYear: num(r.target_year),
      costCentavos: num(r.cost_centavos),
      savingsGoalId: str(r.savings_goal_id),
      done: Boolean(r.done),
      doneOn: str(r.done_on),
      note: str(r.note),
      photoUrl,
      createdAt: String(r.created_at),
    };
  }

  private async withBucketPhotos(rows: Row[]): Promise<BucketItem[]> {
    const keys = rows
      .map((r) => (typeof r.photo_key === 'string' ? r.photo_key : null))
      .filter((k): k is string => Boolean(k));
    const signed = new Map<string, string>();
    if (keys.length) {
      const { data } = await this.admin.storage
        .from(PHOTO_BUCKET)
        .createSignedUrls(keys, SIGNED_URL_TTL_SECONDS);
      for (const d of data ?? []) if (d.path && d.signedUrl) signed.set(d.path, d.signedUrl);
    }
    return rows.map((r) =>
      this.mapBucket(r, typeof r.photo_key === 'string' ? (signed.get(r.photo_key) ?? null) : null)
    );
  }

  private async assertOwnSavingsGoal(userId: string, goalId: string | null | undefined) {
    if (!goalId) return;
    const { data, error } = await this.admin
      .from('savings_goals')
      .select('id')
      .eq('id', goalId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new PursuitLinkNotFoundError();
  }

  private bucketRow(p: Partial<BucketInput>): Row {
    const row: Row = {};
    if (p.title !== undefined) row.title = p.title;
    if (p.category !== undefined) row.category = p.category;
    if (p.targetYear !== undefined) row.target_year = p.targetYear;
    if (p.costCentavos !== undefined) row.cost_centavos = p.costCentavos;
    if (p.savingsGoalId !== undefined) row.savings_goal_id = p.savingsGoalId;
    if (p.done !== undefined) row.done = p.done;
    if (p.doneOn !== undefined) row.done_on = p.doneOn;
    if (p.note !== undefined) row.note = p.note;
    return row;
  }

  async listBucket(userId: string): Promise<BucketItem[]> {
    const { data, error } = await this.admin
      .from('bucket_items')
      .select('*')
      .eq('user_id', userId)
      .order('done', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) throw error;
    return this.withBucketPhotos((data ?? []) as Row[]);
  }

  async createBucketItem(userId: string, input: BucketInput): Promise<BucketItem> {
    await this.assertOwnSavingsGoal(userId, input.savingsGoalId);
    const { data, error } = await this.admin
      .from('bucket_items')
      .insert({ user_id: userId, ...this.bucketRow(input) })
      .select('*')
      .single();
    if (error) throw error;
    return this.mapBucket(data as Row, null);
  }

  async updateBucketItem(userId: string, id: string, patch: Partial<BucketInput>) {
    if (patch.savingsGoalId !== undefined) await this.assertOwnSavingsGoal(userId, patch.savingsGoalId);
    const { data, error } = await this.admin
      .from('bucket_items')
      .update({ ...this.bucketRow(patch), updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? (await this.withBucketPhotos([data as Row]))[0] : null;
  }

  async deleteBucketItem(userId: string, id: string): Promise<boolean> {
    const { data: prev } = await this.admin
      .from('bucket_items')
      .select('photo_key')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    const { error, count } = await this.admin
      .from('bucket_items')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw error;
    const key = (prev as { photo_key?: string | null } | null)?.photo_key;
    if (key) await this.admin.storage.from(PHOTO_BUCKET).remove([key]);
    return (count ?? 0) > 0;
  }

  async createBucketPhotoUpload(storageKey: string) {
    const { data, error } = await this.admin.storage.from(PHOTO_BUCKET).createSignedUploadUrl(storageKey);
    if (error || !data?.signedUrl) throw new Error('Could not create a private upload link.');
    return { mode: 'signed_url' as const, uploadUrl: data.signedUrl };
  }

  async setBucketPhoto(userId: string, id: string, storageKey: string | null) {
    if (storageKey) {
      const folder = storageKey.slice(0, storageKey.lastIndexOf('/'));
      const name = storageKey.slice(storageKey.lastIndexOf('/') + 1);
      const { data: listed, error: listErr } = await this.admin.storage
        .from(PHOTO_BUCKET)
        .list(folder, { search: name, limit: 1 });
      if (listErr || !listed?.some((o) => o.name === name)) {
        throw Object.assign(new Error('Uploaded photo not found.'), { code: 'PHOTO_MISSING' });
      }
    }
    const { data: prev } = await this.admin
      .from('bucket_items')
      .select('photo_key')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (!prev) return null;
    const { data, error } = await this.admin
      .from('bucket_items')
      .update({ photo_key: storageKey, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    const prevKey = (prev as { photo_key?: string | null }).photo_key ?? null;
    if (prevKey && prevKey !== storageKey) await this.admin.storage.from(PHOTO_BUCKET).remove([prevKey]);
    return data ? (await this.withBucketPhotos([data as Row]))[0] : null;
  }
}

/** In-memory twin for tests and local demo. Savings goals are not checked here. */
export class InMemoryPursuitsStore implements PursuitsStore {
  private books = new Map<string, Book[]>();
  private logs = new Map<string, ReadingLog[]>();
  private quotes = new Map<string, BookQuote[]>();
  private goals = new Map<string, number>();
  private courses = new Map<string, Omit<Course, 'minutesLogged' | 'minutesThisWeek' | 'lastLoggedOn'>[]>();
  private learning = new Map<string, { courseId: string; date: string; minutes: number }[]>();
  private bucket = new Map<string, BucketItem[]>();

  private list<T>(m: Map<string, T[]>, userId: string): T[] {
    if (!m.has(userId)) m.set(userId, []);
    return m.get(userId)!;
  }

  async getLibrary(userId: string, year: number): Promise<LibraryPayload> {
    const books = this.list(this.books, userId);
    const ids = new Set(books.map((b) => b.id));
    return {
      year,
      books: [...books].reverse(),
      quotes: this.list(this.quotes, userId).filter((q) => ids.has(q.bookId)).reverse(),
      logs: this.list(this.logs, userId).filter(
        (l) => ids.has(l.bookId) && l.date.startsWith(`${year}-`)
      ),
      goalBooks: this.goals.get(`${userId}|${year}`) ?? null,
    };
  }
  async createBook(userId: string, input: BookInput): Promise<Book> {
    const book: Book = {
      ...input,
      currentPage: 0,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.list(this.books, userId).push(book);
    return { ...book };
  }
  async getBook(userId: string, id: string) {
    const b = this.list(this.books, userId).find((x) => x.id === id);
    return b ? { ...b } : null;
  }
  async updateBook(userId: string, id: string, patch: Partial<BookInput>) {
    const b = this.list(this.books, userId).find((x) => x.id === id);
    if (!b) return null;
    Object.assign(b, patch);
    return { ...b };
  }
  async deleteBook(userId: string, id: string) {
    const list = this.list(this.books, userId);
    const i = list.findIndex((b) => b.id === id);
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  }
  async setBookPage(userId: string, id: string, page: number, date: string) {
    const b = this.list(this.books, userId).find((x) => x.id === id);
    if (!b) return null;
    const next = clampPage(page, b.totalPages);
    const delta = next - b.currentPage;
    if (delta !== 0) {
      const logs = this.list(this.logs, userId);
      const log = logs.find((l) => l.bookId === id && l.date === date);
      if (log) log.pages = Math.max(0, log.pages + delta);
      else logs.push({ bookId: id, date, pages: Math.max(0, delta) });
    }
    b.currentPage = next;
    if (b.totalPages != null && next >= b.totalPages && b.status !== 'finished') {
      b.status = 'finished';
      b.finishedOn = date;
    } else if (b.status === 'want' && next > 0) {
      b.status = 'reading';
      b.startedOn = b.startedOn ?? date;
    }
    return { ...b };
  }
  async addQuote(userId: string, bookId: string, quote: string, page: number | null) {
    if (!this.list(this.books, userId).some((b) => b.id === bookId)) return null;
    const q: BookQuote = { id: crypto.randomUUID(), bookId, quote, page, createdAt: new Date().toISOString() };
    this.list(this.quotes, userId).push(q);
    return q;
  }
  async deleteQuote(userId: string, id: string) {
    const list = this.list(this.quotes, userId);
    const i = list.findIndex((q) => q.id === id);
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  }
  async setReadingGoal(userId: string, year: number, targetBooks: number | null) {
    if (targetBooks == null) this.goals.delete(`${userId}|${year}`);
    else this.goals.set(`${userId}|${year}`, targetBooks);
  }

  async listCourses(userId: string, today: string) {
    const logs = this.list(this.learning, userId);
    return [...this.list(this.courses, userId)]
      .reverse()
      .map((c) => withCourseLogs({ ...c, modules: [...c.modules] }, logs, today));
  }
  async createCourse(userId: string, input: CourseInput, modules: string[]) {
    const id = crypto.randomUUID();
    const course = {
      ...input,
      id,
      createdAt: new Date().toISOString(),
      modules: modules.map((title, i) => ({
        id: crypto.randomUUID(),
        courseId: id,
        title,
        done: false,
        doneOn: null,
        sortOrder: i,
      })),
    };
    this.list(this.courses, userId).push(course);
    return withCourseLogs(course, [], new Date().toISOString().slice(0, 10));
  }
  async updateCourse(userId: string, id: string, patch: Partial<CourseInput>) {
    const c = this.list(this.courses, userId).find((x) => x.id === id);
    if (!c) return false;
    Object.assign(c, patch);
    return true;
  }
  async deleteCourse(userId: string, id: string) {
    const list = this.list(this.courses, userId);
    const i = list.findIndex((c) => c.id === id);
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  }
  private findModule(userId: string, id: string) {
    for (const c of this.list(this.courses, userId)) {
      const i = c.modules.findIndex((m) => m.id === id);
      if (i >= 0) return { course: c, i };
    }
    return null;
  }
  async addModule(userId: string, courseId: string, title: string) {
    const c = this.list(this.courses, userId).find((x) => x.id === courseId);
    if (!c) return false;
    c.modules.push({ id: crypto.randomUUID(), courseId, title, done: false, doneOn: null, sortOrder: c.modules.length });
    return true;
  }
  async updateModule(userId: string, id: string, patch: { title?: string; done?: boolean }, today: string) {
    const hit = this.findModule(userId, id);
    if (!hit) return false;
    const m = hit.course.modules[hit.i];
    if (patch.title !== undefined) m.title = patch.title;
    if (patch.done !== undefined) {
      m.done = patch.done;
      m.doneOn = patch.done ? today : null;
    }
    return true;
  }
  async deleteModule(userId: string, id: string) {
    const hit = this.findModule(userId, id);
    if (!hit) return false;
    hit.course.modules.splice(hit.i, 1);
    return true;
  }
  async logLearning(userId: string, courseId: string, date: string, minutes: number) {
    if (!this.list(this.courses, userId).some((c) => c.id === courseId)) return false;
    const logs = this.list(this.learning, userId);
    const log = logs.find((l) => l.courseId === courseId && l.date === date);
    if (log) log.minutes = Math.min(1440, Math.max(0, log.minutes + minutes));
    else logs.push({ courseId, date, minutes: Math.min(1440, Math.max(0, minutes)) });
    return true;
  }

  async listBucket(userId: string) {
    return [...this.list(this.bucket, userId)]
      .reverse()
      .sort((a, b) => Number(a.done) - Number(b.done))
      .map((b) => ({ ...b }));
  }
  async createBucketItem(userId: string, input: BucketInput) {
    const item: BucketItem = { ...input, photoUrl: null, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    this.list(this.bucket, userId).push(item);
    return { ...item };
  }
  async updateBucketItem(userId: string, id: string, patch: Partial<BucketInput>) {
    const b = this.list(this.bucket, userId).find((x) => x.id === id);
    if (!b) return null;
    Object.assign(b, patch);
    return { ...b };
  }
  async deleteBucketItem(userId: string, id: string) {
    const list = this.list(this.bucket, userId);
    const i = list.findIndex((b) => b.id === id);
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  }
  async createBucketPhotoUpload() {
    return { mode: 'direct' as const, uploadUrl: null };
  }
  async setBucketPhoto(userId: string, id: string, storageKey: string | null, imageBase64?: string) {
    const b = this.list(this.bucket, userId).find((x) => x.id === id);
    if (!b) return null;
    b.photoUrl = storageKey ? (imageBase64 ?? `https://signed.local/${storageKey}`) : null;
    return { ...b };
  }
}
