/**
 * Pure Unlocked Bookshelf & Monthly Photo Calendar domain rules (ADR-017, R-47).
 * Zero I/O — enforces max 5 WebP photos/day, 500 KB stored size cap,
 * default monthly book styling, calendar layout, and shelf summaries.
 */

import type {
  BookSpinePattern,
  MemoryBookSummary,
  MemoryDayRecord,
  MemoryFrameStyle,
} from './types.ts';

export const MAX_PHOTOS_PER_DAY = 5; // R-47 hard cap
export const MAX_MEMORY_PHOTO_BYTES = 512_000; // 500 KiB stored WebP cap
export const MAX_RAW_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB pre-compression safety guard
export const MAX_MEMORY_CAPTION_LENGTH = 280;
export const MAX_BOOK_TITLE_LENGTH = 80;
export const MAX_BOOK_QUOTE_LENGTH = 280;

export const MONTH_FULL_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const BOOK_SPINE_COLORS = [
  { hex: '#B85D43', label: 'Terracotta' },
  { hex: '#2C5E5A', label: 'Deep Sage' },
  { hex: '#7D4E57', label: 'Plum Rose' },
  { hex: '#C26D1F', label: 'Honey Amber' },
  { hex: '#526E3C', label: 'Olive Leaf' },
  { hex: '#4A322D', label: 'Espresso' },
  { hex: '#A8445E', label: 'Sakura' },
  { hex: '#3D5A80', label: 'Dusk Blue' },
] as const;

export const BOOK_SPINE_PATTERNS: readonly { id: BookSpinePattern; label: string }[] = [
  { id: 'linen', label: 'Warm Linen' },
  { id: 'stripes', label: 'Book Bands' },
  { id: 'dots', label: 'Polka Dots' },
  { id: 'ribbon', label: 'Gold Ribbon' },
];

export const MEMORY_FRAME_STYLES: readonly {
  id: MemoryFrameStyle;
  label: string;
  hint: string;
}[] = [
  { id: 'instant_print', label: 'Instant Print', hint: 'Classic warm Polaroid border' },
  { id: 'postage_stamp', label: 'Postage Stamp', hint: 'Vintage perforated stamp edge' },
  { id: 'clean_minimal', label: 'Clean Minimal', hint: 'Crisp matte gallery frame' },
];

export const MEMORY_STICKERS = [
  { key: '', label: 'None', glyph: '—' },
  { key: 'coffee', label: 'Coffee', glyph: '☕' },
  { key: 'sun', label: 'Sunny', glyph: '☀️' },
  { key: 'sparkle', label: 'Core Memory', glyph: '✨' },
  { key: 'flower', label: 'Bloom', glyph: '🌸' },
  { key: 'heart', label: 'Loved', glyph: '🤎' },
  { key: 'camera', label: 'Snapshot', glyph: '📷' },
  { key: 'book', label: 'Study Day', glyph: '📖' },
  { key: 'music', label: 'Vibe', glyph: '🎵' },
  { key: 'star', label: 'Milestone', glyph: '⭐' },
] as const;

export function getDefaultBookTitle(year: number, month: number): string {
  const safeMonth = Math.max(1, Math.min(12, Math.floor(month)));
  return `${MONTH_FULL_NAMES[safeMonth - 1]} ${year}`;
}

export function getDefaultSpineColor(month: number): string {
  const idx = Math.max(0, (Math.floor(month) - 1) % BOOK_SPINE_COLORS.length);
  return BOOK_SPINE_COLORS[idx].hex;
}

export interface PhotoValidationResult {
  ok: boolean;
  code?: string;
  message?: string;
  status?: number;
}

/**
 * Validates photo upload constraints before issuing a signed upload URL or saving a photo (R-47).
 */
