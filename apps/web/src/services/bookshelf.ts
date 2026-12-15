import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  getDefaultBookTitle,
  getDefaultSpineColor,
  MAX_PHOTOS_PER_DAY,
} from '@chestlist/domain/bookshelf';
import type { CompressedMemoryPhoto } from '../lib/photoCompress';
import type {
  BookSpinePattern,
  MemoryBookRecord,
  MemoryBookSummary,
  MemoryDayRecord,
  MemoryFrameStyle,
  MemoryPhotoRecord,
  MonthlyBookDetailPayload,
} from '@chestlist/domain/types';

export interface BookshelfYearPayload {
  year: number;
  availableYears: number[];
  books: MemoryBookSummary[];
}

const DEMO_BOOKSHELF_KEY = 'chestlist_dev_demo_bookshelf_v2';

interface DemoBookshelfState {
  books: MemoryBookRecord[];
  days: MemoryDayRecord[];
}

function healBrokenDemoSvgUrl(url: string): string {
  if (!url.startsWith('data:image/svg+xml')) return url;
  return url.replace(/%20%26%20/g, '%20%26amp%3B%20');
}

/**
 * Generates warm minimalist watercolor-style sample artwork data URLs purely for Dev Demo Mode
 * so the Monthly Photo Calendar and Flip-Through Book look warm & inviting on first preview.
 */
function makeDemoSampleArt(bg1: string, bg2: string, accent: string, title: string): string {
  const safeTitle = title
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="540" viewBox="0 0 720 540">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="720" height="540" fill="url(#g)"/>
    <circle cx="540" cy="140" r="88" fill="${accent}" opacity="0.28"/>
    <path d="M0 390 Q180 310 360 365 T720 340 L720 540 L0 540 Z" fill="${accent}" opacity="0.22"/>
    <path d="M0 440 Q220 385 450 435 T720 415 L720 540 L0 540 Z" fill="${accent}" opacity="0.34"/>
    <text x="48" y="486" font-family="sans-serif" font-size="24" font-weight="700" fill="#2B211E" opacity="0.72">${safeTitle}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function getBearerToken(): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token ?? null;
}

async function shouldUseDevDemoStore(): Promise<boolean> {
  if (!isDevDemoModeEnabled()) return false;
  const token = await getBearerToken();
  return !token;
}

function loadDemoBookshelf(): DemoBookshelfState {
  try {
    const raw = window.localStorage.getItem(DEMO_BOOKSHELF_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoBookshelfState;
      parsed.days = (parsed.days ?? []).map((day) => ({
        ...day,
        photos: (day.photos ?? []).map((p) => ({
          ...p,
          imageUrl: healBrokenDemoSvgUrl(p.imageUrl),
          thumbUrl: healBrokenDemoSvgUrl(p.thumbUrl),
        })),
      }));
      return parsed;
    }
  } catch {
    // ignore storage restrictions
  }

  const today = getManilaDateString();
  const [yStr, mStr, dStr] = today.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const dayNum = Number(dStr);
  const prevDay = `${yStr}-${mStr}-${String(Math.max(1, dayNum - 2)).padStart(2, '0')}`;
  const now = new Date().toISOString();

  const bookId = `demo-book-${year}-${month}`;
  const sampleCoffee = makeDemoSampleArt('#F3DFD8', '#E5C5B8', '#B85D43', 'Morning iced coffee & quiet notes');
  const sampleSunset = makeDemoSampleArt('#DFECEA', '#C3DDD8', '#2C5E5A', 'Campus golden hour walk');

  const initial: DemoBookshelfState = {
    books: [
      {
        id: bookId,
        year,
        month,
        title: `${getDefaultBookTitle(year, month)} · Warm Moments`,
        spineColor: '#B85D43',
        spinePattern: 'ribbon',
        favoriteQuote: 'Collect little ordinary afternoons — they become the best chapters.',
        createdAt: now,
        updatedAt: now,
      },
    ],
    days: [
      {
        id: `demo-day-${today}`,
        bookId,
        memoryDate: today,
        accentColor: '#B85D43',
        stickerKey: 'coffee',
        frameStyle: 'instant_print',
        caption: 'Slow morning desk reset with iced Spanish latte before classes.',
        isFavorite: true,
        updatedAt: now,
        photos: [
          {
            id: 'demo-photo-1',
            dayId: `demo-day-${today}`,
            storageKey: 'demo/sample-coffee.webp',
            thumbKey: 'demo/sample-coffee-thumb.webp',
            imageUrl: sampleCoffee,
            thumbUrl: sampleCoffee,
            width: 720,
            height: 540,
            byteSize: 42000,
            sortOrder: 0,
            createdAt: now,
          },
        ],
      },
      ...(prevDay !== today
        ? [
            {
              id: `demo-day-${prevDay}`,
              bookId,
              memoryDate: prevDay,
              accentColor: '#2C5E5A',
              stickerKey: 'sparkle',
              frameStyle: 'postage_stamp' as MemoryFrameStyle,
              caption: 'Golden sky walk home after finishing our group presentation.',
              isFavorite: false,
              updatedAt: now,
              photos: [
                {
                  id: 'demo-photo-2',
                  dayId: `demo-day-${prevDay}`,
                  storageKey: 'demo/sample-sunset.webp',
                  thumbKey: 'demo/sample-sunset-thumb.webp',
                  imageUrl: sampleSunset,
                  thumbUrl: sampleSunset,
                  width: 720,
                  height: 540,
                  byteSize: 38000,
                  sortOrder: 0,
                  createdAt: now,
                },
              ],
            },
          ]
        : []),
    ],
  };

  saveDemoBookshelf(initial);
  return initial;
}

