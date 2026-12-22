/**
 * Library, Learning and Bucket list client (ADR-064). Demo mode keeps data in this browser only.
 */
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { getManilaDateString } from '@chestlist/domain/dates';
import { MAX_BOOK_GENRES, type BookGenre, type BookSearchResult } from '@chestlist/domain/books';
import {
  clampPage,
  type Book,
  type BookQuote,
  type BookStatus,
  type BucketCategory,
  type BucketItem,
  type Course,
  type CourseStatus,
  type LibraryPayload,
  type ReadingLog,
} from '@chestlist/domain/pursuits';

async function getBearerToken(): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token ?? null;
}

async function isDemo(): Promise<boolean> {
  return isDevDemoModeEnabled() && !(await getBearerToken());
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    credentials: 'include',
    headers: { ...headers, ...(init.headers || {}) },
  });
  let payload: { data?: T | null; error?: { message?: string } | null } = {};
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    payload = {};
  }
  if (!res.ok || !payload.data) throw new Error(payload.error?.message || 'Something went wrong. Please try again.');
  return payload.data;
}
const send = <T>(path: string, method: string, body?: unknown) =>
  api<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

// ---------------- Demo store (this browser only) ----------------
interface DemoState {
  books: Book[];
  logs: ReadingLog[];
  quotes: BookQuote[];
  goals: Record<string, number>;
  courses: Course[];
  bucket: BucketItem[];
}
const DEMO_KEY = 'chestlist_dev_demo_pursuits_v1';
function loadDemo(): DemoState {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) return JSON.parse(raw) as DemoState;
  } catch {
    // fall through to a fresh state
  }
  return { books: [], logs: [], quotes: [], goals: {}, courses: [], bucket: [] };
}
const saveDemo = (s: DemoState) => localStorage.setItem(DEMO_KEY, JSON.stringify(s));
const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

// ---------------- Library ----------------
export async function fetchLibrary(year: number): Promise<LibraryPayload> {
  if (await isDemo()) {
    const s = loadDemo();
    return {
      year,
      // Books saved in the demo before ADR-065 have no genres, cover or review.
      books: s.books.map((b) => ({ ...b, genres: b.genres ?? [], coverId: b.coverId ?? null, workKey: b.workKey ?? null, hardcoverId: b.hardcoverId ?? null, coverUrl: b.coverUrl ?? null, review: b.review ?? null })),
      quotes: s.quotes,
      logs: s.logs.filter((l) => l.date.startsWith(`${year}-`)),
      goalBooks: s.goals[String(year)] ?? null,
    };
  }
  return api<LibraryPayload>(`/library?year=${year}`);
}

/** A few made-up results so the search can be tried in Demo Mode, which has no server. */
const DEMO_RESULTS: BookSearchResult[] = [
  { key: 'demo-1', title: 'The Harbor Lights', author: 'Demo Author', year: 2019, totalPages: 312, coverId: null, hardcoverId: null, coverUrl: null, genres: ['romance', 'historical'] },
  { key: 'demo-2', title: 'The Harbor Master', author: 'Sample Writer', year: 2021, totalPages: 268, coverId: null, hardcoverId: null, coverUrl: null, genres: ['mystery'] },
  { key: 'demo-3', title: 'Small Steady Habits', author: 'Demo Author', year: 2020, totalPages: null, coverId: null, hardcoverId: null, coverUrl: null, genres: ['self_help'] },
];

export async function searchBooks(query: string, signal?: AbortSignal): Promise<BookSearchResult[]> {
  if (await isDemo()) {
    const q = query.trim().toLowerCase();
    return DEMO_RESULTS.filter((r) => r.title.toLowerCase().includes(q));
  }
  return (await api<{ results: BookSearchResult[] }>(`/library/search?q=${encodeURIComponent(query)}`, { signal })).results;
}

export interface BookAbout {
  description: string | null;
  /** Who wrote it down: Open Library or Hardcover. */
  source: string | null;
}

/** What the book is about; `description` is null when nobody has one. */
export async function fetchBookDescription(id: string, signal?: AbortSignal): Promise<BookAbout> {
  if (await isDemo()) {
    return {
      description:
        'A made-up book for trying things out. Two neighbours fix up an old harbor house over one long rainy season, and slowly become friends.',
      source: 'Open Library',
    };
  }
  return api<BookAbout>(`/library/books/${encodeURIComponent(id)}/description`, { signal });
}

/** Adds or removes a genre, keeping to the limit. */
export const toggleGenre = (genres: BookGenre[], g: BookGenre): BookGenre[] =>
  genres.includes(g) ? genres.filter((x) => x !== g) : genres.length < MAX_BOOK_GENRES ? [...genres, g] : genres;