export function validateMemoryPhotoUpload(input: {
  mimeType: string;
  byteSize: number;
  existingPhotosCount: number;
  width: number;
  height: number;
}): PhotoValidationResult {
  if (input.existingPhotosCount >= MAX_PHOTOS_PER_DAY) {
    return {
      ok: false,
      code: 'DAILY_PHOTO_LIMIT_REACHED',
      message: `Each day holds up to ${MAX_PHOTOS_PER_DAY} photos so your monthly book stays light and fast.`,
      status: 409,
    };
  }

  if (input.mimeType.toLowerCase() !== 'image/webp') {
    return {
      ok: false,
      code: 'INVALID_PHOTO_FORMAT',
      message: 'Photos must be compressed to WebP before uploading.',
      status: 400,
    };
  }

  if (!Number.isFinite(input.byteSize) || input.byteSize <= 0 || input.byteSize > MAX_MEMORY_PHOTO_BYTES) {
    return {
      ok: false,
      code: 'PHOTO_TOO_LARGE',
      message: 'Compressed photo exceeds the 500 KB limit. Try a smaller crop.',
      status: 413,
    };
  }

  if (
    !Number.isFinite(input.width) ||
    !Number.isFinite(input.height) ||
    input.width <= 0 ||
    input.height <= 0 ||
    input.width > 4096 ||
    input.height > 4096
  ) {
    return {
      ok: false,
      code: 'INVALID_PHOTO_DIMENSIONS',
      message: 'Photo dimensions look invalid. Please pick another image.',
      status: 400,
    };
  }

  return { ok: true };
}

/**
 * Builds a deterministic, strictly user-scoped Supabase Storage path inside the private `memories` bucket.
 * Always begins with `${userId}/` so Storage RLS `(storage.foldername(name))[1] = auth.uid()::text` matches.
 */
export function buildMemoryStorageKeys(
  userId: string,
  year: number,
  month: number,
  photoId: string
): { storageKey: string; thumbKey: string } {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  return {
    storageKey: `${userId}/${ym}/${photoId}.webp`,
    thumbKey: `${userId}/${ym}/${photoId}_thumb.webp`,
  };
}

/**
 * Verifies real WebP magic bytes (`RIFF....WEBP`) so spoofed payloads are rejected.
 */
export function hasWebpMagicBytes(buf: Uint8Array): boolean {
  if (buf.length < 12) return false;
  return (
    buf[0] === 0x52 && // R
    buf[1] === 0x49 && // I
    buf[2] === 0x46 && // F
    buf[3] === 0x46 && // F
    buf[8] === 0x57 && // W
    buf[9] === 0x45 && // E
    buf[10] === 0x42 && // B
    buf[11] === 0x50 // P
  );
}

export interface BookshelfCalendarCell {
  date: string | null; // YYYY-MM-DD
  dayNum: number | null;
  isSunday: boolean;
  day: MemoryDayRecord | null;
}

/**
 * Builds a Monday-first monthly calendar grid populated with each day's memory entry & photos.
 */
export function buildBookshelfCalendarGrid(
  year: number,
  month: number,
  days: readonly MemoryDayRecord[]
): BookshelfCalendarCell[] {
  const dayMap = new Map<string, MemoryDayRecord>();
  for (const d of days) {
    dayMap.set(d.memoryDate, d);
  }

  const firstDayUtc = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // Monday = 0 .. Sunday = 6
  const leadingBlanks = (firstDayUtc.getUTCDay() + 6) % 7;

  const cells: BookshelfCalendarCell[] = [];
  for (let i = 0; i < leadingBlanks; i++) {
    cells.push({ date: null, dayNum: null, isSunday: false, day: null });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const weekdayMonFirst = (leadingBlanks + d - 1) % 7;
    cells.push({
      date: dateStr,
      dayNum: d,
      isSunday: weekdayMonFirst === 6,
      day: dayMap.get(dateStr) ?? null,
    });
  }

  // Pad trailing blanks to finish the final 7-column week cleanly
  while (cells.length % 7 !== 0) {
    cells.push({ date: null, dayNum: null, isSunday: false, day: null });
  }

  return cells;
}

/**
 * Computes shelf totals for a year (how many books have memories, total days captured, total photos).
 */
export function computeShelfYearStats(books: readonly MemoryBookSummary[]): {
  activeBooksCount: number;
  totalDaysCount: number;
  totalPhotosCount: number;
  favoriteDaysCount: number;
} {
  let activeBooksCount = 0;
  let totalDaysCount = 0;
  let totalPhotosCount = 0;
  let favoriteDaysCount = 0;

  for (const book of books) {
    if (book.photoCount > 0 || book.dayCount > 0 || book.hasCustomMeta) {
      activeBooksCount += 1;
    }
    totalDaysCount += book.dayCount;
    totalPhotosCount += book.photoCount;
    favoriteDaysCount += book.favoriteCount;
  }

  return {
    activeBooksCount,
    totalDaysCount,
    totalPhotosCount,
    favoriteDaysCount,
  };
}
