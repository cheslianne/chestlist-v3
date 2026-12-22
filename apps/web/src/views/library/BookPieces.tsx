import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Star } from 'lucide-react';
import {
  BOOK_GENRES,
  BOOK_GENRE_LABEL,
  MAX_BOOK_GENRES,
  MAX_REVIEW_LENGTH,
  bookCoverUrl,
  type BookGenre,
} from '@chestlist/domain/books';
import { BOOK_STATUS_LABEL, type Book, type BookQuote } from '@chestlist/domain/pursuits';
import { StitchButton, StitchDialog, StitchDialogContent, StitchDialogDescription, StitchDialogTitle } from '../../components/ui';
import { fetchBookDescription, toggleGenre } from '../../services/pursuits';
import { cn } from '../../lib/cn';

/** Book spines take one of the app's own colours, picked from the title so it stays the same. */
const SPINES = [
  'var(--c-primary)',
  'var(--c-secondary)',
  'var(--c-tertiary)',
  'var(--c-water)',
  'var(--c-primary-ink)',
  'var(--c-secondary-ink)',
];
const spineFor = (title: string) =>
  SPINES[[...title].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) >>> 0, 7) % SPINES.length];

/** The cover from Open Library or Hardcover, or a plain book in one of the app's colours when there is none. */
export const BookCover: React.FC<{
  title: string;
  coverId: number | null;
  coverUrl: string | null;
  large?: boolean;
  titled?: boolean;
  height?: number;
  className?: string;
}> = ({
  title,
  coverId,
  coverUrl,
  large = false,
  titled = large,
  height,
  className,
}) => {
  // A picture that fails to load falls through to the next one, then to the plain book.
  const [broken, setBroken] = useState<string[]>([]);
  const src = [bookCoverUrl(coverId, large ? 'L' : 'M'), coverUrl].find((u) => u && !broken.includes(u)) ?? null;
  return (
    <span
      aria-hidden="true"
      className={cn('relative block shrink-0 overflow-hidden rounded-[3px_8px_8px_3px] shadow-[inset_5px_0_0_var(--c-shadow)]', className)}
      style={{ background: spineFor(title), height }}
    >
      {src && (
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken((b) => [...b, src])} className="h-full w-full object-cover" />
      )}
      {titled && !src && (
        <span
          className={cn(
            'absolute flex items-center justify-center rounded-[3px] bg-[var(--c-card-pure)] text-center font-display leading-tight text-[var(--c-tertiary)]',
            large ? 'inset-x-6 top-12 min-h-[84px] px-3 py-4 text-[17px]' : 'left-3 right-2 top-4 min-h-[44px] px-1 py-1.5 text-[11px]'
          )}
        >
          <span className={cn('[overflow-wrap:anywhere]', large ? 'line-clamp-6' : 'line-clamp-4')}>{title}</span>
        </span>
      )}
    </span>
  );
};

