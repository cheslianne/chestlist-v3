import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Minus, Pencil, Plus, Quote, Trash2 } from 'lucide-react';
import { StitchButton, StitchProgressTrack, ConfirmDeleteButton } from '../../components/ui';
import { BOOK_GENRES, finishEstimate, type BookGenre } from '@chestlist/domain/books';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  BOOK_STATUSES,
  BOOK_STATUS_LABEL,
  bookPercent,
  readingStats,
  type Book,
  type BookStatus,
} from '@chestlist/domain/pursuits';
import {
  addBook,
  addQuote,
  deleteBook,
  deleteQuote,
  fetchLibrary,
  setBookPage,
  setReadingGoal,
  updateBook,
} from '../../services/pursuits';
import { springSoft } from '../../lib/motion';
import { AddBookForm } from './AddBookForm';
import { BookDetailsDialog, BookPreviewDialog, CoverButton, GenreButton, GenreTags, Stars } from './BookPieces';

const longDate = (date: string, thisYear: number) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
    ...(date.startsWith(String(thisYear)) ? {} : { year: 'numeric' }),
  });

const libKey = (year: number) => ['library', year] as const;

/**
 * Library (ADR-064), its own space in the sidebar: what she's reading, a page counter that logs pages per day,
 * saved quotes, and a yearly goal. Shelves for want to read, finished and stopped books,
 * with genres to filter by (ADR-065).
 */