export interface BookDraft {
  title: string;
  author: string | null;
  totalPages: number | null;
  status: BookStatus;
  genres: BookGenre[];
  coverId: number | null;
  workKey: string | null;
  hardcoverId: number | null;
  coverUrl: string | null;
}

export async function addBook(draft: BookDraft): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.books.unshift({
      ...draft,
      id: newId(),
      currentPage: 0,
      startedOn: draft.status === 'want' ? null : getManilaDateString(),
      finishedOn: draft.status === 'finished' ? getManilaDateString() : null,
      rating: null,
      review: null,
      createdAt: now(),
    });
    saveDemo(s);
    return;
  }
  await send('/library/books', 'POST', draft);
}

export async function updateBook(
  id: string,
  patch: Partial<Pick<Book, 'title' | 'author' | 'totalPages' | 'status' | 'rating' | 'genres' | 'review'>>
): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.books = s.books.map((b) =>
      b.id === id
        ? {
            ...b,
            ...patch,
            finishedOn: patch.status === 'finished' ? (b.finishedOn ?? getManilaDateString()) : b.finishedOn,
          }
        : b
    );
    saveDemo(s);
    return;
  }
  await send(`/library/books/${encodeURIComponent(id)}`, 'PATCH', patch);
}

export async function deleteBook(id: string): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.books = s.books.filter((b) => b.id !== id);
    s.logs = s.logs.filter((l) => l.bookId !== id);
    s.quotes = s.quotes.filter((q) => q.bookId !== id);
    saveDemo(s);
    return;
  }
  await send(`/library/books/${encodeURIComponent(id)}`, 'DELETE');
}

export async function setBookPage(id: string, page: number): Promise<Book> {
  const date = getManilaDateString();
  if (await isDemo()) {
    const s = loadDemo();
    const b = s.books.find((x) => x.id === id);
    if (!b) throw new Error('That book was not found.');
    const next = clampPage(page, b.totalPages);
    const delta = next - b.currentPage;
    if (delta) {
      const log = s.logs.find((l) => l.bookId === id && l.date === date);
      if (log) log.pages = Math.max(0, log.pages + delta);
      else s.logs.push({ bookId: id, date, pages: Math.max(0, delta) });
    }
    b.currentPage = next;
    if (b.totalPages && next >= b.totalPages && b.status !== 'finished') {
      b.status = 'finished';
      b.finishedOn = date;
    } else if (b.status === 'want' && next > 0) {
      b.status = 'reading';
      b.startedOn = b.startedOn ?? date;
    }
    saveDemo(s);
    return { ...b };
  }
  const res = await send<{ book: Book }>(`/library/books/${encodeURIComponent(id)}/page`, 'POST', { page, date });
  return res.book;
}

export async function addQuote(bookId: string, quote: string, page: number | null): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.quotes.unshift({ id: newId(), bookId, quote, page, createdAt: now() });
    saveDemo(s);
    return;
  }
  await send('/library/quotes', 'POST', { bookId, quote, page });
}

export async function deleteQuote(id: string): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.quotes = s.quotes.filter((q) => q.id !== id);
    saveDemo(s);
    return;
  }
  await send(`/library/quotes/${encodeURIComponent(id)}`, 'DELETE');
}

export async function setReadingGoal(year: number, targetBooks: number | null): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    if (targetBooks == null) delete s.goals[String(year)];
    else s.goals[String(year)] = targetBooks;
    saveDemo(s);
    return;
  }
  await send('/library/goal', 'PUT', { year, targetBooks });
}

// ---------------- Learning ----------------
export async function fetchCourses(): Promise<Course[]> {
  if (await isDemo()) return loadDemo().courses;
  return (await api<{ courses: Course[] }>('/learning/courses')).courses;
}

export interface CourseDraft {
  title: string;
  platform: string | null;
  url: string | null;
  status: CourseStatus;
  targetDate: string | null;
  modules: string[];
}

export async function addCourse(draft: CourseDraft): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    const id = newId();
    s.courses.unshift({
      id,
      title: draft.title,
      platform: draft.platform,
      url: draft.url,
      status: draft.status,
      targetDate: draft.targetDate,
      createdAt: now(),
      modules: draft.modules.map((title, i) => ({
        id: newId(),
        courseId: id,
        title,
        done: false,
        doneOn: null,
        sortOrder: i,
      })),
      minutesLogged: 0,
      minutesThisWeek: 0,
      lastLoggedOn: null,
    });
    saveDemo(s);
    return;
  }
  await send('/learning/courses', 'POST', draft);
}

export async function updateCourse(
  id: string,
  patch: Partial<Pick<Course, 'title' | 'platform' | 'url' | 'status' | 'targetDate'>>
): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.courses = s.courses.map((c) => (c.id === id ? { ...c, ...patch } : c));
    saveDemo(s);
    return;
  }
  await send(`/learning/courses/${encodeURIComponent(id)}`, 'PATCH', patch);
}