function saveDemoBookshelf(state: DemoBookshelfState): void {
  try {
    window.localStorage.setItem(DEMO_BOOKSHELF_KEY, JSON.stringify(state));
  } catch {
    // Handle localStorage quota gracefully in dev demo mode
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`/api/v1/bookshelf${path}`, {
    ...init,
    credentials: 'include',
    headers: { ...headers, ...(init.headers || {}) },
  });

  let payload: { data?: T | null; error?: { code?: string; message?: string } | null } = {};
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    payload = {};
  }

  if (!res.ok || !payload.data) {
    throw new Error(payload.error?.message || 'Could not complete your Bookshelf request.');
  }

  return payload.data;
}

function ensureDemoBook(state: DemoBookshelfState, year: number, month: number): MemoryBookRecord {
  const existing = state.books.find((b) => b.year === year && b.month === month);
  if (existing) return existing;
  const now = new Date().toISOString();
  const created: MemoryBookRecord = {
    id: `demo-book-${year}-${month}`,
    year,
    month,
    title: getDefaultBookTitle(year, month),
    spineColor: getDefaultSpineColor(month),
    spinePattern: 'linen',
    favoriteQuote: '',
    createdAt: now,
    updatedAt: now,
  };
  state.books.push(created);
  return created;
}

export async function fetchBookshelfYear(year: number): Promise<BookshelfYearPayload> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoBookshelf();
    const yearSet = new Set<number>([year]);
    for (const b of state.books) yearSet.add(b.year);

    const books: MemoryBookSummary[] = Array.from({ length: 12 }, (_, idx) => {
      const month = idx + 1;
      const book = state.books.find((b) => b.year === year && b.month === month);
      if (!book) {
        return {
          id: null,
          year,
          month,
          title: getDefaultBookTitle(year, month),
          spineColor: getDefaultSpineColor(month),
          spinePattern: 'linen' as BookSpinePattern,
          favoriteQuote: '',
          dayCount: 0,
          photoCount: 0,
          favoriteCount: 0,
          coverThumbUrl: null,
          hasCustomMeta: false,
        };
      }
      const bookDays = state.days.filter((d) => d.bookId === book.id);
      const photoCount = bookDays.reduce((sum, d) => sum + d.photos.length, 0);
      const favoriteCount = bookDays.filter((d) => d.isFavorite).length;
      const coverThumbUrl =
        bookDays.find((d) => d.photos.length > 0)?.photos[0]?.thumbUrl ?? null;

      return {
        id: book.id,
        year,
        month,
        title: book.title,
        spineColor: book.spineColor,
        spinePattern: book.spinePattern,
        favoriteQuote: book.favoriteQuote,
        dayCount: bookDays.length,
        photoCount,
        favoriteCount,
        coverThumbUrl,
        hasCustomMeta:
          book.title !== getDefaultBookTitle(year, month) ||
          book.favoriteQuote.trim().length > 0 ||
          book.spinePattern !== 'linen',
      };
    });

    return {
      year,
      availableYears: Array.from(yearSet).sort((a, b) => b - a),
      books,
    };
  }

  return apiRequest<BookshelfYearPayload>(`/years?year=${encodeURIComponent(year)}`);
}

