import React, { useEffect, useId, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { WORK_KEY_RE, findSameBook, type BookGenre, type BookSearchResult } from '@chestlist/domain/books';
import { BOOK_STATUSES, BOOK_STATUS_LABEL, type Book, type BookStatus } from '@chestlist/domain/pursuits';
import { StitchButton } from '../../components/ui';
import { searchBooks, type BookDraft } from '../../services/pursuits';
import { cn } from '../../lib/cn';
import { BookCover, GenrePicker, GenreTags } from './BookPieces';

type CatalogLink = Pick<BookDraft, 'coverId' | 'workKey' | 'hardcoverId' | 'coverUrl'>;
const NO_LINK: CatalogLink = { coverId: null, workKey: null, hardcoverId: null, coverUrl: null };
const MIN_QUERY = 3;
const PAUSE_MS = 400;

function useDebounced(value: string, ms: number): string {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return late;
}

/**
 * Add a book (ADR-065). Typing a title looks it up in Open Library and Hardcover; picking a match fills in the
 * rest. Everything can also be typed by hand, so a missing book or a failed search never blocks her.
 */
export const AddBookForm: React.FC<{ books: Book[]; onAdd: (draft: BookDraft) => Promise<boolean> }> = ({ books, onAdd }) => {
  const listId = useId();
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [pages, setPages] = useState('');
  const [status, setStatus] = useState<BookStatus>('reading');
  const [genres, setGenres] = useState<BookGenre[]>([]);
  /** What the picked result is in the catalogues, so its cover and description can be found again. */
  const [link, setLink] = useState<CatalogLink>(NO_LINK);
  const [busy, setBusy] = useState(false);
  /** Results show while she types, and close once she picks one or presses Escape. */
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const typed = title.trim();
  const query = useDebounced(typed, PAUSE_MS);
  const enabled = open && query.length >= MIN_QUERY && typed.length >= MIN_QUERY;
  const search = useQuery({
    queryKey: ['book-search', query.toLowerCase()],
    queryFn: ({ signal }) => searchBooks(query, signal),
    enabled,
    staleTime: 60 * 60 * 1000,
    retry: false,
    placeholderData: keepPreviousData,
  });
  const showing = open && typed.length >= MIN_QUERY;
  const waiting = showing && (query !== typed || search.isFetching);
  const results = showing && !search.isError ? (search.data ?? []) : [];
  const same = typed ? findSameBook(books, typed, author.trim() || null) : null;

  const message = !showing
    ? ''
    : waiting
      ? 'Searching…'
      : search.isError
        ? search.error.message
        : results.length
          ? `${results.length} ${results.length === 1 ? 'match' : 'matches'}. Pick one to fill in the details.`
          : 'No match found. You can still type the details yourself.';

  const pick = (r: BookSearchResult) => {
    setTitle(r.title);
    setAuthor(r.author ?? '');
    setPages(r.totalPages ? String(r.totalPages) : '');
    setGenres(r.genres);
    setLink({
      coverId: r.coverId,
      workKey: WORK_KEY_RE.test(r.key) ? r.key : null,
      hardcoverId: r.hardcoverId,
      coverUrl: r.coverUrl,
    });
    setOpen(false);
    setActive(-1);
  };
  const clear = () => {
    setTitle('');
    setAuthor('');
    setPages('');
    setGenres([]);
    setLink(NO_LINK);
    setOpen(false);
    setActive(-1);
  };

  const field = 'flex flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]';
  return (
    <form
      aria-label="Add a book"
      className="sk-card flex flex-wrap items-end gap-3 rounded-[24px] border bg-[var(--c-card)] p-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!typed || busy) return;
        const n = Number(pages);
        setBusy(true);
        void onAdd({
          title: typed,
          author: author.trim() || null,
          totalPages: Number.isInteger(n) && n > 0 ? Math.min(n, 5000) : null,
          status,
          genres,
          ...link,
        }).then((ok) => {
          setBusy(false);
          if (ok) clear();
        });
      }}
    >
      <h3 className="w-full font-display text-[18px] text-[var(--c-tertiary)]">Add a book</h3>
      <div className="flex w-full items-end gap-3">
        {(link.coverId || link.coverUrl) && <BookCover title={title} {...link} className="h-[72px] w-12" />}
        <label className={cn(field, 'min-w-0 flex-1')}>
          Title
          <span className="relative block">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--c-muted)]" />
            <input
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={active >= 0 && results[active] ? `${listId}-${active}` : undefined}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setActive(-1);
                setOpen(true);
                if (!e.target.value.trim()) {
                  setLink(NO_LINK);
                  setGenres([]);
                }
              }}
              onKeyDown={(e) => {
                if (!results.length) return;
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const step = e.key === 'ArrowDown' ? 1 : -1;
                  setActive((a) => (a < 0 && step < 0 ? results.length - 1 : (a + step + results.length) % results.length));
                } else if (e.key === 'Enter' && results[active]) {
                  e.preventDefault();
                  pick(results[active]);
                } else if (e.key === 'Escape') {
                  setOpen(false);
                  setActive(-1);
                }
              }}
              maxLength={140}
              autoComplete="off"
              placeholder="Search a title, or type your own"
              className="chest-input w-full py-2 pl-9 pr-3 text-[14px]"
            />
          </span>
        </label>
      </div>
      <div className={cn('w-full', !message && 'sr-only')}>
        <p role="status" className="text-[12px] font-semibold text-[var(--c-muted)]">
          {message}
        </p>
        <ul
          id={listId}
          role="listbox"
          aria-label="Matching books"
          hidden={!results.length}
          className="mt-2 divide-y divide-[var(--c-border)] rounded-[16px] border border-[var(--c-border)] bg-[var(--c-card-pure)]"
        >
          {results.map((r, i) => {
            const mine = findSameBook(books, r.title, r.author);
            return (
              <li
                key={r.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(r)}
                className={cn('flex min-h-[72px] cursor-pointer items-center gap-3 px-3 py-2 hover:bg-[var(--c-soft)]', i === active && 'bg-[var(--c-soft)]')}
              >
                <BookCover title={r.title} coverId={r.coverId} coverUrl={r.coverUrl} className="h-14 w-10" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-bold leading-snug text-[var(--c-tertiary)] line-clamp-2">{r.title}</span>{' '}
                  <span className="block truncate text-[12px] font-semibold text-[var(--c-muted)]">
                    {[r.author, r.year, r.totalPages ? `${r.totalPages} pages` : null].filter(Boolean).join(' · ')}
                  </span>{' '}
                  {mine ? (
                    <span className="block text-[12px] font-semibold text-[var(--c-secondary-ink)]">On your {BOOK_STATUS_LABEL[mine.status]} shelf</span>
                  ) : (
                    <GenreTags genres={r.genres} className="mt-1" />
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        {results.length > 0 && <p className="mt-1 text-[12px] font-semibold text-[var(--c-muted)]">Book details from {results.some((r) => r.hardcoverId) ? 'Open Library and Hardcover' : 'Open Library'}</p>}
      </div>
      <label className={cn(field, 'min-w-[140px] flex-1')}>
        Author (optional)
        <input value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={100} autoComplete="off" className="chest-input px-3 py-2 text-[14px]" />
      </label>
      <label className={cn(field, 'w-[96px]')}>
        Pages
        <input value={pages} onChange={(e) => setPages(e.target.value)} inputMode="numeric" autoComplete="off" className="chest-input px-3 py-2 text-[14px] tabular-numbers" />
      </label>
      <label className={cn(field, 'w-[150px]')}>
        Shelf
        <select value={status} onChange={(e) => setStatus(e.target.value as BookStatus)} className="chest-input px-3 py-2 text-[14px]">
          {BOOK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {BOOK_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      <GenrePicker value={genres} onChange={setGenres} />
      <p role="status" className={cn('w-full text-[13px] font-bold text-[var(--c-secondary-ink)]', (!same || showing) && 'sr-only')}>
        {same && !showing ? `This is already on your ${BOOK_STATUS_LABEL[same.status]} shelf.` : ''}
      </p>
      <StitchButton type="submit" disabled={busy || !typed}>
        {same ? 'Add it again' : 'Add book'}
      </StitchButton>
    </form>
  );
};
