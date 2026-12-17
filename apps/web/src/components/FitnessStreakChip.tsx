import React from 'react';
import { Flame } from 'lucide-react';

import type { FitnessStreakSummary } from '@chestlist/domain/types';

import { cn } from '../lib/cn';

interface FitnessStreakChipProps {
  streak: FitnessStreakSummary;
  onClick: () => void;
  className?: string;
}

function chipCopy(streak: FitnessStreakSummary): { title: string; hint: string } {
  if (streak.currentStreak === 0) {
    return {
      title: 'Start a walking streak',
      hint: `${streak.goalSteps.toLocaleString('en-US')} steps or a walk today`,
    };
  }
  const title = `${streak.currentStreak}-day walk streak`;
  if (streak.todayDone) return { title, hint: 'Today counted' };
  return { title, hint: 'Walk today to keep it' };
}

/**
 * Overview 🔥 walking streak pill (ADR-027). Filled flame once today counts; outlined while the
 * streak is still waiting on today's walk.
 */
export const FitnessStreakChip: React.FC<FitnessStreakChipProps> = ({
  streak,
  onClick,
  className,
}) => {
  const { title, hint } = chipCopy(streak);
  const lit = streak.todayDone;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-2 h-11 pl-2 pr-3.5 rounded-full border transition-all cursor-pointer',
        lit
          ? 'bg-[var(--c-primary-soft)] border-[var(--c-primary-btn)]/40 hover:brightness-[0.98]'
          : 'bg-[var(--c-card-pure)] border-[var(--c-border-strong)] hover:bg-[var(--c-soft)]',
        className
      )}
    >
      <span
        className={cn(
          'inline-flex h-7 w-7 items-center justify-center rounded-full',
          lit
            ? 'bg-[var(--c-primary-btn)] text-white'
            : 'bg-[var(--c-soft)] text-[var(--c-primary-ink)]'
        )}
      >
        <Flame className={cn('w-4 h-4', lit && 'fill-current')} strokeWidth={2.25} />
      </span>
      <span className="flex flex-col items-start leading-tight text-left">
        <span className="text-[13px] font-extrabold text-[var(--c-tertiary)] tabular-numbers">
          {title}
        </span>
        <span className="text-[12px] font-bold text-[var(--c-muted)]">{hint}</span>
      </span>
      {/* Visible text stays the accessible name (WCAG 2.5.3); this only adds where it goes. */}
      <span className="sr-only">, opens Energy &amp; Cycle</span>
    </button>
  );
};