export async function fetchMonthlyBook(
  year: number,
  month: number
): Promise<MonthlyBookDetailPayload> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoBookshelf();
    const existing = state.books.find((b) => b.year === year && b.month === month);
    const now = new Date().toISOString();
    const book: MemoryBookRecord = existing ?? {
      id: `draft-${year}-${month}`,
      year,
      month,
      title: getDefaultBookTitle(year, month),
      spineColor: getDefaultSpineColor(month),
      spinePattern: 'linen',
      favoriteQuote: '',
      createdAt: now,
      updatedAt: now,
    };
    const days = existing
      ? state.days
          .filter((d) => d.bookId === existing.id)
          .sort((a, b) => a.memoryDate.localeCompare(b.memoryDate))
      : [];
    return { book, days };
  }

  return apiRequest<MonthlyBookDetailPayload>(`/books/${year}/${month}`);
}

export async function saveMonthlyBook(
  year: number,
  month: number,
  patch: {
    title?: string;
    spineColor?: string;
    spinePattern?: BookSpinePattern;
    favoriteQuote?: string;
  }
): Promise<MemoryBookRecord> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoBookshelf();
    const book = ensureDemoBook(state, year, month);
    const idx = state.books.findIndex((b) => b.id === book.id);
    const updated: MemoryBookRecord = {
      ...book,
      title: patch.title !== undefined ? patch.title.trim() || book.title : book.title,
      spineColor: patch.spineColor ?? book.spineColor,
      spinePattern: patch.spinePattern ?? book.spinePattern,
      favoriteQuote:
        patch.favoriteQuote !== undefined ? patch.favoriteQuote.trim() : book.favoriteQuote,
      updatedAt: new Date().toISOString(),
    };
    state.books[idx] = updated;
    saveDemoBookshelf(state);
    return updated;
  }

  const res = await apiRequest<{ book: MemoryBookRecord }>(`/books/${year}/${month}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  return res.book;
}

export async function saveMemoryDay(
  memoryDate: string,
  patch: {
    accentColor?: string;
    stickerKey?: string;
    frameStyle?: MemoryFrameStyle;
    caption?: string;
    isFavorite?: boolean;
  }
): Promise<MemoryDayRecord> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoBookshelf();
    const [yStr, mStr] = memoryDate.split('-');
    const book = ensureDemoBook(state, Number(yStr), Number(mStr));
    const idx = state.days.findIndex((d) => d.memoryDate === memoryDate);
    const now = new Date().toISOString();

    if (idx >= 0) {
      const prev = state.days[idx];
      const updated: MemoryDayRecord = {
        ...prev,
        accentColor: patch.accentColor ?? prev.accentColor,
        stickerKey: patch.stickerKey !== undefined ? patch.stickerKey : prev.stickerKey,
        frameStyle: patch.frameStyle ?? prev.frameStyle,
        caption: patch.caption !== undefined ? patch.caption.trim() : prev.caption,
        isFavorite: patch.isFavorite !== undefined ? patch.isFavorite : prev.isFavorite,
        updatedAt: now,
      };
      state.days[idx] = updated;
      saveDemoBookshelf(state);
      return updated;
    }

    const created: MemoryDayRecord = {
      id: `demo-day-${memoryDate}`,
      bookId: book.id,
      memoryDate,
      accentColor: patch.accentColor ?? book.spineColor,
      stickerKey: patch.stickerKey ?? '',
      frameStyle: patch.frameStyle ?? 'instant_print',
      caption: patch.caption?.trim() ?? '',
      isFavorite: Boolean(patch.isFavorite),
      photos: [],
      updatedAt: now,
    };
    state.days.push(created);
    saveDemoBookshelf(state);
    return created;
  }

  const res = await apiRequest<{ day: MemoryDayRecord }>(
    `/days/${encodeURIComponent(memoryDate)}`,
    {
      method: 'PUT',
      body: JSON.stringify(patch),
    }
  );
  return res.day;
}

export async function uploadMemoryPhoto(
  memoryDate: string,
  compressed: CompressedMemoryPhoto
): Promise<MemoryPhotoRecord> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoBookshelf();
    const [yStr, mStr] = memoryDate.split('-');
    const book = ensureDemoBook(state, Number(yStr), Number(mStr));
    let day = state.days.find((d) => d.memoryDate === memoryDate);
    const now = new Date().toISOString();

    if (!day) {
      day = {
        id: `demo-day-${memoryDate}`,
        bookId: book.id,
        memoryDate,
        accentColor: book.spineColor,
        stickerKey: '',
        frameStyle: 'instant_print',
        caption: '',
        isFavorite: false,
        photos: [],
        updatedAt: now,
      };
      state.days.push(day);
    }

    if (day.photos.length >= MAX_PHOTOS_PER_DAY) {
      throw new Error(`Each day holds up to ${MAX_PHOTOS_PER_DAY} photos.`);
    }

    const photoId = `demo-photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const record: MemoryPhotoRecord = {
      id: photoId,
      dayId: day.id,
      storageKey: `demo/${memoryDate}/${photoId}.webp`,
      thumbKey: `demo/${memoryDate}/${photoId}_thumb.webp`,
      imageUrl: compressed.fullDataUrl,
      thumbUrl: compressed.thumbDataUrl,
      width: compressed.width,
      height: compressed.height,
      byteSize: compressed.byteSize,
      sortOrder: day.photos.length,
      createdAt: now,
    };
    day.photos.push(record);
    day.updatedAt = now;
    saveDemoBookshelf(state);
    return record;
  }

  // Step 1: Request private upload grant (enforces R-47 < 5 photos/day + <= 500 KB WebP)
  const grant = await apiRequest<{
    photoId: string;
    storageKey: string;
    thumbKey: string;
    mode: 'signed_url' | 'direct';
    uploadUrl: string | null;
    thumbUploadUrl: string | null;
  }>('/upload-url', {
    method: 'POST',
    body: JSON.stringify({
      memoryDate,
      mimeType: 'image/webp',
      byteSize: compressed.byteSize,
      width: compressed.width,
      height: compressed.height,
    }),
  });

  // Step 2: Upload EXIF-stripped WebP blobs to private Storage signed URLs when Supabase Storage is active
  if (grant.mode === 'signed_url' && grant.uploadUrl && grant.thumbUploadUrl) {
    const [fullPut, thumbPut] = await Promise.all([
      fetch(grant.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/webp' },
        body: compressed.fullBlob,
      }),
      fetch(grant.thumbUploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/webp' },
        body: compressed.thumbBlob,
      }),
    ]);

    if (!fullPut.ok || !thumbPut.ok) {
      throw new Error('Could not upload photo to private storage. Please try again.');
    }

    const committed = await apiRequest<{ photo: MemoryPhotoRecord }>('/photos', {
      method: 'POST',
      body: JSON.stringify({
        photoId: grant.photoId,
        memoryDate,
        storageKey: grant.storageKey,
        thumbKey: grant.thumbKey,
        width: compressed.width,
        height: compressed.height,
        byteSize: compressed.byteSize,
      }),
    });
    return committed.photo;
  }

  // Fallback for local Express server without Supabase Storage configured
  const committed = await apiRequest<{ photo: MemoryPhotoRecord }>('/photos', {
    method: 'POST',
    body: JSON.stringify({
      photoId: grant.photoId,
      memoryDate,
      storageKey: grant.storageKey,
      thumbKey: grant.thumbKey,
      width: compressed.width,
      height: compressed.height,
      byteSize: compressed.byteSize,
      imageBase64: compressed.fullDataUrl,
      thumbBase64: compressed.thumbDataUrl,
    }),
  });
  return committed.photo;
}

export async function deleteMemoryPhoto(photoId: string): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoBookshelf();
    for (const day of state.days) {
      day.photos = day.photos.filter((p) => p.id !== photoId);
    }
    saveDemoBookshelf(state);
    return;
  }

  await apiRequest(`/photos/${encodeURIComponent(photoId)}`, {
    method: 'DELETE',
  });
}

export async function deleteMemoryDay(memoryDate: string): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoBookshelf();
    state.days = state.days.filter((d) => d.memoryDate !== memoryDate);
    saveDemoBookshelf(state);
    return;
  }

  await apiRequest(`/days/${encodeURIComponent(memoryDate)}`, {
    method: 'DELETE',
  });
}

