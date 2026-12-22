import React, { useState } from 'react';
import { Check, Star } from 'lucide-react';
import {
  BOOK_GENRES,
  BOOK_GENRE_LABEL,
  MAX_BOOK_GENRES,
  MAX_REVIEW_LENGTH,
  bookCoverUrl,
  type BookGenre,
} from '@chestlist/domain/books';
import type { Book } from '@chestlist/domain/pursuits';
import { StitchButton, StitchDialog, StitchDialogContent, StitchDialogDescription, StitchDialogTitle } from '../../components/ui';
import { toggleGenre } from '../../services/pursuits';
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

/** The cover from Open Library, or a plain book in one of the app's colours when there is none. */
export const BookCover: React.FC<{ title: string; coverId: number | null; className?: string }> = ({ title, coverId, className }) => {
  const [broken, setBroken] = useState<number | null>(null);
  const src = broken === coverId ? null : bookCoverUrl(coverId);
  return (
    <span
      aria-hidden="true"
      className={cn('relative block shrink-0 overflow-hidden rounded-[3px_8px_8px_3px] shadow-[inset_5px_0_0_var(--c-shadow)]', className)}
      style={{ background: spineFor(title) }}
    >
      {src && (
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(coverId)} className="h-full w-full object-cover" />
      )}
    </span>
  );
};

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
  onSave: (patch: BookDetailsPatch) => Promise<boolean>;
}> = ({ book, justFinished, onClose, onSave }) => {
  const [rating, setRating] = useState(book.rating);
  const [review, setReview] = useState(book.review ?? '');
  const [genres, setGenres] = useState(book.genres);
  const [busy, setBusy] = useState(false);
  const finished = justFinished || book.status === 'finished';
  return (
    <StitchDialog open onOpenChange={(open) => !open && onClose()}>
      <StitchDialogContent className="max-h-[88vh] overflow-y-auto">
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
