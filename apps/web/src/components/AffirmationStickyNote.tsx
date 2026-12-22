import React, { useEffect, useState } from 'react';
import { Check, Pencil, Pin, Shuffle, Sparkles, X } from 'lucide-react';
import {
  affirmationDayFor,
  msUntilAffirmationReset,
  nextAffirmation,
  resolveDailyAffirmation,
} from '@chestlist/domain/affirmations';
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
 * Displays the day's affirmation like a real warm yellow sticky note pinned on the board.
 * With nothing saved, it shows the automatic affirmation for that date (ADR-045), which changes
 * at 7:00 AM Manila time and refreshes by itself on an open page;
 * "New one" pins the next one, and Edit lets her write her own.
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
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setTimeout(() => setNowMs(Date.now()), msUntilAffirmationReset(Date.now()) + 1000);
    return () => window.clearTimeout(timer);
  }, [nowMs]);
  const autoDay = affirmationDayFor(selectedDate, nowMs);
  const shown = resolveDailyAffirmation(affirmation, autoDay);

  const openEditor = () => {
    setDraft(shown.text);
    setIsEditing(true);
  };

  const pin = async (text: string, message: string) => {
    if (saving) return;
    setSaving(true);
    try {
      await saveDailyPlan(selectedDate, { affirmation: text });
      setIsEditing(false);
      await onSaved();
      showToast?.(message);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save affirmation.');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    const trimmed = draft.trim();
    await pin(
      trimmed,
      trimmed ? 'Affirmation pinned to your sticky note!' : 'Back to today’s automatic affirmation.'
    );
  };

  const handleNewOne = async () => {
    await pin(nextAffirmation(autoDay, shown.text), 'New affirmation pinned for today.');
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
          <span className="text-[12px] font-extrabold text-[var(--c-sticky-muted)]">
            Daily Affirmation
          </span>
        </div>

        {!isEditing ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleNewOne()}
              disabled={saving}
              className="inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-full text-[12px] font-extrabold bg-[var(--c-sticky-pill)] hover:opacity-90 text-[var(--c-sticky-ink)] border border-[var(--c-sticky-border)] transition-opacity cursor-pointer disabled:opacity-50"
              aria-label={saving ? undefined : 'New one: another affirmation for today'}
            >
              <Shuffle className="w-3 h-3" aria-hidden="true" />
              <span>{saving ? 'Pinning...' : 'New one'}</span>
            </button>
            <button
              type="button"
              onClick={openEditor}
              className="inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-full text-[12px] font-extrabold bg-[var(--c-sticky-pill)] hover:opacity-90 text-[var(--c-sticky-ink)] border border-[var(--c-sticky-border)] transition-opacity cursor-pointer"
              aria-label="Edit daily affirmation"
            >
              <Pencil className="w-3 h-3" aria-hidden="true" />
              <span>Edit</span>
            </button>
          </div>
        ) : (
          <span className="text-[12px] font-bold tabular-numbers text-[var(--c-sticky-muted)]">
            {draft.length}/280
          </span>
        )}
      </div>

      {/* Body: Pinned Sticky Note Display OR Inline Edit Mode */}
      {!isEditing ? (
        <button
          type="button"
          onClick={openEditor}
          className="w-full text-left group cursor-pointer pr-4"
          title="Tap to edit your daily affirmation"
        >
          <p className="text-sm sm:text-base font-extrabold leading-relaxed text-[var(--c-sticky-ink)] whitespace-pre-wrap break-words">
            “{shown.text}”
          </p>
          <p className="text-[12px] font-bold text-[var(--c-sticky-muted)] mt-2 inline-flex items-center gap-1 group-hover:underline">
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            <span>
              {shown.isAuto
                ? 'Today’s affirmation · tap to make it yours'
                : `Pinned for ${selectedDate} · tap to edit`}
            </span>
          </p>
        </button>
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
            placeholder="Write your own, or leave it empty for today’s automatic affirmation..."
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
              className="px-3.5 py-1.5 rounded-[10px] text-xs font-extrabold bg-[var(--c-sticky-ink)] hover:opacity-90 text-[var(--c-sticky-bg)] inline-flex items-center gap-1 shadow-xs cursor-pointer disabled:opacity-50"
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
