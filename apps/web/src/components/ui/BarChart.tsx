import * as React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/cn';
import { springSoft, stagger } from '../../lib/motion';

export interface BarSegment {
  key: string;
  value: number;
  color: string;
}

export interface BarDatum {
  label: string;
  /** Full name for screen readers, e.g. "Monday, Dec 14". */
  longLabel?: string;
  segments: BarSegment[];
  /** Future or missing day: drawn as an empty slot. */
  empty?: boolean;
}

export interface LegendItem {
  key: string;
  label: string;
  color: string;
  total: string;
}

export interface AnimatedBarChartProps {
  data: BarDatum[];
  /** Formats a value for labels and screen readers, e.g. (v) => `₱${v}`. */
  format: (value: number) => string;
  /** Short axis label for the top gridline, e.g. "10h". Defaults to format(max). */
  maxLabel?: string;
  max?: number;
  showAverage?: boolean;
  target?: { from: number; to: number; label: string };
  /** Bar shown in full color with its segments; others are muted. */
  selectedIndex?: number | null;
  onSelect?: (index: number) => void;
  legend?: LegendItem[];
  height?: number;
  label: string;
  className?: string;
}

const total = (d: BarDatum) => d.segments.reduce((s, x) => s + x.value, 0);

/**
 * Animated bar chart (Screen Time style): bars grow with a stagger, a dashed average
 * line slides in, the selected bar shows its category segments and the rest stay muted.
 */
export const AnimatedBarChart: React.FC<AnimatedBarChartProps> = ({
  data,
  format,
  maxLabel,
  max,
  showAverage = true,
  target,
  selectedIndex = null,
  onSelect,
  legend,
  height = 168,
  label,
  className,
}) => {
  const filled = data.filter((d) => !d.empty);
  const peak = Math.max(1, max ?? Math.max(...data.map(total), target?.to ?? 0));
  const avg = filled.length ? filled.reduce((s, d) => s + total(d), 0) / filled.length : 0;
  const pct = (v: number) => `${Math.min(100, (v / peak) * 100)}%`;

  return (
    <figure className={cn('w-full', className)} aria-label={label}>
      <div className="flex gap-2">
        <div className="relative flex-1" style={{ height }}>
          {[0, 0.5, 1].map((g) => (
            <div
              key={g}
              aria-hidden="true"
              className="absolute inset-x-0 border-t border-[var(--c-border)]"
              style={{ bottom: `${g * 100}%` }}
            />
          ))}
          {target && (
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bg-[var(--c-secondary-soft)] opacity-70"
              style={{
                bottom: pct(target.from),
                height: `calc(${pct(target.to)} - ${pct(target.from)})`,
              }}
            />
          )}

          <div className="absolute inset-0 flex items-end justify-around gap-1.5 px-1">
            {data.map((d, i) => {
              const t = total(d);
              const isSel = selectedIndex === i;
              return (
                <button
                  key={`${d.label}-${i}`}
                  type="button"
                  disabled={d.empty || !onSelect}
                  onClick={() => onSelect?.(i)}
                  aria-pressed={onSelect ? isSel : undefined}
                  aria-label={`${d.longLabel ?? d.label}: ${d.empty ? 'no data yet' : format(t)}`}
                  className="group relative flex h-full max-w-9 flex-1 items-end rounded-t-[8px] outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)] disabled:cursor-default"
                >
                  {d.empty ? (
                    <span className="h-1.5 w-full rounded-full bg-[var(--c-soft)]" />
                  ) : (
                    <motion.span
                      className="flex w-full flex-col-reverse overflow-hidden rounded-t-[8px] rounded-b-[3px]"
                      initial={{ height: '0%' }}
                      animate={{ height: pct(t) }}
                      transition={{ ...springSoft, delay: stagger(i) }}
                    >
                      {isSel || selectedIndex === null ? (
                        d.segments.map((s) => (
                          <span
                            key={s.key}
                            className="block w-full"
                            style={{
                              height: `${t ? (s.value / t) * 100 : 0}%`,
                              backgroundColor: s.color,
                            }}
                          />
                        ))
                      ) : (
                        <span className="block h-full w-full bg-[var(--c-border-strong)]" />
                      )}
                    </motion.span>
                  )}
                </button>
              );
            })}
          </div>

          {showAverage && avg > 0 && (
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-[var(--c-muted)] opacity-70"
              initial={{ bottom: '0%', opacity: 0 }}
              animate={{ bottom: pct(avg), opacity: 0.7 }}
              transition={{ ...springSoft, delay: stagger(data.length) }}
            />
          )}
        </div>

        <div
          aria-hidden="true"
          className="relative w-9 shrink-0 text-[11px] font-semibold text-[var(--c-muted)] tabular"
          style={{ height }}
        >
          <span className="absolute -translate-y-1/2" style={{ bottom: '100%' }}>
            {maxLabel ?? format(peak)}
          </span>
          {showAverage && avg > 0 && (
            <span className="absolute translate-y-1/2" style={{ bottom: pct(avg) }}>
              avg
            </span>
          )}
          <span className="absolute translate-y-1/2" style={{ bottom: 0 }}>
            0
          </span>
        </div>
      </div>

      <div aria-hidden="true" className="mt-1.5 flex justify-around gap-1.5 px-1 pr-11">
        {data.map((d, i) => (
          <span
            key={`${d.label}-l-${i}`}
            className={cn(
              'max-w-9 flex-1 text-center text-[11px] font-semibold',
              selectedIndex === i ? 'text-[var(--c-tertiary)]' : 'text-[var(--c-muted)]'
            )}
          >
            {d.label}
          </span>
        ))}
      </div>

      {legend && legend.length > 0 && (
        <figcaption className="mt-3 grid grid-cols-3 gap-2">
          {legend.map((l) => (
            <div key={l.key} className="min-w-0">
              <p className="truncate text-[12px] font-semibold" style={{ color: l.color }}>
                {l.label}
              </p>
              <p className="text-[13px] font-bold text-[var(--c-tertiary)] tabular">{l.total}</p>
            </div>
          ))}
        </figcaption>
      )}
      {target && <p className="sr-only">Target {target.label}</p>}
      {showAverage && avg > 0 && <p className="sr-only">Average {format(Math.round(avg))}</p>}
    </figure>
  );
};
