import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Droplet } from 'lucide-react';
import {
  buildCycleCalendarMap,
  type CycleLogInput,
  type CycleSettingsInput,
} from '@chestlist/domain/cycle';
import { StitchButton } from '../../components/ui';
import { easeSoft } from '../../lib/motion';
import { cn } from '../../lib/cn';

export const PHASE_STYLES: Record<string, { bg: string; ink: string; dot: string }> = {
  Menstrual: { bg: 'var(--phase-menstrual-bg)', ink: 'var(--phase-menstrual-ink)', dot: 'var(--phase-menstrual)' },
  Follicular: { bg: 'var(--phase-follicular-bg)', ink: 'var(--phase-follicular-ink)', dot: 'var(--phase-follicular)' },
  Ovulatory: { bg: 'var(--phase-ovulatory-bg)', ink: 'var(--phase-ovulatory-ink)', dot: 'var(--phase-ovulatory)' },
  Luteal: { bg: 'var(--phase-luteal-bg)', ink: 'var(--phase-luteal-ink)', dot: 'var(--phase-luteal)' },
};

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/**
 * Cycle month calendar (ADR-057). Built on the client with the pure `buildCycleCalendarMap`,
 * so ‹ › pages months without a request. Discrete Mode hides phase names and colors.
 */
export const CycleCalendar: React.FC<{
  today: string;
  settings: CycleSettingsInput;
  logs: readonly CycleLogInput[];
  discreteMode: boolean;
  onPeriodStarted: (date: string) => void;
}> = ({ today, settings, logs, discreteMode, onPeriodStarted }) => {
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) }));
  const [picked, setPicked] = useState<string | null>(null);
  const [dir, setDir] = useState(0);

  const cells = useMemo(() => buildCycleCalendarMap(ym.y, ym.m, settings, logs), [ym, settings, logs]);
  const lead = new Date(Date.UTC(ym.y, ym.m - 1, 1)).getUTCDay();
  const title = new Date(Date.UTC(ym.y, ym.m - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const go = (d: number) => {
    setDir(d);
    setPicked(null);
    setYm(({ y, m }) => {
      const t = m + d;
      return t < 1 ? { y: y - 1, m: 12 } : t > 12 ? { y: y + 1, m: 1 } : { y, m: t };
    });
  };
  const pickedCell = cells.find((c) => c.date === picked) ?? null;

  const describe = (c: (typeof cells)[number]): string => {
    if (!c.phase) return 'No estimate for this day yet.';
    if (discreteMode) return 'Wellness day · gentle pace';
    const tag = c.isLoggedPeriod ? 'Logged period' : c.isPredictedPeriod ? 'Predicted period' : c.phase;
    return `${tag} · cycle day ${c.cycleDay}`;
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => go(-1)}
          aria-label="Previous month"
          className="sk-raised rounded-[10px] p-1.5 text-[var(--c-tertiary)] cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>
        <h3 className="text-[15px] font-extrabold text-[var(--c-tertiary)]" aria-live="polite">
          {title}
        </h3>
        <button
          type="button"
          onClick={() => go(1)}
          aria-label="Next month"
          className="sk-raised rounded-[10px] p-1.5 text-[var(--c-tertiary)] cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1.5 text-center" aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d} className="text-[12px] font-bold text-[var(--c-muted)]">
            {d}
          </span>
        ))}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${ym.y}-${ym.m}`}
          initial={{ opacity: 0, x: dir * 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: dir * -24 }}
          transition={easeSoft}
          className="grid grid-cols-7 gap-1.5"
        >
          {Array.from({ length: lead }, (_, i) => (
            <span key={`b${i}`} />
          ))}
          {cells.map((c) => {
            const st = !discreteMode && c.phase ? PHASE_STYLES[c.phase] : null;
            const isToday = c.date === today;
            const isPicked = c.date === picked;
            return (
              <button
                key={c.date}
                type="button"
                onClick={() => setPicked((p) => (p === c.date ? null : c.date))}
                aria-pressed={isPicked}
                aria-label={`${c.date}: ${describe(c)}`}
                className={cn(
                  'relative aspect-square rounded-[11px] text-[13px] font-extrabold tabular cursor-pointer transition-transform',
                  'flex items-center justify-center outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
                  isPicked ? 'sk-well scale-95' : st ? 'sk-raised' : 'sk-well',
                  isToday && 'ring-2 ring-[var(--c-tertiary)]'
                )}
                style={{
                  backgroundColor: st && !isPicked ? st.bg : undefined,
                  color: st ? st.ink : 'var(--c-muted)',
                  outline: !discreteMode && c.isPredictedPeriod ? '2px dashed var(--phase-menstrual)' : undefined,
                  outlineOffset: -3,
                }}
              >
                {Number(c.date.slice(8, 10))}
                {!discreteMode && c.isLoggedPeriod && (
                  <Droplet
                    className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 fill-current"
                    style={{ color: 'var(--phase-menstrual)' }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </motion.div>
      </AnimatePresence>

      {!discreteMode && (
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] font-bold text-[var(--c-muted)]">
          {Object.entries(PHASE_STYLES).map(([name, st]) => (
            <li key={name} className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: st.dot }} aria-hidden="true" />
              {name}
            </li>
          ))}
          <li className="inline-flex items-center gap-1">
            <span
              className="w-2.5 h-2.5 rounded-[3px]"
              style={{ outline: '2px dashed var(--phase-menstrual)', outlineOffset: -2 }}
              aria-hidden="true"
            />
            Predicted
          </li>
        </ul>
      )}

      <div className="min-h-[48px]" aria-live="polite">
        {pickedCell && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] sk-well px-3 py-2">
            <p className="text-[13px] font-semibold text-[var(--c-tertiary)]">
              <span className="font-extrabold">
                {new Date(`${pickedCell.date}T00:00:00`).toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                })}
              </span>{' '}
              · {describe(pickedCell)}
            </p>
            {pickedCell.date <= today && !pickedCell.isLoggedPeriod && (
              <StitchButton size="sm" variant="secondary" onClick={() => onPeriodStarted(pickedCell.date)}>
                Period started this day
              </StitchButton>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
