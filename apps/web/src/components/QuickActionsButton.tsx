import React, { useEffect, useRef, useState } from 'react';
import { BookHeart, ClipboardCheck, Plus, Wallet, X } from 'lucide-react';
import { useHideOnScroll } from '../hooks/useHideOnScroll';
import { cn } from '../lib/cn';

export type QuickAction = 'expense' | 'checkin' | 'diary';

const ACTIONS: { id: QuickAction; label: string; icon: React.ElementType }[] = [
  { id: 'expense', label: 'Add expense', icon: Wallet },
  { id: 'checkin', label: 'Daily check-in', icon: ClipboardCheck },
  { id: 'diary', label: 'Write diary', icon: BookHeart },
];

/**
 * Always-there "+" for the three everyday actions (ADR-038). Same as the home-screen
 * shortcuts, for launchers that don't show app shortcuts on long-press.
 */
export const QuickActionsButton: React.FC<{
  onSelect: (action: QuickAction) => void;
  /**
   * 'floating' (laptop, md and up): bottom-right corner, slides away while scrolling down.
   * 'dock' (phone): a raised round button inside the bottom bar, so it never covers content (ADR-061).
   */
  placement?: 'floating' | 'dock';
}> = ({ onSelect, placement = 'floating' }) => {
  const inDock = placement === 'dock';
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);
  // Slides away while scrolling down so it never sits on a row; comes back on scroll up,
  // at the top and bottom, and whenever it has keyboard focus.
  const scrollHidden = useHideOnScroll();
  const hidden = scrollHidden && !open && !inDock;
  const menuId = inDock ? 'quick-actions-menu-dock' : 'quick-actions-menu';

  useEffect(() => {
    if (!open) return;
    firstItemRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className={cn(
        inDock
          ? 'relative flex items-center justify-center'
          : 'hidden md:flex fixed z-40 right-6 bottom-6 flex-col items-end gap-2',
        !inDock &&
          'transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none',
        hidden && 'translate-y-[calc(100%+96px)] opacity-0 focus-within:translate-y-0 focus-within:opacity-100'
      )}
    >
      {open && (
        <ul
          id={menuId}
          aria-label="Quick actions"
          className={cn(
            'flex flex-col items-end gap-2',
            inDock && 'absolute bottom-[calc(100%+14px)] right-0 z-50 animate-in fade-in slide-in-from-bottom-2 duration-200'
          )}
        >
          {ACTIONS.map(({ id, label, icon: Icon }, i) => (
            <li key={id}>
              <button
                ref={i === 0 ? firstItemRef : undefined}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSelect(id);
                }}
                className="min-h-11 pl-3 pr-4 rounded-full bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] shadow-[0_8px_20px_-6px_var(--c-shadow)] text-sm font-extrabold text-[var(--c-tertiary)] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer hover:bg-[var(--c-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--c-primary)]"
              >
                <Icon className="w-4 h-4 text-[var(--c-primary-ink)]" aria-hidden="true" />
                {label}
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        ref={toggleRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={
          open ? 'Close quick actions' : 'Quick actions: add expense, check-in, write diary'
        }
        className={cn(
          'rounded-full bg-[var(--c-primary-btn)] text-white grid place-items-center cursor-pointer active:scale-95 transition-transform motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--c-primary)]',
          inDock
            ? 'w-12 h-12 -mt-5 sk-btn ring-4 ring-[var(--c-card-pure)]'
            : 'w-14 h-14 shadow-[0_12px_28px_-8px_var(--c-shadow)]'
        )}
      >
        {open ? (
          <X className={inDock ? 'w-5 h-5' : 'w-6 h-6'} aria-hidden="true" />
        ) : (
          <Plus className={inDock ? 'w-5 h-5' : 'w-6 h-6'} aria-hidden="true" />
        )}
      </button>
    </div>
  );
};