export const LibraryView: React.FC<{ showToast?: (message: string) => void }> = ({ showToast }) => {
  const qc = useQueryClient();
  const today = getManilaDateString();
  const year = Number(today.slice(0, 4));
  const lib = useQuery({ queryKey: libKey(year), queryFn: () => fetchLibrary(year) });
  const refresh = () => qc.invalidateQueries({ queryKey: libKey(year) });

  const books = lib.data?.books ?? [];
  const stats = readingStats(year, books, lib.data?.logs ?? [], today);
  const goal = lib.data?.goalBooks ?? null;
  const reading = books.filter((b) => b.status === 'reading');
  const shelved = books.filter((b) => b.status !== 'reading');
  const usedGenres = BOOK_GENRES.filter((g) => shelved.some((b) => b.genres.includes(g)));
  const [genreFilter, setGenreFilter] = useState<BookGenre | null>(null);
  // Falls back to every book when the last one of that genre is gone.
  const genre = genreFilter && usedGenres.includes(genreFilter) ? genreFilter : null;
  const shelves: { status: BookStatus; books: Book[] }[] = (['want', 'finished', 'dropped'] as const).map(
    (status) => ({ status, books: shelved.filter((b) => b.status === status && (!genre || b.genres.includes(genre))) })
  );
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = books.find((b) => b.id === previewId) ?? null;
  const [details, setDetails] = useState<{ book: Book; justFinished: boolean } | null>(null);
  /** What opened a dialog, so closing it returns the keyboard there. */
  const opener = useRef<HTMLElement | null>(null);
  const rememberOpener = () => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  };
  const returnFocus = () => {
    if (opener.current?.isConnected) opener.current.focus();
  };
  const openPreview = (id: string) => {
    rememberOpener();
    setPreviewId(id);
  };
  const openDetails = (book: Book, justFinished = false) => {
    rememberOpener();
    setDetails({ book, justFinished });
  };

  const run = async (fn: () => Promise<unknown>, fail: string) => {
    try {
      await fn();
      await refresh();
      return true;
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : fail);
      return false;
    }
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-[26px] leading-tight sm:text-[34px] text-[var(--c-tertiary)]">Library</h1>
        <p className="text-[13px] font-semibold text-[var(--c-muted)]">
          Books you're reading, the pages you read each day, and lines worth keeping.
        </p>
      </header>

      <section aria-label={`Reading in ${year}`} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <GoalTile year={year} finished={stats.booksFinished} goal={goal} onSave={(n) => void run(() => setReadingGoal(year, n), 'Could not save your goal.')} />
        <Stat label="Pages this year" value={stats.pagesThisYear.toLocaleString('en-PH')} />
        <Stat label="Reading days" value={String(stats.readingDays)} />
        <Stat label="Day streak" value={String(stats.streak)} />
      </section>

      <section aria-labelledby="reading-now" className="sk-card rounded-[24px] border bg-[var(--c-card)] p-5">
        <h3 id="reading-now" className="font-display text-[20px] text-[var(--c-tertiary)]">
          Reading now
        </h3>
        {lib.isLoading ? (
          <p className="mt-3 text-[13px] font-semibold text-[var(--c-muted)]">Loading your books…</p>
        ) : reading.length === 0 ? (
          <p className="mt-3 text-[13px] font-semibold text-[var(--c-muted)]">
            Nothing open right now. Add a book below and set it to Reading.
          </p>
        ) : (
          <ul className="mt-4 space-y-4">
            <AnimatePresence initial={false}>
              {reading.map((b) => (
                <motion.li key={b.id} layout transition={springSoft} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
                  <ReadingCard
                    book={b}
                    finishOn={finishEstimate(b, lib.data?.logs ?? [], today)}
                    onPreview={() => openPreview(b.id)}
                    onEditGenres={() => openDetails(b)}
                    onPage={async (page) => {
                      try {
                        const saved = await setBookPage(b.id, page);
                        await refresh();
                        if (saved.status === 'finished') openDetails(saved, true);
                      } catch (err) {
                        showToast?.(err instanceof Error ? err.message : 'Could not save your page.');
                      }
                    }}
                    onQuote={(text, page) => run(() => addQuote(b.id, text, page), 'Could not save the quote.')}
                    onStatus={async (status) => {
                      const ok = await run(() => updateBook(b.id, { status }), 'Could not update the book.');
                      if (ok && status === 'finished') openDetails(b, true);
                    }}
                    onDelete={() => run(() => deleteBook(b.id), 'Could not remove the book.')}
                  />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </section>

      <AddBookForm books={books} onAdd={(draft) => run(() => addBook(draft), 'Could not add the book.')} />

      {usedGenres.length > 0 && (
        <div role="group" aria-label="Show one genre" className="flex flex-wrap gap-2">
          {[null, ...usedGenres].map((g) => (
            <GenreButton key={g ?? 'all'} genre={g} on={genre === g} tinted={!genre || genre === g} onClick={() => setGenreFilter(g)} />
          ))}
        </div>
      )}

      {shelves.map(({ status, books: shelf }) =>
        shelf.length === 0 ? null : (
          <section key={status} aria-label={BOOK_STATUS_LABEL[status]} className="sk-card rounded-[24px] border bg-[var(--c-card)] p-5">
            <h3 className="font-display text-[18px] text-[var(--c-tertiary)]">
              {BOOK_STATUS_LABEL[status]} <span className="text-[14px] font-bold text-[var(--c-muted)]">({shelf.length})</span>
            </h3>
            <ul className="mt-3 divide-y divide-[var(--c-border)]">
              {shelf.map((b) => (
                <li key={b.id} className="flex min-h-12 flex-wrap items-center gap-3 py-2">
                  <CoverButton title={b.title} coverId={b.coverId} onClick={() => openPreview(b.id)} className="h-14 w-10" />
                  <span className="min-w-[160px] flex-1">
                    <span className="block text-[14px] leading-snug line-clamp-2 font-bold text-[var(--c-tertiary)]">{b.title}</span>
                    <span className="block truncate text-[12px] font-semibold text-[var(--c-muted)]">
                      {[b.author, b.finishedOn && status === 'finished' ? `finished ${b.finishedOn}` : null].filter(Boolean).join(' · ')}
                    </span>
                    <GenreTags genres={b.genres} className="mt-1.5" />
                    {b.review && status === 'finished' && (
                      <span className="mt-1 block text-[13px] text-[var(--c-tertiary)] [overflow-wrap:anywhere]">{b.review}</span>
                    )}
                  </span>
                  {status === 'finished' && (
                    <Stars value={b.rating} label={b.title} onChange={(rating) => void run(() => updateBook(b.id, { rating }), 'Could not save the rating.')} />
                  )}
                  {status !== 'finished' && (
                    <StitchButton variant="ghost" size="sm" onClick={() => void run(() => updateBook(b.id, { status: 'reading' }), 'Could not update the book.')}>
                      {status === 'want' ? 'Start reading' : 'Pick up again'}
                    </StitchButton>
                  )}
                  <button
                    type="button"
                    onClick={() => openDetails(b)}
                    aria-label={`Edit ${b.title}`}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <ConfirmDeleteButton itemLabel={`book: ${b.title}`} onConfirm={() => void run(() => deleteBook(b.id), 'Could not remove the book.')} />
                </li>
              ))}
            </ul>
          </section>
        )
      )}

      {(lib.data?.quotes.length ?? 0) > 0 && (
        <section aria-labelledby="quotes-heading" className="sk-card rounded-[24px] border bg-[var(--c-card)] p-5">
          <h3 id="quotes-heading" className="font-display text-[18px] text-[var(--c-tertiary)]">
            Saved quotes
          </h3>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {lib.data!.quotes.map((q) => {
              const book = books.find((b) => b.id === q.bookId);
              return (
                <li key={q.id} className="relative rounded-[16px] border border-[var(--c-border)] bg-[var(--c-card-pure)] p-4 pr-12">
                  <Quote aria-hidden="true" className="mb-1 h-4 w-4 text-[var(--c-muted)]" />
                  <p className="font-display text-[15px] leading-snug text-[var(--c-tertiary)]">{q.quote}</p>
                  <p className="mt-2 text-[12px] font-bold text-[var(--c-muted)]">
                    {book?.title ?? 'A book'}
                    {q.page ? `, page ${q.page}` : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() => void run(() => deleteQuote(q.id), 'Could not remove the quote.')}
                    aria-label="Remove this quote"
                    className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {preview && (
        <BookPreviewDialog
          book={preview}
          quotes={(lib.data?.quotes ?? []).filter((q) => q.bookId === preview.id)}
          onClose={() => setPreviewId(null)}
          onClosed={returnFocus}
          onEdit={() => {
            setPreviewId(null);
            setDetails({ book: preview, justFinished: false });
          }}
        />
      )}

      {details && (
        <BookDetailsDialog
          key={details.book.id}
          book={details.book}
          justFinished={details.justFinished}
          onClose={() => setDetails(null)}
          onClosed={returnFocus}
          onSave={(patch) => run(() => updateBook(details.book.id, patch), 'Could not save. Try again.')}
        />
      )}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-[18px] border border-[var(--c-border)] bg-[var(--c-card)] p-4">
    <p className="text-[12px] font-bold text-[var(--c-muted)]">{label}</p>
    <p className="font-display text-[26px] tabular-numbers text-[var(--c-tertiary)]">{value}</p>
  </div>
);

const GoalTile: React.FC<{ year: number; finished: number; goal: number | null; onSave: (n: number | null) => void }> = ({
  year,
  finished,
  goal,
  onSave,
}) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  return (
    <div className="rounded-[18px] border border-[var(--c-border)] bg-[var(--c-card)] p-4">
      <p className="text-[12px] font-bold text-[var(--c-muted)]">Books in {year}</p>
      {editing ? (
        <form
          className="mt-1 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(text);
            onSave(text.trim() === '' ? null : Number.isInteger(n) && n >= 1 && n <= 365 ? n : goal);
            setEditing(false);
          }}
        >
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            inputMode="numeric"
            aria-label={`Reading goal for ${year}, in books`}
            className="chest-input w-16 px-2 py-1 text-[14px] tabular-numbers"
          />
          <StitchButton type="submit" size="sm">Save</StitchButton>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => {
            setText(goal ? String(goal) : '');
            setEditing(true);
          }}
          className="text-left cursor-pointer rounded-[8px] outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
        >
          <span className="font-display text-[26px] tabular-numbers text-[var(--c-tertiary)]">
            {finished}
            {goal ? <span className="text-[16px] text-[var(--c-muted)]"> of {goal}</span> : null}
          </span>
          <span className="block text-[12px] font-bold text-[var(--c-secondary-ink)]">{goal ? 'Change goal' : 'Set a goal'}</span>
        </button>
      )}
    </div>
  );
};

/** − and + step one page; holding either keeps stepping, faster after a moment. Saves after a pause. */
const ReadingCard: React.FC<{
  book: Book;
  /** The day she'd finish at her recent pace. */
  finishOn: string | null;
  onEditGenres: () => void;
  onPreview: () => void;
  onPage: (page: number) => Promise<void>;
  onQuote: (text: string, page: number | null) => Promise<boolean>;
  onStatus: (status: BookStatus) => Promise<void>;
  onDelete: () => Promise<boolean>;
}> = ({ book, finishOn, onEditGenres, onPreview, onPage, onQuote, onStatus, onDelete }) => {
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

  const queueSave = (next: number) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void onPage(next), 700);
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
      if (holdTimer.current) clearTimeout(holdTimer.current);
    },
    []
  );

  const pct = bookPercent({ ...book, currentPage: page });
  const stepBtn =
    'flex h-11 w-11 items-center justify-center rounded-full sk-raised text-[var(--c-tertiary)] cursor-pointer select-none touch-none outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)] active:scale-95 transition-transform';

  return (
    <div className="flex gap-4 rounded-[18px] border border-[var(--c-border)] bg-[var(--c-card-pure)] p-4">
      <CoverButton title={book.title} coverId={book.coverId} onClick={onPreview} className="h-28 w-[72px]" />
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-[1_1_200px]">
            <p className="line-clamp-2 font-display text-[18px] leading-tight text-[var(--c-tertiary)]">{book.title}</p>
            {book.author && <p className="truncate text-[12px] font-semibold text-[var(--c-muted)]">{book.author}</p>}
            <GenreTags genres={book.genres} className="mt-1.5" />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <select
              value={book.status}
              onChange={(e) => void onStatus(e.target.value as BookStatus)}
              aria-label={`Status of ${book.title}`}
              className="chest-input px-2 py-1 text-[12px] font-bold"
            >
              {BOOK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {BOOK_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            <ConfirmDeleteButton itemLabel={`book: ${book.title}`} onConfirm={() => void onDelete()} />
          </div>
        </div>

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
    </div>
  );
};
