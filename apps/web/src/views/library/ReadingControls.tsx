import React, { useEffect, useRef, useState } from 'react';
import { Minus, Pencil, Plus, Quote } from 'lucide-react';
import { getManilaDateString } from '@chestlist/domain/dates';
import { BOOK_STATUSES, BOOK_STATUS_LABEL, bookPercent, type Book, type BookStatus } from '@chestlist/domain/pursuits';
import { ConfirmDeleteButton, StitchButton, StitchProgressTrack } from '../../components/ui';

const longDate = (date: string, thisYear: number) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
    ...(date.startsWith(String(thisYear)) ? {} : { year: 'numeric' }),
  });

/** Moves a book to another shelf, or removes it. */
export const ShelfMenu: React.FC<{ book: Book; onStatus: (status: BookStatus) => void; onDelete: () => void }> = ({ book, onStatus, onDelete }) => (
  <div className="flex shrink-0 items-center gap-1">
    <select
      value={book.status}
      onChange={(e) => onStatus(e.target.value as BookStatus)}
      aria-label={`Status of ${book.title}`}
      className="chest-input px-2 py-1 text-[12px] font-bold"
    >
      {BOOK_STATUSES.map((s) => (
        <option key={s} value={s}>
          {BOOK_STATUS_LABEL[s]}
        </option>
      ))}
    </select>
    <ConfirmDeleteButton itemLabel={`book: ${book.title}`} onConfirm={onDelete} />
  </div>
);

/**
 * The page counter, progress and quotes for a book she's reading, in the list and in the preview.
 * − and + step one page; holding either keeps stepping, faster after a moment. Saves after a pause.
 */
export const ReadingControls: React.FC<{
  book: Book;
  /** The day she'd finish at her recent pace. */
  finishOn: string | null;
  onEditGenres: () => void;
  onPage: (page: number) => Promise<void>;
  onQuote: (text: string, page: number | null) => Promise<boolean>;
}> = ({ book, finishOn, onEditGenres, onPage, onQuote }) => {
  const [page, setPage] = useState(book.currentPage);
  const [synced, setSynced] = useState(book.currentPage);
  if (book.currentPage !== synced) {
    setSynced(book.currentPage);
    setPage(book.currentPage);
  }
  const max = book.totalPages ?? 5000;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteText, setQuoteText] = useState('');

  /** The page not saved yet, and the latest way to save it, for when this closes mid-pause. */
  const unsaved = useRef<number | null>(null);
  const save = useRef(onPage);
  useEffect(() => {
    save.current = onPage;
  });

  const queueSave = (next: number) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    unsaved.current = next;
    saveTimer.current = setTimeout(() => {
      unsaved.current = null;
      void save.current(next);
    }, 700);
  };
  const step = (dir: 1 | -1) =>
    setPage((p) => {
      const next = Math.max(0, Math.min(max, p + dir));
      queueSave(next);
      return next;
    });
  const startHold = (dir: 1 | -1) => {
    step(dir);
    let delay = 320;
    const tick = () => {
      step(dir);
      delay = Math.max(40, delay * 0.8);
      holdTimer.current = setTimeout(tick, delay);
    };
    holdTimer.current = setTimeout(tick, 420);
  };
  const stopHold = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
  };
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (unsaved.current != null) void save.current(unsaved.current);
      if (holdTimer.current) clearTimeout(holdTimer.current);
    },
    []
  );

  const pct = bookPercent({ ...book, currentPage: page });
  const stepBtn =
    'flex h-11 w-11 items-center justify-center rounded-full sk-raised text-[var(--c-tertiary)] cursor-pointer select-none touch-none outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)] active:scale-95 transition-transform';

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label="One page back"
          className={stepBtn}
          onPointerDown={() => startHold(-1)}
          onPointerUp={stopHold}
          onPointerLeave={stopHold}
          onPointerCancel={stopHold}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              step(-1);
            }
          }}
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
        <label className="flex items-baseline gap-1 text-[13px] font-bold text-[var(--c-muted)]">
          <span className="sr-only">Page you're on</span>
          <input
            value={page}
            onChange={(e) => {
              const n = Number(e.target.value.replace(/\D/g, ''));
              const next = Math.max(0, Math.min(max, Number.isFinite(n) ? n : 0));
              setPage(next);
              queueSave(next);
            }}
            inputMode="numeric"
            className="chest-input w-20 px-2 py-1.5 text-center font-display text-[22px] tabular-numbers text-[var(--c-tertiary)]"
          />
          {book.totalPages ? <span className="tabular-numbers">of {book.totalPages}</span> : null}
        </label>
        <button
          type="button"
          aria-label="One page forward"
          className={stepBtn}
          onPointerDown={() => startHold(1)}
          onPointerUp={stopHold}
          onPointerLeave={stopHold}
          onPointerCancel={stopHold}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              step(1);
            }
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {pct != null && <StitchProgressTrack value={pct} tone="secondary" label={`${book.title}: ${pct}% read`} />}
      {finishOn && (
        <p className="text-[12px] font-semibold text-[var(--c-muted)]">
          At your pace, you'll finish around {longDate(finishOn, Number(getManilaDateString().slice(0, 4)))}.
        </p>
      )}

      {quoteOpen ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const t = quoteText.trim();
            if (!t) return;
            void onQuote(t, page > 0 ? page : null).then((ok) => {
              if (!ok) return;
              setQuoteText('');
              setQuoteOpen(false);
            });
          }}
        >
          <textarea
            autoFocus
            value={quoteText}
            onChange={(e) => setQuoteText(e.target.value)}
            maxLength={600}
            rows={3}
            aria-label={`Quote from ${book.title}`}
            placeholder="Type the line you want to keep"
            className="chest-input w-full px-3 py-2 text-[14px]"
          />
          <div className="flex gap-2">
            <StitchButton type="submit" size="sm" disabled={!quoteText.trim()}>
              Save quote{page > 0 ? ` (page ${page})` : ''}
            </StitchButton>
            <StitchButton type="button" variant="ghost" size="sm" onClick={() => setQuoteOpen(false)}>
              Cancel
            </StitchButton>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <StitchButton variant="ghost" size="sm" onClick={() => setQuoteOpen(true)}>
            <Quote className="h-4 w-4" aria-hidden="true" />
            <span>Save a quote</span>
          </StitchButton>
          <StitchButton variant="ghost" size="sm" onClick={onEditGenres}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
            <span>Genres</span>
          </StitchButton>
        </div>
      )}
    </div>
  );
};
