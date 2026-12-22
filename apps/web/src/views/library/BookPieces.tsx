import React, { useState } from 'react';
import { Star } from 'lucide-react';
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

export const genreText = (genres: BookGenre[]) => genres.map((g) => BOOK_GENRE_LABEL[g]).join(' · ');

const chip =
  'min-h-9 rounded-full px-3 text-[12px] font-extrabold cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)] disabled:cursor-not-allowed disabled:opacity-50';
export const chipClass = (on: boolean) =>
  cn(chip, on ? 'bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)]' : 'bg-[var(--c-soft)] text-[var(--c-tertiary)]');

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
          return (
            <button key={g} type="button" aria-pressed={on} disabled={!on && full} onClick={() => onChange(toggleGenre(value, g))} className={chipClass(on)}>
              {BOOK_GENRE_LABEL[g]}
            </button>
          );
        })}
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn(chip, 'border border-dashed border-[var(--c-border-strong)] text-[var(--c-tertiary)]')}>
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
