import React, { useState } from 'react';
import { Check, Pencil, Pin, Sparkles, X } from 'lucide-react';
import { saveDailyPlan } from '../services/planner';
import { cn } from '../lib/cn';

interface AffirmationStickyNoteProps {
  selectedDate: string;
  affirmation: string;
  onSaved: () => Promise<void>;
  showToast?: (message: string) => void;
  compact?: boolean;
}

/**
 * Tactile pinned sticky-note widget for the user's Daily Affirmation.
 * Displays the saved affirmation like a real warm yellow sticky note pinned on the board,
 * with instant 1-click inline editing.
 */
export const AffirmationStickyNote: React.FC<AffirmationStickyNoteProps> = ({
  selectedDate,
  affirmation,
  onSaved,
  showToast,
  compact = false,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(affirmation);
  const [saving, setSaving] = useState(false);

  const openEditor = () => {
    setDraft(affirmation);
    setIsEditing(true);
  };

  const handleSave = async () => {
    if (saving) return;
    const trimmed = draft.trim();
    setSaving(true);
    try {
      await saveDailyPlan(selectedDate, { affirmation: trimmed });
      setIsEditing(false);
      await onSaved();
      showToast?.(trimmed ? 'Affirmation pinned to your sticky note!' : 'Sticky note cleared.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save affirmation.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={cn(
        'relative rounded-[18px] border transition-transform duration-200',
        'bg-[var(--c-sticky-bg)] border-[var(--c-sticky-border)] text-[var(--c-sticky-ink)]',
        'shadow-[0_10px_24px_-14px_rgba(92,70,18,0.38)]',
        !isEditing && '-rotate-[0.45deg] hover:rotate-0',
        compact ? 'p-4 pt-5' : 'p-5 pt-6'
      )}
    >
      {/* Translucent Washi Tape Strip at Top Center */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 w-20 h-4 rounded-[4px] bg-[var(--c-sticky-tape)] border border-[var(--c-sticky-border)]/60 backdrop-blur-[1px] -rotate-1"
      />

      {/* Subtle Folded Paper Corner */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 w-6 h-6 rounded-tl-[10px] rounded-br-[17px] bg-[var(--c-sticky-fold)] border-t border-l border-[var(--c-sticky-border)]"
      />

      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-1.5">
          <Pin className="w-3.5 h-3.5 text-[var(--c-sticky-muted)] fill-current -rotate-12 shrink-0" />
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-sticky-muted)]">
            Daily Affirmation
          </span>
        </div>

        {!isEditing ? (
          <button
            type="button"
            onClick={openEditor}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-[var(--c-sticky-pill)] hover:opacity-90 text-[var(--c-sticky-ink)] border border-[var(--c-sticky-border)] transition-opacity cursor-pointer"
            aria-label={affirmation ? 'Edit daily affirmation' : 'Write daily affirmation'}
          >
            <Pencil className="w-3 h-3" />
            <span>{affirmation ? 'Edit' : 'Write'}</span>
          </button>
        ) : (
          <span className="text-[10px] font-bold tabular-numbers text-[var(--c-sticky-muted)]">
            {draft.length}/280
          </span>
        )}
      </div>

      {/* Body: Pinned Sticky Note Display OR Inline Edit Mode */}
      {!isEditing ? (
        affirmation.trim() ? (
          <button
            type="button"
            onClick={openEditor}
            className="w-full text-left group cursor-pointer pr-4"
            title="Click to edit your daily affirmation"
          >
            <p className="text-sm sm:text-base font-extrabold leading-relaxed text-[var(--c-sticky-ink)] whitespace-pre-wrap break-words">
              “{affirmation}”
            </p>
            <p className="text-[10px] font-bold text-[var(--c-sticky-muted)] mt-2 inline-flex items-center gap-1 group-hover:underline">
              <Sparkles className="w-3 h-3" />
              <span>Pinned reminder for {selectedDate} · tap to edit</span>
            </p>
          </button>
        ) : (
          <button
            type="button"
            onClick={openEditor}
            className="w-full text-left rounded-[12px] border border-dashed border-[var(--c-sticky-border)] bg-[var(--c-sticky-surface)]/80 px-3.5 py-3 hover:bg-[var(--c-sticky-surface)] transition-colors cursor-pointer"
          >
            <p className="text-xs font-extrabold text-[var(--c-sticky-ink)]">
              Pin a daily affirmation or motivation note here...
            </p>
            <p className="text-[11px] font-semibold text-[var(--c-sticky-muted)] mt-0.5">
              e.g., “I always get what I want when I stay calm and trust my steps.”
            </p>
          </button>
        )
      ) : (
        <div className="space-y-2.5 pr-2">
          <textarea
            rows={3}
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleSave();
              } else if (e.key === 'Escape') {
                setIsEditing(false);
              }
            }}
            maxLength={280}
            placeholder="Write a warm reminder or manifestation to pin for today..."
            aria-label="Daily affirmation sticky note"
            className="w-full rounded-[12px] border border-[var(--c-sticky-border)] bg-[var(--c-sticky-surface)] px-3 py-2 text-xs sm:text-sm font-bold text-[var(--c-sticky-ink)] placeholder:text-[var(--c-sticky-muted)]/70 focus:outline-2 focus:outline-[var(--c-sticky-muted)] leading-relaxed resize-none"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="px-3 py-1.5 rounded-[10px] text-xs font-bold text-[var(--c-sticky-muted)] hover:bg-[var(--c-sticky-pill)] inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="px-3.5 py-1.5 rounded-[10px] text-xs font-extrabold bg-[#A86A14] hover:bg-[#8E580F] text-white inline-flex items-center gap-1 shadow-xs cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span>{saving ? 'Pinning...' : 'Pin note'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
