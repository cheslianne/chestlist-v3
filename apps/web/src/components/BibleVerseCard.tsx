import React, { useMemo, useState } from 'react';
import { BookOpen, Copy, Check, RefreshCw } from 'lucide-react';
import { getBibleVerseForDate } from '@chestlist/domain/bibleVerse';

interface BibleVerseCardProps {
  selectedDate: string;
  showToast?: (message: string) => void;
}

export const BibleVerseCard: React.FC<BibleVerseCardProps> = ({ selectedDate, showToast }) => {
  const [offset, setOffset] = useState(0);
  const [copied, setCopied] = useState(false);

  const verse = useMemo(
    () => getBibleVerseForDate(selectedDate, offset),
    [selectedDate, offset]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`“${verse.text}” — ${verse.reference}`);
      setCopied(true);
      showToast?.('Bible verse copied.');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast?.('Could not copy verse.');
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <BookOpen className="w-4 h-4 text-[var(--c-primary-ink)] shrink-0" />
          <span className="text-xs font-extrabold text-[var(--c-tertiary)] truncate">
            Bible Verse of the Day
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[12px] font-extrabold px-2 py-0.5 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)]">
            {verse.theme}
          </span>
          <button
            type="button"
            onClick={() => setOffset((prev) => prev + 1)}
            title="Show another verse"
            aria-label="Show another Bible verse"
            className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            title="Copy verse"
            aria-label="Copy Bible verse"
            className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] transition-colors cursor-pointer"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[var(--c-secondary-ink)]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      <div className="rounded-[14px] bg-[var(--c-primary-soft)]/55 border border-[var(--c-border)] p-3.5 space-y-2">
        <p className="text-xs sm:text-[13px] font-semibold italic text-[var(--c-tertiary)] leading-relaxed">
          “{verse.text}”
        </p>
        <p className="text-[12px] font-extrabold text-[var(--c-primary-ink)] text-right">
          — {verse.reference}
        </p>
      </div>
    </div>
  );
};
