import React from 'react';
import { BookOpen, ChevronLeft } from 'lucide-react';

import { MOOD_CONFIGS } from '../../api';
import { StitchButton } from '../../components/ui';
import { buildShelf, MONTH_NAMES, monthCalendar } from '@chestlist/domain/diaryShelf';
import { cn } from '../../lib/cn';
import type { DiaryEntry, DiaryMood } from '@chestlist/domain/types';

/** Stronger shades of the diary mood colours, so small dots and strips stay readable. */
const MOOD_DOT_COLORS: Record<DiaryMood, string> = {
  Happy: '#E2AE1C',
  Calm: '#3F9A6C',
  Excited: '#E07A30',
  Grateful: '#D45D74',
  Inspired: '#8A67C4',
  Tired: '#958B80',
  Anxious: '#4A86CF',
  Sad: '#5868C9',
  Frustrated: '#CF4444',
  Yearning: '#B05E9C',
};
const moodColor = (m: DiaryMood) => MOOD_DOT_COLORS[m] ?? MOOD_DOT_COLORS.Calm;
const moodLabel = (m: DiaryMood) => (MOOD_CONFIGS[m] ?? MOOD_CONFIGS.Calm).label;

interface DiaryShelfProps {
  entries: readonly DiaryEntry[];
  year: number;
  years: readonly number[];
  onYearChange: (year: number) => void;
  onOpenMonth: (month: number) => void;
  /** Today's YYYY-MM, highlighted on the shelf. */
  currentMonthKey: string;
}

/** Twelve month books, January to December (ADR-035). */
export const DiaryShelf: React.FC<DiaryShelfProps> = ({
  entries,
  year,
  years,
  onYearChange,
  onOpenMonth,
  currentMonthKey,
}) => {
  const books = buildShelf(entries, year);
  const total = books.reduce((s, b) => s + b.count, 0);

  return (
    <section aria-labelledby="diary-shelf-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="diary-shelf-heading"
            className="text-sm font-extrabold text-[var(--c-tertiary)] flex items-center gap-1.5"
          >
            <BookOpen className="w-4 h-4 text-[var(--c-primary-ink)]" aria-hidden="true" />
            {year} diary shelf
          </h2>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            {total === 1 ? '1 entry' : `${total} entries`} · open a month to read it
          </p>
        </div>
        <label className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--c-muted)] shrink-0">
          Year
          <select
            value={year}
            onChange={(e) => onYearChange(Number(e.target.value))}
            className="chest-input px-2 py-1 text-xs bg-white cursor-pointer"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ul className="grid grid-cols-3 gap-2">
        {books.map((book) => {
          const isCurrent = `${year}-${String(book.month).padStart(2, '0')}` === currentMonthKey;
          const empty = book.count === 0;
          return (
            <li key={book.month}>
              <button
                type="button"
                onClick={() => onOpenMonth(book.month)}
                aria-label={`${book.name} ${year}, ${book.count === 1 ? '1 entry' : `${book.count} entries`}`}
                className={cn(
                  'w-full h-24 rounded-[12px] border text-left p-2 flex flex-col justify-between',
                  'transition-[transform,background-color] hover:-translate-y-0.5 cursor-pointer',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--c-primary)]',
                  'motion-reduce:transition-none motion-reduce:hover:translate-y-0',
                  empty
                    ? 'bg-[var(--c-soft)] border-[var(--c-border)] opacity-70'
                    : 'bg-[var(--c-card-pure)] border-[var(--c-border-strong)] shadow-xs',
                  isCurrent && 'ring-2 ring-[var(--c-primary)]'
                )}
              >
                <span className="block min-w-0">
                  <span className="block text-xs font-extrabold text-[var(--c-tertiary)] truncate">
                    {book.name.slice(0, 3)}
                    <span className="sr-only">{book.name.slice(3)}</span>
                  </span>
                  <span className="block text-[12px] font-semibold text-[var(--c-muted)] tabular-nums">
                    {empty ? 'No entries' : book.count === 1 ? '1 entry' : `${book.count} entries`}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--c-soft)]"
                >
                  {book.strip.map((m, i) => (
                    <span
                      key={i}
                      className="h-full flex-1"
                      style={{ backgroundColor: moodColor(m) }}
                    />
                  ))}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface DiaryMonthHeaderProps {
  entries: readonly DiaryEntry[];
  year: number;
  month: number;
  selectedEntryId: string | null;
  onBack: () => void;
  onOpenEntry: (entryId: string) => void;
}

/** "Back to shelf", the month title and a mood-dot calendar of the month. */
export const DiaryMonthHeader: React.FC<DiaryMonthHeaderProps> = ({
  entries,
  year,
  month,
  selectedEntryId,
  onBack,
  onOpenEntry,
}) => {
  const rows = monthCalendar(entries, year, month);
  const name = MONTH_NAMES[month - 1];
  const count = rows.flat().reduce((s, c) => s + c.moods.length, 0);

  return (
    <section
      aria-labelledby="diary-month-heading"
      className="chest-card p-3 sm:p-4 bg-white space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <StitchButton size="sm" variant="ghost" onClick={onBack}>
          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Shelf</span>
        </StitchButton>
        <div className="text-right min-w-0">
          <h2 id="diary-month-heading" className="text-sm font-extrabold text-[var(--c-tertiary)]">
            {name} {year}
          </h2>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            {count === 1 ? '1 entry' : `${count} entries`}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center" aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d} className="text-[12px] font-extrabold uppercase text-[var(--c-muted)]">
            {d.slice(0, 2)}
          </span>
        ))}
      </div>
      <ul className="grid grid-cols-7 gap-1" aria-label={`${name} ${year} calendar`}>
        {rows.flat().map((cell, i) => {
          if (cell.day == null) return <li key={`blank-${i}`} aria-hidden="true" />;
          const has = cell.firstEntryId != null;
          const selected =
            has && entries.some((e) => e.date === cell.date && e.id === selectedEntryId);
          const dots = (
            <span className="flex justify-center gap-0.5 h-2" aria-hidden="true">
              {cell.moods.slice(0, 3).map((m, j) => (
                <span
                  key={j}
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: moodColor(m) }}
                />
              ))}
            </span>
          );
          return (
            <li key={cell.date}>
              {has ? (
                <button
                  type="button"
                  onClick={() => onOpenEntry(cell.firstEntryId as string)}
                  aria-label={`${name} ${cell.day}: ${cell.moods.length === 1 ? '1 entry' : `${cell.moods.length} entries`}, ${cell.moods.map(moodLabel).join(', ')}`}
                  aria-pressed={selected}
                  className={cn(
                    'w-full min-h-10 rounded-[10px] border flex flex-col items-center justify-center gap-0.5 cursor-pointer',
                    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--c-primary)]',
                    selected
                      ? 'border-[var(--c-primary)] bg-[var(--c-primary-soft)]'
                      : 'border-[var(--c-border)] bg-[var(--c-card-pure)] hover:bg-[var(--c-soft)]'
                  )}
                >
                  <span className="text-xs font-extrabold text-[var(--c-tertiary)] tabular-nums">
                    {cell.day}
                  </span>
                  {dots}
                </button>
              ) : (
                <span className="w-full min-h-10 rounded-[10px] flex flex-col items-center justify-center gap-0.5">
                  <span className="text-xs font-semibold text-[var(--c-muted)] tabular-nums">
                    {cell.day}
                  </span>
                  <span className="h-2" aria-hidden="true" />
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};
