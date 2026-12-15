/**
 * Diary month shelf (ADR-035): the diary opens to 12 month "books" for a year (January to
 * December). Each book shows its entry count and a strip of the moods written that month;
 * opening one shows a mood-dot calendar and that month's entries. Zero I/O.
 */

import type { DiaryEntry, DiaryMood } from './types.ts';

export const MONTH_NAMES = [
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

/** Longest mood strip on a book; longer months are sampled evenly so the strip stays readable. */
export const MAX_STRIP_MOODS = 12;

export interface ShelfBook {
  /** 1–12 */
  month: number;
  name: string;
  count: number;
  /** Moods in date order, at most MAX_STRIP_MOODS. */
  strip: DiaryMood[];
}

type ShelfEntry = Pick<DiaryEntry, 'id' | 'date' | 'mood' | 'createdAt'>;

const yearOf = (date: string) => Number(date.slice(0, 4));
const monthOf = (date: string) => Number(date.slice(5, 7));

function byDateThenCreated(a: ShelfEntry, b: ShelfEntry) {
  return a.date.localeCompare(b.date) || a.createdAt - b.createdAt;
}

/** Evenly picks `max` items from a list, always keeping the first and last. */
export function sampleEvenly<T>(items: readonly T[], max: number): T[] {
  if (items.length <= max) return [...items];
  if (max <= 1) return items.slice(0, max);
  const out: T[] = [];
  for (let i = 0; i < max; i += 1) {
    out.push(items[Math.round((i * (items.length - 1)) / (max - 1))]);
  }
  return out;
}

/** The 12 books of a year, January first. Months without entries have count 0. */
export function buildShelf(entries: readonly ShelfEntry[], year: number): ShelfBook[] {
  const inYear = entries.filter((e) => yearOf(e.date) === year).sort(byDateThenCreated);
  return MONTH_NAMES.map((name, i) => {
    const month = i + 1;
    const inMonth = inYear.filter((e) => monthOf(e.date) === month);
    return {
      month,
      name,
      count: inMonth.length,
      strip: sampleEvenly(
        inMonth.map((e) => e.mood),
        MAX_STRIP_MOODS
      ),
    };
  });
}

/** Years to offer in the year switcher: every year with entries plus the current one, newest first. */
export function shelfYears(
  entries: readonly Pick<DiaryEntry, 'date'>[],
  currentYear: number
): number[] {
  const years = new Set<number>([currentYear]);
  for (const e of entries) {
    const y = yearOf(e.date);
    if (Number.isInteger(y) && y > 1900) years.add(y);
  }
  return [...years].sort((a, b) => b - a);
}

/** Entries of one month, newest day first (same order as the full list). */
export function entriesInMonth<T extends ShelfEntry>(
  entries: readonly T[],
  year: number,
  month: number
): T[] {
  return entries
    .filter((e) => yearOf(e.date) === year && monthOf(e.date) === month)
    .sort((a, b) => byDateThenCreated(b, a));
}

export interface CalendarCell {
  /** YYYY-MM-DD, or null for the blank cells before day 1 and after the last day. */
  date: string | null;
  day: number | null;
  /** Moods written that day, in order (a day can have more than one entry). */
  moods: DiaryMood[];
  /** First entry of the day, opened when the day is tapped. */
  firstEntryId: string | null;
}

/** A Monday-first month grid in rows of 7. */
export function monthCalendar(
  entries: readonly ShelfEntry[],
  year: number,
  month: number
): CalendarCell[][] {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // getUTCDay: 0 = Sunday. Shift so Monday = 0.
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const monthEntries = entriesInMonth(entries, year, month).reverse();
  const cells: CalendarCell[] = [];
  for (let i = 0; i < lead; i += 1) {
    cells.push({ date: null, day: null, moods: [], firstEntryId: null });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const onDay = monthEntries.filter((e) => e.date === date);
    cells.push({ date, day, moods: onDay.map((e) => e.mood), firstEntryId: onDay[0]?.id ?? null });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ date: null, day: null, moods: [], firstEntryId: null });
  }
  const rows: CalendarCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}