export async function deleteCourse(id: string): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.courses = s.courses.filter((c) => c.id !== id);
    saveDemo(s);
    return;
  }
  await send(`/learning/courses/${encodeURIComponent(id)}`, 'DELETE');
}

export async function addModule(courseId: string, title: string): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    const c = s.courses.find((x) => x.id === courseId);
    c?.modules.push({ id: newId(), courseId, title, done: false, doneOn: null, sortOrder: c.modules.length });
    saveDemo(s);
    return;
  }
  await send(`/learning/courses/${encodeURIComponent(courseId)}/modules`, 'POST', { title });
}

export async function setModuleDone(id: string, done: boolean): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    for (const c of s.courses)
      for (const m of c.modules)
        if (m.id === id) {
          m.done = done;
          m.doneOn = done ? getManilaDateString() : null;
        }
    saveDemo(s);
    return;
  }
  await send(`/learning/modules/${encodeURIComponent(id)}`, 'PATCH', { done });
}

export async function deleteModule(id: string): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    for (const c of s.courses) c.modules = c.modules.filter((m) => m.id !== id);
    saveDemo(s);
    return;
  }
  await send(`/learning/modules/${encodeURIComponent(id)}`, 'DELETE');
}

export async function logStudy(courseId: string, minutes: number): Promise<void> {
  const date = getManilaDateString();
  if (await isDemo()) {
    const s = loadDemo();
    const c = s.courses.find((x) => x.id === courseId);
    if (c) {
      c.minutesLogged = Math.max(0, c.minutesLogged + minutes);
      c.minutesThisWeek = Math.max(0, c.minutesThisWeek + minutes);
      c.lastLoggedOn = date;
    }
    saveDemo(s);
    return;
  }
  await send(`/learning/courses/${encodeURIComponent(courseId)}/log`, 'POST', { minutes, date });
}

// ---------------- Bucket list ----------------
export async function fetchBucket(): Promise<BucketItem[]> {
  if (await isDemo()) return loadDemo().bucket;
  return (await api<{ items: BucketItem[] }>('/bucket')).items;
}

export interface BucketDraft {
  title: string;
  category: BucketCategory;
  targetYear: number | null;
  costCentavos: number | null;
  savingsGoalId: string | null;
  note: string | null;
}

export async function addBucketItem(draft: BucketDraft): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.bucket.unshift({ ...draft, id: newId(), done: false, doneOn: null, photoUrl: null, createdAt: now() });
    saveDemo(s);
    return;
  }
  await send('/bucket', 'POST', draft);
}

export async function updateBucketItem(
  id: string,
  patch: Partial<BucketDraft & { done: boolean }>
): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.bucket = s.bucket.map((b) =>
      b.id === id
        ? {
            ...b,
            ...patch,
            doneOn: patch.done === true ? getManilaDateString() : patch.done === false ? null : b.doneOn,
          }
        : b
    );
    saveDemo(s);
    return;
  }
  await send(`/bucket/${encodeURIComponent(id)}`, 'PATCH', patch);
}

export async function deleteBucketItem(id: string): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.bucket = s.bucket.filter((b) => b.id !== id);
    saveDemo(s);
    return;
  }
  await send(`/bucket/${encodeURIComponent(id)}`, 'DELETE');
}

/** Uploads the "I did it" photo (a WebP under 500 KB) to her private folder. */
export async function uploadBucketPhoto(
  id: string,
  photo: { blob: Blob; dataUrl: string; byteSize: number }
): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.bucket = s.bucket.map((b) => (b.id === id ? { ...b, photoUrl: photo.dataUrl } : b));
    saveDemo(s);
    return;
  }
  const grant = await send<{ storageKey: string; mode: 'signed_url' | 'direct'; uploadUrl: string | null }>(
    `/bucket/${encodeURIComponent(id)}/photo/upload-url`,
    'POST',
    { mimeType: 'image/webp', byteSize: photo.byteSize }
  );
  if (grant.mode === 'signed_url' && grant.uploadUrl) {
    const put = await fetch(grant.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/webp' },
      body: photo.blob,
    });
    if (!put.ok) throw new Error('Could not upload your photo. Check your connection and try again.');
  }
  await send(`/bucket/${encodeURIComponent(id)}/photo`, 'PUT', {
    storageKey: grant.storageKey,
    ...(grant.mode === 'direct' ? { imageBase64: photo.dataUrl } : {}),
  });
}

export async function removeBucketPhoto(id: string): Promise<void> {
  if (await isDemo()) {
    const s = loadDemo();
    s.bucket = s.bucket.map((b) => (b.id === id ? { ...b, photoUrl: null } : b));
    saveDemo(s);
    return;
  }
  await send(`/bucket/${encodeURIComponent(id)}/photo`, 'DELETE');
}
