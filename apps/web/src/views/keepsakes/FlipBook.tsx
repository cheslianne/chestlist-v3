import React, { useCallback, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface FlipPage {
  key: string;
  /** Short label for the contents list, e.g. "Dec 18". */
  label: string;
  starred?: boolean;
  content: React.ReactNode;
}

const FLIP_MS = 0.75;

/**
 * Photo book with a real 3D page turn (ADR-058). The left page is a contents list; the right
 * page turns around the spine with a gutter shadow and a shade that deepens mid-turn.
 * Reduce motion swaps the turn for a short fade. Arrow keys turn pages when the book has focus.
 */
export const FlipBook: React.FC<{ title: string; pages: FlipPage[] }> = ({ title, pages }) => {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [turn, setTurn] = useState<null | { from: number; to: number }>(null);
  const safeIndex = Math.min(index, Math.max(0, pages.length - 1));

  const go = useCallback(
    (to: number) => {
      if (turn || to === safeIndex || to < 0 || to >= pages.length) return;
      if (reduce) {
        setIndex(to);
        return;
      }
      setTurn({ from: safeIndex, to });
    },
    [turn, safeIndex, pages.length, reduce]
  );

  const forward = turn ? turn.to > turn.from : true;
  // While turning forward the new page waits underneath; turning back, the old page stays underneath.
  const underIndex = turn ? (forward ? turn.to : turn.from) : safeIndex;
  const turningIndex = turn ? (forward ? turn.from : turn.to) : null;

  const page = (i: number) => pages[i]?.content;

  return (
    <div
      className="outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)] rounded-[10px]"
      tabIndex={0}
      role="region"
      aria-roledescription="photo book"
      aria-label={`${title}, page ${safeIndex + 1} of ${pages.length}`}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          go(safeIndex + 1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          go(safeIndex - 1);
        }
      }}
    >
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] sk-paper rounded-[10px]" style={{ perspective: 2200 }}>
        {/* Left page: contents */}
        <div
          className="hidden lg:block relative p-6 rounded-l-[10px]"
          style={{ background: 'linear-gradient(to left, color-mix(in srgb, var(--c-shadow) 55%, transparent), transparent 9%)' }}
        >
          <p className="font-hand text-[26px] leading-tight text-[var(--c-tertiary)]">{title}</p>
          <p className="text-[12px] font-semibold text-[var(--c-muted)] mt-1">
            {pages.length === 1 ? '1 page' : `${pages.length} pages`}
          </p>
          <ol className="mt-4 space-y-0.5">
            {pages.map((p, i) => (
              <li key={p.key}>
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-current={i === safeIndex ? 'page' : undefined}
                  className={cn(
                    'w-full flex items-baseline gap-2 rounded-[6px] px-2 py-1 text-left cursor-pointer',
                    i === safeIndex ? 'bg-[var(--c-primary-soft)]' : 'hover:bg-[var(--c-soft)]'
                  )}
                >
                  <span className="font-hand text-[18px] text-[var(--c-tertiary)]">{p.label}</span>
                  {p.starred && <span aria-label="starred" className="text-[var(--c-sticky-border)]">★</span>}
                  <span aria-hidden="true" className="flex-1 border-b border-dotted border-[var(--c-border-strong)] translate-y-[-4px]" />
                  <span className="text-[12px] font-bold tabular text-[var(--c-muted)]">{i + 1}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>

        {/* Right page stack */}
        <div className="relative min-h-[540px]" style={{ transformStyle: 'preserve-3d' }}>
          {/* gutter shadow on the spine side */}
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-10 z-30 pointer-events-none hidden lg:block"
            style={{ background: 'linear-gradient(to right, color-mix(in srgb, var(--c-shadow) 70%, transparent), transparent)' }}
          />
          {/* page edges peeking under the stack */}
          <span aria-hidden="true" className="absolute -bottom-1 left-2 right-1 h-1.5 rounded-b-[6px] bg-[var(--sk-paper)] shadow-[0_2px_3px_var(--c-shadow)]" />

          <div className="absolute inset-0 bg-[var(--sk-paper)] rounded-r-[10px] p-5 sm:p-6 overflow-y-auto">
            {reduce ? (
              <AnimatePresence mode="wait">
                <motion.div key={safeIndex} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                  {page(safeIndex)}
                </motion.div>
              </AnimatePresence>
            ) : (
              page(underIndex)
            )}
          </div>

          {turningIndex !== null && turn && (
            <motion.div
              key={`${turn.from}-${turn.to}`}
              className="absolute inset-0 z-20 rounded-r-[10px]"
              style={{ transformOrigin: 'left center', transformStyle: 'preserve-3d' }}
              initial={{ rotateY: forward ? 0 : -180 }}
              animate={{ rotateY: forward ? -180 : 0 }}
              transition={{ duration: FLIP_MS, ease: [0.45, 0.05, 0.25, 1] }}
              onAnimationComplete={() => {
                setIndex(turn.to);
                setTurn(null);
              }}
            >
              {/* front of the turning page */}
              <div
                className="absolute inset-0 bg-[var(--sk-paper)] rounded-r-[10px] p-5 sm:p-6 overflow-hidden"
                style={{ backfaceVisibility: 'hidden', boxShadow: '-6px 0 18px -8px var(--c-shadow)' }}
              >
                {page(turningIndex)}
                <motion.span
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none"
                  style={{ background: 'linear-gradient(to left, color-mix(in srgb, var(--c-shadow) 80%, transparent), transparent 70%)' }}
                  initial={{ opacity: forward ? 0 : 0.9 }}
                  animate={{ opacity: forward ? 0.9 : 0 }}
                  transition={{ duration: FLIP_MS }}
                />
              </div>
              {/* back of the turning page: plain paper */}
              <div
                className="absolute inset-0 rounded-l-[10px]"
                style={{
                  backfaceVisibility: 'hidden',
                  transform: 'rotateY(180deg)',
                  background: 'linear-gradient(to left, color-mix(in srgb, var(--c-shadow) 40%, transparent), var(--sk-paper) 30%)',
                }}
              />
            </motion.div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 mt-4">
        <button
          type="button"
          onClick={() => go(safeIndex - 1)}
          disabled={safeIndex === 0 || Boolean(turn)}
          className="sk-raised rounded-[12px] px-3 py-2 text-[13px] font-extrabold text-[var(--c-tertiary)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          Previous page
        </button>
        <span className="text-[13px] font-bold text-[var(--c-muted)] tabular" aria-live="polite">
          Page {safeIndex + 1} of {pages.length}
        </span>
        <button
          type="button"
          onClick={() => go(safeIndex + 1)}
          disabled={safeIndex >= pages.length - 1 || Boolean(turn)}
          className="sk-raised rounded-[12px] px-3 py-2 text-[13px] font-extrabold text-[var(--c-tertiary)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Next page
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