/** A cover she can press to see the book up close. */
export const CoverButton: React.FC<{
  title: string;
  coverId: number | null;
  coverUrl: string | null;
  onClick: () => void;
  className?: string;
}> = ({
  title,
  coverId,
  coverUrl,
  onClick,
  className,
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={`Preview ${title}`}
    className="shrink-0 cursor-pointer self-start rounded-[3px_8px_8px_3px] outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)] motion-reduce:transition-none"
  >
    <BookCover title={title} coverId={coverId} coverUrl={coverUrl} className={className} />
  </button>
);

/** Six pastel papers (tokens in index.css); related genres share one so shelves stay calm. */
const ROSE = 'var(--c-tag-rose)';
const LILAC = 'var(--c-tag-lilac)';
const SKY = 'var(--c-tag-sky)';
const SAGE = 'var(--c-tag-sage)';
const BUTTER = 'var(--c-tag-butter)';
const PEACH = 'var(--c-tag-peach)';
const GENRE_PAPER: Record<BookGenre, string> = {
  romance: ROSE,
  young_adult: ROSE,
  fantasy: LILAC,
  poetry: LILAC,
  horror: LILAC,
  sci_fi: SKY,
  study: SKY,
  other_nonfiction: SKY,
  self_help: SAGE,
  faith: SAGE,
  biography: SAGE,
  classics: BUTTER,
  historical: BUTTER,
  business: BUTTER,
  mystery: PEACH,
  comics: PEACH,
  other_fiction: PEACH,
};

/** A small paper tag with cut corners and a punched hole. Without a genre it is plain paper. */
const PaperTag: React.FC<{ genre?: BookGenre; plain?: boolean; ticked?: boolean; big?: boolean; children: React.ReactNode }> = ({
  genre,
  plain = false,
  ticked = false,
  big = false,
  children,
}) => (
  <span className={cn('paper-tag', big && 'paper-tag--big')}>
    <span className="paper-tag__face" style={genre && !plain ? { background: GENRE_PAPER[genre] } : undefined}>
      {children}
      {ticked && <Check aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2.6} />}
    </span>
  </span>
);

/** A book's genres as paper tags. */
export const GenreTags: React.FC<{ genres: BookGenre[]; className?: string }> = ({ genres, className }) =>
  genres.length === 0 ? null : (
    <span className={cn('flex flex-wrap gap-1.5', className)}>
      {genres.map((g) => (
        <React.Fragment key={g}>
          <PaperTag genre={g}>{BOOK_GENRE_LABEL[g]}</PaperTag>{' '}
        </React.Fragment>
      ))}
    </span>
  );

/** A tag she can press: plain paper until chosen, then pastel with a tick. `null` means every genre. */
export const GenreButton: React.FC<{ genre: BookGenre | null; on: boolean; tinted?: boolean; disabled?: boolean; onClick: () => void }> = ({
  genre,
  on,
  tinted = on,
  disabled,
  onClick,
}) => (
  <button
    type="button"
    aria-pressed={on}
    disabled={disabled}
    onClick={onClick}
    className="min-h-9 cursor-pointer rounded-[8px] outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)] disabled:cursor-not-allowed disabled:opacity-50"
  >
    <PaperTag big genre={genre ?? undefined} plain={!tinted} ticked={on}>
      {genre ? BOOK_GENRE_LABEL[genre] : 'All genres'}
    </PaperTag>
  </button>
);

/** Shows the chosen genres; the full list opens on request so the form stays short. */
export const GenrePicker: React.FC<{ value: BookGenre[]; onChange: (g: BookGenre[]) => void; startOpen?: boolean }> = ({
  value,
  onChange,
  startOpen = false,
}) => {
  const [open, setOpen] = useState(startOpen);
  const full = value.length >= MAX_BOOK_GENRES;
  const shown = open ? BOOK_GENRES : value;
  return (
    <div role="group" aria-label="Genres" className="w-full space-y-2">
      <p className="text-[12px] font-bold text-[var(--c-muted)]">
        Genres (up to {MAX_BOOK_GENRES}){full ? '. Remove one to pick another.' : ''}
      </p>
      <div className="flex flex-wrap gap-2">
        {shown.map((g) => {
          const on = value.includes(g);
          return <GenreButton key={g} genre={g} on={on} disabled={!on && full} onClick={() => onChange(toggleGenre(value, g))} />;
        })}
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="min-h-9 cursor-pointer rounded-[8px] px-2 text-[13px] font-bold text-[var(--c-secondary-ink)] underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]">
          {open ? 'Done' : value.length ? 'Change genres' : 'Choose genres'}
        </button>
      </div>
    </div>
  );
};

