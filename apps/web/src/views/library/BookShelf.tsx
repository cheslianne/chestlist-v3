import React, { useState } from 'react';
import { motion } from 'motion/react';
import { LibraryBig, List } from 'lucide-react';
import { bookPercent, type Book } from '@chestlist/domain/pursuits';
import { springSoft, stagger } from '../../lib/motion';
import { cn } from '../../lib/cn';
import { BookCover } from './BookPieces';

export type LibraryLayout = 'list' | 'shelf';
const LAYOUT_KEY = 'chestlist_library_layout';

/** List or bookshelf, remembered in this browser. */
export function useLibraryLayout(): [LibraryLayout, (l: LibraryLayout) => void] {
  const [layout, setLayout] = useState<LibraryLayout>(() => {
    try {
      return localStorage.getItem(LAYOUT_KEY) === 'shelf' ? 'shelf' : 'list';
    } catch {
      return 'list';
    }
  });
  return [
    layout,
    (next) => {
      setLayout(next);
      try {
        localStorage.setItem(LAYOUT_KEY, next);
      } catch {
        // Private windows may refuse; the choice still holds for this visit.
      }
    },
  ];
}

export const LayoutSwitch: React.FC<{ value: LibraryLayout; onChange: (l: LibraryLayout) => void }> = ({ value, onChange }) => (
  <div role="group" aria-label="Show books as" className="inline-flex rounded-full bg-[var(--c-soft)] p-1">
    {(
      [
        ['list', 'List', List],
        ['shelf', 'Bookshelf', LibraryBig],
      ] as const
    ).map(([v, label, Icon]) => (
      <button
        key={v}
        type="button"
        aria-pressed={value === v}
        onClick={() => onChange(v)}
        className={cn(
          'inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-extrabold cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
          value === v ? 'bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)]' : 'text-[var(--c-tertiary)]'
        )}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
        {label}
      </button>
    ))}
  </div>
);

/** Real books aren't all one size; the same book always gets the same height. */
const HEIGHTS = [138, 128, 144, 133];
const heightFor = (id: string) => HEIGHTS[[...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % HEIGHTS.length]!;

/**
 * Books standing face-out on wooden shelves (ADR-065). The wood is drawn behind fixed-height rows,
 * so every row of a long shelf gets its own plank. Pressing a book opens its preview.
 */
export const BookShelf: React.FC<{ label: string; books: Book[]; onOpen: (id: string) => void }> = ({ label, books, onOpen }) => (
  <ul aria-label={label} className="book-shelf mt-3">
    {books.map((b, i) => {
      const pct = b.status === 'reading' ? bookPercent(b) : null;
      const height = heightFor(b.id);
      return (
        <motion.li
          key={b.id}
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...springSoft, delay: stagger(i, 0.03) }}
          className="book-shelf__spot"
        >
          <button
            type="button"
            onClick={() => onOpen(b.id)}
            aria-label={`${b.title}${b.author ? ` by ${b.author}` : ''}${pct != null ? `, ${pct}% read` : ''}. Open`}
            title={b.title}
            className="book-shelf__book outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
          >
            <BookCover title={b.title} coverId={b.coverId} coverUrl={b.coverUrl} titled className="book-shelf__cover" height={height} />
            {pct != null && <span aria-hidden="true" className="book-shelf__ribbon" style={{ height: `${18 + pct * 0.7}px` }} />}
          </button>
        </motion.li>
      );
    })}
  </ul>
);
