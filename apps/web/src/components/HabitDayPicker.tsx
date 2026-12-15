import React from 'react';

import { cn } from '../lib/cn';
import { WEEKDAY_SHORT, describeHabitDays } from '@chestlist/domain/habits';

const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface HabitDayPickerProps {
  /** Picked weekdays, 0 = Sunday; empty = every day. */
  value: number[];
  onChange: (days: number[]) => void;
  label?: string;
  compact?: boolean;
}

/** Pick days (ADR-041): seven toggles, Sunday first. No day picked means every day. */
export const HabitDayPicker: React.FC<HabitDayPickerProps> = ({
  value,
  onChange,
  label = 'Days',
  compact = false,
}) => {
  const toggle = (day: number) => {
    const next = value.includes(day) ? value.filter((d) => d !== day) : [...value, day];
    onChange(next.length === 7 ? [] : next.sort((a, b) => a - b));
  };
  const summary = describeHabitDays(value.length ? value : null);

  return (
    <div role="group" aria-label={`${label}: ${summary}`} className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-extrabold text-[var(--c-tertiary)]">{label}</span>
        <span className="text-[11px] font-bold text-[var(--c-muted)]" aria-live="polite">
          {summary}
        </span>
      </div>
      <div className="flex gap-1.5">
        {WEEKDAY_LETTER.map((letter, day) => {
          const on = value.includes(day);
          return (
            <button
              key={WEEKDAY_SHORT[day]}
              type="button"
              aria-pressed={on}
              aria-label={WEEKDAY_NAME[day]}
              title={WEEKDAY_NAME[day]}
              onClick={() => toggle(day)}
              className={cn(
                'flex-1 rounded-full border text-xs font-extrabold cursor-pointer transition-colors',
                compact ? 'h-8 min-w-8' : 'h-10 min-w-10',
                on
                  ? 'bg-[var(--c-primary-btn)] text-white border-transparent'
                  : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border-strong)] hover:bg-[var(--c-soft)]'
              )}
            >
              {letter}
            </button>
          );
        })}
      </div>
    </div>
  );
};
