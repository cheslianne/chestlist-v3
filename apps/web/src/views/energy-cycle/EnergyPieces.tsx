import React from 'react';
import { motion } from 'motion/react';
import { ENERGY_PRESETS } from '@chestlist/domain/energy';
import type { EnergyLevel } from '@chestlist/domain/types';
import { Icon3D } from '../../components/ui';
import { drawIn } from '../../lib/motion';
import { cn } from '../../lib/cn';

const LEVEL_COLOR = ['var(--c-alert)', 'var(--c-sticky-border)', 'var(--c-secondary)', 'var(--c-secondary)'];
/** Text on each level color; both flip between light and Warm Dark together with the color. */
const LEVEL_TEXT = ['var(--c-on-secondary)', 'var(--c-sticky-ink)', 'var(--c-on-secondary)', 'var(--c-on-secondary)'];

/**
 * Energy battery (ADR-057): a matte battery with four cells; picking a level lights the cells
 * up to it. A radio group underneath, so it works with a keyboard and a screen reader.
 */
export const EnergyBattery: React.FC<{
  value: EnergyLevel | null;
  onChange: (level: EnergyLevel) => void;
}> = ({ value, onChange }) => {
  const idx = ENERGY_PRESETS.findIndex((p) => p.level === value);
  const active = idx >= 0 ? ENERGY_PRESETS[idx] : null;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5" aria-hidden="true">
        <div className="relative flex h-[74px] flex-1 gap-1.5 rounded-[18px] border-[3px] border-[var(--c-border-strong)] bg-[var(--c-card-pure)] p-1.5 shadow-[var(--sk-card-shadow)]">
          {ENERGY_PRESETS.map((p, i) => {
            const lit = idx >= i;
            return (
              <motion.span
                key={p.level}
                className="relative flex-1 overflow-hidden rounded-[10px] sk-well"
                initial={false}
                animate={{ opacity: 1 }}
              >
                <motion.span
                  className="absolute inset-0 rounded-[10px]"
                  style={{
                    backgroundColor: LEVEL_COLOR[Math.max(0, idx)],
                    boxShadow: 'inset 0 2px 0 var(--sk-highlight)',
                    transformOrigin: 'left',
                  }}
                  initial={false}
                  animate={{ scaleX: lit ? 1 : 0, opacity: lit ? 1 : 0 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 30, delay: lit ? i * 0.07 : (3 - i) * 0.04 }}
                />
              </motion.span>
            );
          })}
        </div>
        <span className="h-7 w-2.5 rounded-r-[5px] bg-[var(--c-border-strong)]" />
      </div>

      <div role="radiogroup" aria-label="Energy today" className="grid grid-cols-4 gap-1.5">
        {ENERGY_PRESETS.map((p, i) => (
          <button
            key={p.level}
            type="button"
            role="radio"
            aria-checked={value === p.level}
            onClick={() => onChange(p.level)}
            className={cn(
              'rounded-[12px] px-2 py-2 text-[13px] font-extrabold cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
              value === p.level ? 'sk-btn' : 'sk-raised text-[var(--c-tertiary)]'
            )}
            style={value === p.level ? { backgroundColor: LEVEL_COLOR[i], color: LEVEL_TEXT[i] } : undefined}
          >
            {p.shortLabel}
          </button>
        ))}
      </div>
      <p className="min-h-[36px] text-[13px] font-semibold text-[var(--c-muted)]" aria-live="polite">
        {active ? (
          <>
            <span className="font-extrabold text-[var(--c-tertiary)]">{active.label}.</span> {active.description}
          </>
        ) : (
          'How charged do you feel? Pick a level.'
        )}
      </p>
    </div>
  );
};

const toMin = (t: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/**
 * Sleep dial (ADR-057): a 24-hour face with engraved hour ticks; the arc sweeps from bedtime
 * to wake-up, with a moon at one end and a sun at the other.
 */
export const SleepDial: React.FC<{ bedtime: string; wakeTime: string; minutes: number | null }> = ({
  bedtime,
  wakeTime,
  minutes,
}) => {
  const C = 100;
  const R = 74;
  const bed = toMin(bedtime);
  const wake = toMin(wakeTime);
  const ang = (m: number) => (m / 1440) * 2 * Math.PI - Math.PI / 2; // midnight at top
  const pt = (m: number, r = R) => [C + r * Math.cos(ang(m)), C + r * Math.sin(ang(m))] as const;
  const span = bed !== null && wake !== null ? (wake - bed + 1440) % 1440 || 1440 : 0;
  const arc =
    bed !== null && wake !== null
      ? (() => {
          const [x0, y0] = pt(bed);
          const [x1, y1] = pt(wake);
          return `M${x0} ${y0} A${R} ${R} 0 ${span > 720 ? 1 : 0} 1 ${x1} ${y1}`;
        })()
      : '';
  const shownMin = minutes ?? (span || null);
  const h = shownMin ? Math.floor(shownMin / 60) : null;
  const m = shownMin ? shownMin % 60 : null;
  const label =
    bed !== null && wake !== null
      ? `Slept from ${bedtime} to ${wakeTime}${h !== null ? `, ${h} hours ${m} minutes` : ''}`
      : 'Sleep dial: set bedtime and wake-up';

  return (
    <div className="relative mx-auto w-full max-w-[220px]" role="img" aria-label={label}>
      <svg viewBox="0 0 200 200" className="block w-full" aria-hidden="true">
        <circle cx={C} cy={C} r={94} fill="var(--c-card-pure)" style={{ filter: 'drop-shadow(0 6px 10px var(--c-shadow))' }} />
        <circle cx={C} cy={C} r={R} fill="none" stroke="var(--c-soft)" strokeWidth={16} />
        {Array.from({ length: 24 }, (_, i) => {
          const [x1, y1] = pt(i * 60, 90);
          const [x2, y2] = pt(i * 60, i % 6 === 0 ? 83 : 86);
          return (
            <g key={i}>
              <line x1={x1} y1={y1 + 0.8} x2={x2} y2={y2 + 0.8} stroke="var(--sk-highlight)" strokeWidth={1.6} strokeLinecap="round" />
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--c-border-strong)" strokeWidth={1.6} strokeLinecap="round" />
            </g>
          );
        })}
        {[0, 6, 12, 18].map((hh) => {
          const [x, y] = pt(hh * 60, 58);
          return (
            <text key={hh} x={x} y={y + 4} textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--c-muted)">
              {hh === 0 ? '12a' : hh === 12 ? '12p' : hh < 12 ? `${hh}a` : `${hh - 12}p`}
            </text>
          );
        })}
        {arc && (
          <motion.path
            key={arc}
            d={arc}
            fill="none"
            stroke="var(--c-water)"
            strokeWidth={16}
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={drawIn(0.1)}
          />
        )}
      </svg>
      {bed !== null && (
        <span className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${(pt(bed)[0] / 200) * 100}%`, top: `${(pt(bed)[1] / 200) * 100}%` }}>
          <Icon3D name="crescent-moon" size={24} />
        </span>
      )}
      {wake !== null && (
        <span className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${(pt(wake)[0] / 200) * 100}%`, top: `${(pt(wake)[1] / 200) * 100}%` }}>
          <Icon3D name="sun" size={24} />
        </span>
      )}
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[20px] font-extrabold leading-none text-[var(--c-tertiary)] tabular">
          {h !== null ? `${h}h ${m}m` : '—'}
        </span>
        <span className="text-[12px] font-semibold text-[var(--c-muted)]">asleep</span>
      </div>
    </div>
  );
};
