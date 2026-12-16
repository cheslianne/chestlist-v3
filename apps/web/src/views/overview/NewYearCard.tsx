import React, { useEffect, useState } from 'react';
import { PartyPopper, Target } from 'lucide-react';

import { StitchButton, StitchCard } from '../../components/ui';
import { getManilaDateString } from '@chestlist/domain/dates';
import { newYearNudgeYear } from '@chestlist/domain/achievementsCravings';
import { fetchLetter } from '../../services/extras';
import { FutureLetterCard } from '../planner/FutureLetterCard';

/**
 * New Year nudge on Overview (Dec 26 – Jan 14): write the letter to future you right here,
 * and jump to Planner → Goals to set the year's goals. Hidden once the letter is sealed.
 */
export const NewYearCard: React.FC<{
  onOpenGoals: (year: number) => void;
  showToast?: (m: string) => void;
}> = ({ onOpenGoals, showToast }) => {
  const year = newYearNudgeYear(getManilaDateString());
  const [letterWritten, setLetterWritten] = useState<boolean | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!year) return;
    let ignore = false;
    fetchLetter(year)
      .then((s) => !ignore && setLetterWritten(s.written))
      .catch(() => !ignore && setLetterWritten(false));
    return () => {
      ignore = true;
    };
  }, [year]);

  if (!year || dismissed || letterWritten !== false) return null;

  return (
    <StitchCard tone="primarySoft" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <PartyPopper className="w-5 h-5 text-[var(--c-primary-ink)] shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">Hello, {year}! 🎆</h2>
            <p className="text-[12px] font-semibold text-[var(--c-tertiary)]">
              Two things to start the year: set your {year} goals, and write a letter that opens
              with your Wrapped on December 1.
            </p>
          </div>
        </div>
        <StitchButton size="sm" variant="ghost" onClick={() => setDismissed(true)}>
          Later
        </StitchButton>
      </div>
      <StitchButton size="sm" variant="outlined" onClick={() => onOpenGoals(year)}>
        <Target className="w-3.5 h-3.5" aria-hidden="true" />
        Set my {year} goals
      </StitchButton>
      <FutureLetterCard
        year={year}
        showToast={(m) => {
          showToast?.(m);
          setLetterWritten(true);
        }}
      />
    </StitchCard>
  );
};
