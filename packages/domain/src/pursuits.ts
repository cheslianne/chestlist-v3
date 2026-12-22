/**
 * Library, Learning and Bucket list (ADR-064): shared types, limits and pure helpers.
 * Money is whole centavos; dates are Manila YYYY-MM-DD.
 */

import type { BookGenre } from './books.ts';

export type BookStatus = 'want' | 'reading' | 'finished' | 'dropped';
export type CourseStatus = 'planned' | 'in_progress' | 'paused' | 'done';
export type BucketCategory = 'travel' | 'experience' | 'learn' | 'create' | 'give' | 'other';

export const BOOK_STATUSES: readonly BookStatus[] = ['reading', 'want', 'finished', 'dropped'];
export const BOOK_STATUS_LABEL: Record<BookStatus, string> = {
  want: 'Want to read',
  reading: 'Reading',
  finished: 'Finished',
  dropped: 'Stopped',
};
export const COURSE_STATUSES: readonly CourseStatus[] = ['in_progress', 'planned', 'paused', 'done'];
export const COURSE_STATUS_LABEL: Record<CourseStatus, string> = {
  planned: 'Planned',
  in_progress: 'In progress',
  paused: 'Paused',
  done: 'Done',
};
export const BUCKET_CATEGORIES: readonly BucketCategory[] = [
  'travel',
  'experience',
  'learn',
  'create',
  'give',
  'other',
];
export const BUCKET_CATEGORY_LABEL: Record<BucketCategory, string> = {
  travel: 'Travel',
  experience: 'Experience',
  learn: 'Learn',
  create: 'Create',
  give: 'Give',
  other: 'Other',
};

export const MAX_PAGES = 5000;

export interface Book {
  id: string;
  title: string;
  author: string | null;
  totalPages: number | null;
  currentPage: number;
  status: BookStatus;
  startedOn: string | null;
  finishedOn: string | null;
  rating: number | null;
  genres: BookGenre[];
  /** Open Library cover number; the picture itself stays with them. */
  coverId: number | null;
  /** Open Library work, e.g. "/works/OL45804W"; null for books typed in by hand. */
  workKey: string | null;
  /** Hardcover's book number and cover picture, when it was found there. */
  hardcoverId: number | null;
  coverUrl: string | null;
  /** One sentence on what she thought. */
  review: string | null;
  createdAt: string;
}

export interface ReadingLog {
  bookId: string;
  date: string;
  pages: number;
}

export interface BookQuote {
  id: string;
  bookId: string;
  quote: string;
  page: number | null;
  createdAt: string;
}

export interface LibraryPayload {
  year: number;
  books: Book[];
  quotes: BookQuote[];
  /** Reading logs for `year` only. */
  logs: ReadingLog[];
  goalBooks: number | null;
}

export interface CourseModule {
  id: string;
  courseId: string;
  title: string;
  done: boolean;
  doneOn: string | null;
  sortOrder: number;
}

export interface Course {
  id: string;
  title: string;
  platform: string | null;
  url: string | null;
  status: CourseStatus;
  targetDate: string | null;
  createdAt: string;
  modules: CourseModule[];
  /** Total minutes she logged for this course. */
  minutesLogged: number;
  /** Minutes logged in the last 7 days, today included. */
  minutesThisWeek: number;
  lastLoggedOn: string | null;
}

export interface BucketItem {
  id: string;
  title: string;
  category: BucketCategory;
  targetYear: number | null;
  costCentavos: number | null;
  savingsGoalId: string | null;
  done: boolean;
  doneOn: string | null;
  note: string | null;
  /** One-hour private link to the photo she added when it was done. */
  photoUrl: string | null;
  createdAt: string;
}

/** Percent of the book read, 0–100; null when the page count is unknown. */
export function bookPercent(book: Pick<Book, 'currentPage' | 'totalPages' | 'status'>): number | null {
  if (book.status === 'finished') return 100;
  if (!book.totalPages) return null;
  return Math.max(0, Math.min(100, Math.round((book.currentPage / book.totalPages) * 100)));
}

/** Clamps a page number to the book: 0 up to its page count (or the global cap). */
export function clampPage(page: number, totalPages: number | null): number {
  const max = totalPages ?? MAX_PAGES;
  if (!Number.isFinite(page)) return 0;
  return Math.max(0, Math.min(max, Math.round(page)));
}

export interface ReadingStats {
  pagesThisYear: number;
  readingDays: number;
  /** Days in a row with at least one page read, ending today or yesterday. */
  streak: number;
  booksFinished: number;
}

const prevDay = (date: string): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

export function readingStats(
  year: number,
  books: Pick<Book, 'status' | 'finishedOn'>[],
  logs: ReadingLog[],
  today: string
): ReadingStats {
  const days = new Set<string>();
  let pages = 0;
  for (const l of logs) {
    if (!l.date.startsWith(`${year}-`) || l.pages <= 0) continue;
    pages += l.pages;
    days.add(l.date);
  }
  let streak = 0;
  let cursor = days.has(today) ? today : prevDay(today);
  while (days.has(cursor)) {
    streak += 1;
    cursor = prevDay(cursor);
  }
  const booksFinished = books.filter(
    (b) => b.status === 'finished' && (b.finishedOn ?? '').startsWith(`${year}-`)
  ).length;
  return { pagesThisYear: pages, readingDays: days.size, streak, booksFinished };
}

/** Done and total modules, and percent; a course marked done counts as 100. */
export function courseProgress(course: Pick<Course, 'modules' | 'status'>): {
  done: number;
  total: number;
  percent: number;
} {
  const total = course.modules.length;
  const done = course.modules.filter((m) => m.done).length;
  const percent =
    course.status === 'done' ? 100 : total === 0 ? 0 : Math.round((done / total) * 100);
  return { done, total, percent };
}

/** The first module not done yet, in order. */
export function nextModule(course: Pick<Course, 'modules'>): CourseModule | null {
  return [...course.modules]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .find((m) => !m.done) ?? null;
}

/** Accepts only https links (or nothing), so a course link can't run script. */
export function normalizeCourseUrl(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && v.length <= 500 ? u.toString() : null;
  } catch {
    return null;
  }
}