export const Stars: React.FC<{ value: number | null; label: string; onChange: (n: number | null) => void }> = ({ value, label, onChange }) => (
  <div role="group" aria-label={`Your rating for ${label}`} className="flex">
    {[1, 2, 3, 4, 5].map((n) => (
      <button
        key={n}
        type="button"
        aria-pressed={value != null && n <= value}
        aria-label={`${n} star${n === 1 ? '' : 's'}`}
        onClick={() => onChange(value === n ? null : n)}
        className="flex h-9 w-8 items-center justify-center cursor-pointer rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
      >
        <Star
          aria-hidden="true"
          className={cn('h-4 w-4', value != null && n <= value ? 'fill-[var(--c-primary)] text-[var(--c-primary)]' : 'text-[var(--c-muted)]')}
        />
      </button>
    ))}
  </div>
);

export interface BookDetailsPatch {
  rating?: number | null;
  review?: string | null;
  genres?: BookGenre[];
}

/** After the last page: a rating and one sentence. From a shelf: the same, plus genres. */
export const BookDetailsDialog: React.FC<{
  book: Book;
  justFinished: boolean;
  onClose: () => void;
  /** Runs once the dialog is gone, to put the keyboard back where it was. */
  onClosed: () => void;
  onSave: (patch: BookDetailsPatch) => Promise<boolean>;
}> = ({ book, justFinished, onClose, onClosed, onSave }) => {
  const [rating, setRating] = useState(book.rating);
  const [review, setReview] = useState(book.review ?? '');
  const [genres, setGenres] = useState(book.genres);
  const [busy, setBusy] = useState(false);
  const finished = justFinished || book.status === 'finished';
  return (
    <StitchDialog open onOpenChange={(open) => !open && onClose()}>
      <StitchDialogContent className="max-h-[88vh] overflow-y-auto" onCloseAutoFocus={onClosed}>
        <StitchDialogTitle className="pr-10 font-display text-[22px] leading-tight">
          {justFinished ? `You finished ${book.title}!` : book.title}
        </StitchDialogTitle>
        <StitchDialogDescription className="mt-1 text-[13px] font-semibold text-[var(--c-muted)]">
          {justFinished ? 'What did you think? You can skip this and add it later.' : finished ? 'Your rating, thoughts and genres.' : 'Pick the genres that fit.'}
        </StitchDialogDescription>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            const patch: BookDetailsPatch = {
              ...(finished ? { rating, review: review.trim() || null } : {}),
              ...(justFinished ? {} : { genres }),
            };
            void onSave(patch).then((ok) => (ok ? onClose() : setBusy(false)));
          }}
        >
          {finished && (
            <>
              <Stars value={rating} label={book.title} onChange={setRating} />
              <label className="flex flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
                In one sentence
                <textarea
                  value={review}
                  onChange={(e) => setReview(e.target.value)}
                  maxLength={MAX_REVIEW_LENGTH}
                  rows={2}
                  placeholder="The part you'll remember"
                  className="chest-input px-3 py-2 text-[14px]"
                />
              </label>
            </>
          )}
          {!justFinished && <GenrePicker value={genres} onChange={setGenres} startOpen={!finished} />}
          <div className="flex gap-2">
            <StitchButton type="submit" disabled={busy}>
              Save
            </StitchButton>
            <StitchButton type="button" variant="ghost" onClick={onClose}>
              {justFinished ? 'Skip' : 'Cancel'}
            </StitchButton>
          </div>
        </form>
      </StitchDialogContent>
    </StitchDialog>
  );
};

