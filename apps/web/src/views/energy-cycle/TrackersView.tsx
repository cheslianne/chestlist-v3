import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, RefreshCw } from 'lucide-react';

import { StitchButton, StitchCard } from '../../components/ui';
import { cn } from '../../lib/cn';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  GRID_TRACKERS,
  habitTracker,
  summarizeTracker,
  type GridTrackerKey,
} from '@chestlist/domain/checkins';
import { fetchCheckinYear } from '../../services/checkins';
import type { CheckinGridDay, CheckinYearPayload } from '@chestlist/domain/types';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const GROUPS = ['Feelings', 'Body', 'Habits', 'Growth', 'Life & fun'] as const;

function daysInMonth(year: number, month0: number) {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

function iso(year: number, month0: number, day: number) {
  return `${year}-${String(month0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** One cell: a solid colour, or 2–3 vertical stripes for multi-emotion days. */
const Cell: React.FC<{ colors: string[] }> = ({ colors }) => {
  if (colors.length === 0) return null;
  if (colors.length === 1)
    return <span className="absolute inset-0 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-tertiary)_10%,transparent)]" style={{ backgroundColor: colors[0] }} />;
  return (
    <span className="absolute inset-0 flex overflow-hidden shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-tertiary)_10%,transparent)]">
      {colors.map((c, i) => (
        <span key={i} className="flex-1" style={{ backgroundColor: c }} />
      ))}
    </span>
  );
};

export const TrackersView: React.FC = () => {
  const today = getManilaDateString();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [reloadKey, setReloadKey] = useState(0);
  const requestKey = `${year}|${reloadKey}`;
  const [result, setResult] = useState<{
    key: string;
    data: CheckinYearPayload | null;
    error: string | null;
  } | null>(null);
  const current = result?.key === requestKey ? result : null;
  const data = current?.data ?? null;
  const error = current?.error ?? null;
  const [trackerKey, setTrackerKey] = useState<string>('emotions');
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    const key = `${year}|${reloadKey}`;
    fetchCheckinYear(year)
      .then((res) => {
        if (!ignore) setResult({ key, data: res, error: null });
      })
      .catch((err: unknown) => {
        if (!ignore)
          setResult({
            key,
            data: null,
            error: err instanceof Error ? err.message : 'Could not load your trackers.',
          });
      });
    return () => {
      ignore = true;
    };
  }, [year, reloadKey]);

  const allTrackers = useMemo(
    () => [...GRID_TRACKERS, ...(data?.habits ?? []).map(habitTracker)],
    [data]
  );
  const tracker = allTrackers.find((t) => t.key === trackerKey) ?? GRID_TRACKERS[0];
  const isHabit = tracker.key.startsWith('habit:');
  const byDate = useMemo(
    () => new Map<string, CheckinGridDay>((data?.days ?? []).map((d) => [d.logDate, d])),
    [data]
  );
  const filledDays = useMemo(
    () => (data?.days ?? []).filter((d) => tracker.colorsFor(d).length > 0),
    [data, tracker]
  );
  const selectedDay = selected ? byDate.get(selected) : undefined;
  const thisYear = Number(today.slice(0, 4));

  return (
    <div className="space-y-5">
      <StitchCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[21px] text-[var(--c-tertiary)]">Year in pixels</h2>
            <p className="text-[12px] font-semibold text-[var(--c-muted)]">
              Each box is one day, filled from your daily check-ins and Huawei Health.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <StitchButton
              size="sm"
              variant="ghost"
              aria-label="Previous year"
              onClick={() => setYear((y) => y - 1)}
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </StitchButton>
            <span
              className="text-sm font-extrabold tabular-nums text-[var(--c-tertiary)]"
              aria-live="polite"
            >
              {year}
            </span>
            <StitchButton
              size="sm"
              variant="ghost"
              aria-label="Next year"
              disabled={year >= thisYear}
              onClick={() => setYear((y) => y + 1)}
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </StitchButton>
          </div>
        </div>

        <div className="space-y-2">
          {GROUPS.map((g) => (
            <div key={g} className="flex flex-wrap items-center gap-1.5">
              <span className="w-20 shrink-0 text-[12px] font-extrabold text-[var(--c-muted)]">
                {g}
              </span>
              {g === 'Habits' && !data?.habits.length && (
                <span className="text-[12px] font-semibold text-[var(--c-muted)]">
                  Your Planner daily habits show here.
                </span>
              )}
              {allTrackers
                .filter((t) => t.group === g)
                .map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    aria-pressed={t.key === trackerKey}
                    onClick={() => {
                      setTrackerKey(t.key);
                      setSelected(null);
                    }}
                    className={cn(
                      'h-8 rounded-full px-3 text-xs font-extrabold border cursor-pointer',
                      t.key === trackerKey
                        ? 'bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)] border-transparent'
                        : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border)] hover:bg-[var(--c-soft)]'
                    )}
                  >
                    {t.label}
                    {t.auto ? ' · auto' : ''}
                  </button>
                ))}
            </div>
          ))}
        </div>
      </StitchCard>

      <StitchCard className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
            {tracker.label} · {year}
          </h3>
          {data && (
            <p className="text-xs font-bold text-[var(--c-muted)]">
              {isHabit
                ? `Done on ${filledDays.length} day${filledDays.length === 1 ? '' : 's'}`
                : summarizeTracker(tracker.key as GridTrackerKey, data.days)}
            </p>
          )}
        </div>

        {error ? (
          <div role="alert" className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-bold text-[var(--c-alert)]">{error}</p>
            <StitchButton size="sm" variant="outlined" onClick={() => setReloadKey((k) => k + 1)}>
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Try again
            </StitchButton>
          </div>
        ) : !data ? (
          <p
            role="status"
            className="flex items-center justify-center gap-2 py-10 text-xs font-semibold text-[var(--c-muted)]"
          >
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            Loading your year…
          </p>
        ) : (
          <>
            {filledDays.length === 0 && (
              <p className="text-xs font-semibold text-[var(--c-muted)]">
                {tracker.auto
                  ? 'No Huawei data for this year yet. Import or sync it in the Dashboard tab.'
                  : 'Nothing here yet. Fill in your daily check-in on the Overview page and this grid colours in day by day.'}
              </p>
            )}
            <div className="overflow-x-auto">
              <table
                className="border-separate border-spacing-[2px] mx-auto"
                aria-label={`${tracker.label} for ${year}, by month and day`}
              >
                <thead>
                  <tr>
                    <th scope="col" className="w-5" />
                    {MONTHS.map((m, i) => (
                      <th
                        key={i}
                        scope="col"
                        className="text-[12px] font-extrabold text-[var(--c-muted)] w-5 sm:w-6"
                      >
                        <abbr title={MONTH_NAMES[i]} className="no-underline">
                          {m}
                        </abbr>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: 31 }, (_, d) => (
                    <tr key={d}>
                      <th
                        scope="row"
                        className="text-[12px] font-bold text-[var(--c-muted)] pr-1 text-right tabular-nums"
                      >
                        {d + 1}
                      </th>
                      {MONTHS.map((_, m) => {
                        if (d + 1 > daysInMonth(year, m)) return <td key={m} />;
                        const date = iso(year, m, d + 1);
                        const day = byDate.get(date);
                        const colors = day ? tracker.colorsFor(day) : [];
                        const label = day ? tracker.describe(day) : null;
                        const future = date > today;
                        return (
                          <td key={m} className="p-0">
                            <button
                              type="button"
                              tabIndex={-1}
                              disabled={future}
                              title={`${MONTH_NAMES[m]} ${d + 1}${label ? `: ${label}` : ''}`}
                              onClick={() => setSelected(date)}
                              className={cn(
                                'relative block w-5 h-4 sm:w-6 sm:h-5 overflow-hidden rounded-[3px] border cursor-pointer disabled:cursor-default',
                                selected === date
                                  ? 'border-[var(--c-tertiary)] border-2'
                                  : 'border-[var(--c-border)]',
                                future ? 'opacity-40' : 'bg-[var(--c-card-pure)]'
                              )}
                            >
                              <Cell colors={colors} />
                              <span className="sr-only">
                                {MONTH_NAMES[m]} {d + 1}
                                {label ? `: ${label}` : ': no entry'}
                              </span>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="flex flex-wrap gap-x-3 gap-y-1" aria-label="Legend">
              {tracker.legend.map((l) => (
                <li
                  key={l.label}
                  className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--c-tertiary)]"
                >
                  <span
                    aria-hidden="true"
                    className="w-3 h-3 rounded-[3px] border border-[var(--c-border-strong)]"
                    style={{ backgroundColor: l.color }}
                  />
                  {l.label}
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--c-border)] pt-3">
              <label
                htmlFor="tracker-day"
                className="text-xs font-extrabold text-[var(--c-tertiary)]"
              >
                See a day
              </label>
              <input
                id="tracker-day"
                type="date"
                min={`${year}-01-01`}
                max={year === thisYear ? today : `${year}-12-31`}
                value={selected ?? ''}
                onChange={(e) => setSelected(e.target.value || null)}
                className="h-9 rounded-[11px] border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] px-3 text-sm font-semibold text-[var(--c-tertiary)]"
              />
              {selected && (
                <p className="text-sm font-semibold text-[var(--c-tertiary)]" aria-live="polite">
                  {selectedDay
                    ? (tracker.describe(selectedDay) ?? 'No entry for this tracker')
                    : 'No check-in that day'}
                </p>
              )}
            </div>
          </>
        )}
      </StitchCard>
    </div>
  );
};
