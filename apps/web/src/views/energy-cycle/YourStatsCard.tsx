import React, { useMemo, useState } from 'react';
import { AnimatedBarChart, Icon3D, StitchCard, type Icon3DName } from '../../components/ui';
import { addCalendarDays } from '@chestlist/domain/dates';
import type { DailyEnergyLog, EnergyLevel } from '@chestlist/domain/types';
import { cn } from '../../lib/cn';

type Metric = 'sleep' | 'energy' | 'steps';
type Range = 7 | 30;

const ENERGY_NUM: Record<EnergyLevel, number> = { rest: 1, '30': 2, '50': 3, '100': 4 } as Record<EnergyLevel, number>;

const METRICS: Record<Metric, { label: string; icon: Icon3DName; color: string }> = {
  sleep: { label: 'Sleep', icon: 'crescent-moon', color: 'var(--c-water)' },
  energy: { label: 'Energy', icon: 'high-voltage', color: 'var(--c-sticky-border)' },
  steps: { label: 'Steps', icon: 'running-shoe', color: 'var(--c-secondary)' },
};

/**
 * "Your stats" (ADR-057): one 3D bar chart with Sleep / Energy / Steps and Week / Month
 * switches, a target band, the dashed average, and a tap-to-read day.
 */
export const YourStatsCard: React.FC<{
  logs: DailyEnergyLog[];
  endDate: string;
  stepGoal: number;
}> = ({ logs, endDate, stepGoal }) => {
  const [metric, setMetric] = useState<Metric>('sleep');
  const [range, setRange] = useState<Range>(7);
  const [selected, setSelected] = useState<number | null>(null);

  const byDate = useMemo(() => new Map(logs.map((l) => [l.logDate, l])), [logs]);
  const days = Array.from({ length: range }, (_, i) => addCalendarDays(endDate, i - (range - 1)));
  const valueOf = (d: string): number | null => {
    const l = byDate.get(d);
    if (!l) return null;
    if (metric === 'sleep') return l.sleepMinutes ? Math.round((l.sleepMinutes / 60) * 10) / 10 : null;
    if (metric === 'energy') return l.energyLevel ? ENERGY_NUM[l.energyLevel] ?? null : null;
    return l.steps ?? null;
  };
  const values = days.map(valueOf);
  const fmt = (v: number) =>
    metric === 'sleep' ? `${v} h` : metric === 'energy' ? `${v} of 4` : `${Math.round(v).toLocaleString('en-PH')} steps`;
  const max = metric === 'sleep' ? 10 : metric === 'energy' ? 4 : Math.max(stepGoal * 1.25, ...values.map((v) => v ?? 0));
  const target =
    metric === 'sleep'
      ? { from: 7, to: 9, label: '7 to 9 hours' }
      : metric === 'steps'
        ? { from: stepGoal, to: Math.min(max, stepGoal * 1.04), label: `${stepGoal.toLocaleString('en-PH')} step goal` }
        : undefined;
  const logged = values.filter((v): v is number => v !== null);
  const avg = logged.length ? logged.reduce((a, b) => a + b, 0) / logged.length : null;
  const best = logged.length ? Math.max(...logged) : null;
  const onTarget = target ? logged.filter((v) => v >= target.from).length : null;
  const label = (d: string) =>
    range === 7
      ? new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 2)
      : Number(d.slice(8, 10)) % 5 === 0 || d === endDate
        ? String(Number(d.slice(8, 10)))
        : '';
  const m = METRICS[metric];
  const sel = selected !== null && values[selected] !== null ? selected : null;

  return (
    <StitchCard className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Icon3D name={m.icon} size={34} />
          <h2 className="font-display text-[21px] text-[var(--c-tertiary)]">Your stats</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <div role="group" aria-label="What to show" className="sk-well inline-flex rounded-[12px] p-1">
            {(Object.keys(METRICS) as Metric[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={metric === k}
                onClick={() => {
                  setMetric(k);
                  setSelected(null);
                }}
                className={cn(
                  'rounded-[9px] px-3 py-1 text-[13px] font-extrabold cursor-pointer',
                  metric === k ? 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] sk-elevated' : 'text-[var(--c-muted)]'
                )}
              >
                {METRICS[k].label}
              </button>
            ))}
          </div>
          <div role="group" aria-label="How long" className="sk-well inline-flex rounded-[12px] p-1">
            {([7, 30] as Range[]).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                onClick={() => {
                  setRange(r);
                  setSelected(null);
                }}
                className={cn(
                  'rounded-[9px] px-3 py-1 text-[13px] font-extrabold cursor-pointer',
                  range === r ? 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] sk-elevated' : 'text-[var(--c-muted)]'
                )}
              >
                {r === 7 ? 'Week' : 'Month'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <p className="text-[13px] font-semibold text-[var(--c-muted)]" aria-live="polite">
        {sel !== null ? (
          <>
            <span className="text-[20px] font-extrabold text-[var(--c-tertiary)] tabular">{fmt(values[sel] as number)}</span>{' '}
            on {new Date(`${days[sel]}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
          </>
        ) : (
          'Tap a bar to read that day.'
        )}
      </p>

      <AnimatedBarChart
        key={`${metric}-${range}`}
        label={`${m.label}, last ${range} days`}
        data={days.map((d, i) => ({
          label: label(d),
          longLabel: new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }),
          empty: values[i] === null,
          segments: values[i] === null ? [] : [{ key: metric, value: values[i] as number, color: m.color }],
        }))}
        format={fmt}
        maxLabel={metric === 'steps' ? `${Math.round(max / 1000)}k` : metric === 'sleep' ? '10h' : '4'}
        max={max}
        target={target}
        selectedIndex={sel}
        onSelect={(i) => setSelected((cur) => (cur === i ? null : i))}
        height={190}
        depth3d
      />

      <div className="grid grid-cols-3 gap-3">
        {[
          ['Average', avg !== null ? fmt(Math.round(avg * 10) / 10) : '—'],
          ['Best', best !== null ? fmt(best) : '—'],
          [target ? 'Days on target' : 'Days logged', target ? `${onTarget}/${logged.length}` : String(logged.length)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-[14px] sk-well px-3 py-2.5">
            <p className="text-[12px] font-semibold text-[var(--c-muted)]">{k}</p>
            <p className="text-[16px] font-extrabold text-[var(--c-tertiary)] tabular">{v}</p>
          </div>
        ))}
      </div>
    </StitchCard>
  );
};