/** What the book is about, cut to a few lines until she asks for the rest. Quiet when there is none. */
const BookAbout: React.FC<{ bookId: string }> = ({ bookId }) => {
  const about = useQuery({
    queryKey: ['book-description', bookId],
    queryFn: ({ signal }) => fetchBookDescription(bookId, signal),
    staleTime: 24 * 60 * 60 * 1000,
    retry: false,
  });
  const [open, setOpen] = useState(false);
  if (about.isPending) return <p role="status" className="text-[13px] font-semibold text-[var(--c-muted)]">Loading what it's about…</p>;
  if (about.isError) return <p role="status" className="text-[13px] font-semibold text-[var(--c-muted)]">{about.error.message}</p>;
  const { description, source } = about.data;
  if (!description) return <p className="text-[13px] font-semibold text-[var(--c-muted)]">No description found for this one.</p>;
  const long = description.length > 260;
  return (
    <section aria-label="About this book" className="w-full text-left">
      <p className={cn('whitespace-pre-line text-[14px] leading-relaxed text-[var(--c-tertiary)] [overflow-wrap:anywhere]', long && !open && 'line-clamp-5')}>
        {description}
      </p>
      <p className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[12px] font-semibold text-[var(--c-muted)]">
        {long && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="min-h-9 cursor-pointer rounded-[8px] text-[13px] font-bold text-[var(--c-secondary-ink)] underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
          >
            {open ? 'Show less' : 'Read more'}
          </button>
        )}
        <span>From {source}</span>
      </p>
    </section>
  );
};

/** The book up close: a large cover with everything saved about it. */
export const BookPreviewDialog: React.FC<{
  book: Book;
  quotes: BookQuote[];
  onClose: () => void;
  onClosed: () => void;
  onEdit: () => void;
  /** Move to another shelf, or remove. */
  menu: React.ReactNode;
  /** Page counter and quotes while she's reading it. */
  controls: React.ReactNode;
}> = ({
  book,
  quotes,
  onClose,
  onClosed,
  onEdit,
  menu,
  controls,
}) => {
  const facts = [
    BOOK_STATUS_LABEL[book.status],
    book.totalPages
      ? book.status === 'reading'
        ? `page ${book.currentPage} of ${book.totalPages}`
        : `${book.totalPages} pages`
      : null,
    book.rating ? `${book.rating} of 5 stars` : null,
  ].filter(Boolean);
  return (
    <StitchDialog open onOpenChange={(open) => !open && onClose()}>
      <StitchDialogContent className="max-h-[88vh] overflow-y-auto" onCloseAutoFocus={onClosed}>
        <div className="flex flex-col items-center gap-4 pt-4 text-center">
          <BookCover title={book.title} coverId={book.coverId} coverUrl={book.coverUrl} large className="aspect-[2/3] w-[190px]" />
          <div>
            <StitchDialogTitle className="font-display text-[22px] leading-tight">{book.title}</StitchDialogTitle>
            {book.author && <p className="mt-0.5 text-[14px] font-semibold text-[var(--c-muted)]">{book.author}</p>}
            <StitchDialogDescription className="mt-1 text-[13px] font-semibold text-[var(--c-muted)]">{facts.join(' · ')}</StitchDialogDescription>
          </div>
          <GenreTags genres={book.genres} className="justify-center" />
          {(book.workKey || book.coverId || book.hardcoverId) && <BookAbout bookId={book.id} />}
          {book.review && <p className="text-[14px] text-[var(--c-tertiary)] [overflow-wrap:anywhere]">{book.review}</p>}
          {quotes.length > 0 && (
            <ul aria-label="Quotes you saved" className="w-full space-y-2 border-t border-[var(--c-border)] pt-4">
              {quotes.map((q) => (
                <li key={q.id} className="font-display text-[15px] leading-snug text-[var(--c-tertiary)] [overflow-wrap:anywhere]">
                  {q.quote}
                  {q.page ? <span className="block font-sans text-[12px] font-semibold text-[var(--c-muted)]">page {q.page}</span> : null}
                </li>
              ))}
            </ul>
          )}
          {controls && <div className="w-full border-t border-[var(--c-border)] pt-4 text-left">{controls}</div>}
          <div className="flex w-full flex-wrap items-center justify-center gap-2 border-t border-[var(--c-border)] pt-4">
            {menu}
            {!controls && (
              <StitchButton type="button" variant="ghost" size="sm" onClick={onEdit}>
                {book.status === 'finished' ? 'Edit rating and genres' : 'Edit genres'}
              </StitchButton>
            )}
          </div>
        </div>
      </StitchDialogContent>
    </StitchDialog>
  );
};
