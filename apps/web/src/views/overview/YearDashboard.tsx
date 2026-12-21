import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import { useQuery } from '@tanstack/react-query';
import {
  AnimatedBarChart,
  AnimatedLineChart,
  Icon3D,
  SegmentRing,
  TactilePaper,
  type Icon3DName,
} from '../../components/ui';
import { fetchCheckinYear } from '../../services/checkins';
import { fetchCompassAndGoals } from '../../services/compass';
import {
  energyByMonth,
  monthGoalBoxes,
  habitTicksByWeek,
  tasksThisWeek,
  yearHeat,
  yearNumbers,
} from '@chestlist/domain/yearInNumbers';
import { formatPHP } from '@chestlist/domain/money';
import type { PlannerTask, PrimarySpace } from '@chestlist/domain/types';
import { useCountUp } from '../../hooks/useCountUp';
import { springSoft, stagger } from '../../lib/motion';
import { cn } from '../../lib/cn';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTHS_LONG = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const DAYS = ['M', 'T', 'W', 'Th', 'F', 'Sa', 'Su'];

/** Month box shades, light to dark (Your year by month). Text stays AA on each. */
const MONTH_LEVEL_CLASS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'border-[var(--c-border)] bg-[var(--c-card-pure)] text-[var(--c-muted)]',
  1: 'border-transparent bg-[var(--c-soft)] text-[var(--c-tertiary)]',
  2: 'border-transparent bg-[var(--c-primary-soft)] text-[var(--c-tertiary)]',
  3: 'border-transparent bg-[var(--c-primary-btn)] text-white',
  4: 'border-transparent bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)]',
};

const Card: React.FC<{
  title: string;
  index: number;
  className?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, index, className, action, children }) => (
  <motion.section
    initial={{ opacity: 0, y: 16 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ ...springSoft, delay: stagger(index, 0.06) }}
    className={cn('sk-card min-w-0 rounded-[24px] border bg-[var(--c-card)] p-5', className)}
    aria-label={title}
  >
    <header className="mb-5 flex items-center justify-between gap-2">
      <h2 className="text-[15px] font-extrabold text-[var(--c-tertiary)]">{title}</h2>
      {action}
    </header>
    {children}
  </motion.section>
);

const NumberTile: React.FC<{
  icon: Icon3DName;
  label: string;
  value: number;
  format?: (n: number) => string;
  index: number;
}> = ({ icon, label, value, format = (n) => Math.round(n).toLocaleString('en-PH'), index }) => {
  const v = useCountUp(value, 1100);
  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ ...springSoft, delay: 0.1 + index * 0.06 }}
      className="sk-card flex min-w-0 flex-col justify-between rounded-[20px] border bg-[var(--c-card)] p-4"
    >
      <Icon3D name={icon} size={34} />
      <div className="mt-3">
        <p className="truncate text-[24px] font-extrabold leading-none text-[var(--c-tertiary)] tabular">
          {format(v)}
        </p>
        <p className="mt-1 text-[12px] font-semibold text-[var(--c-muted)]">{label}</p>
      </div>
    </motion.div>
  );
};

export interface YearDashboardProps {
  year: number;
  today: string;
  tasks: PlannerTask[];
  savedCentavos: number;
  discreteMode: boolean;
  onOpenSpace: (space: PrimarySpace, subTab?: string) => void;
}

/**
 * Overview › "2026 in numbers" (ADR-054): word of the year, six count-up tiles, this week's
 * tasks as 3D bars, habits over 16 weeks as a line, life balance ring, goals by area, energy
 * by month and a day-by-day grid. Everything animates in each time the tab opens.
 */
export const YearDashboard: React.FC<YearDashboardProps> = ({
  year,
  today,
  tasks,
  savedCentavos,
  discreteMode,
  onOpenSpace,
}) => {
  const checkins = useQuery({
    queryKey: ['checkin-year', year],
    queryFn: () => fetchCheckinYear(year),
  });
  const goals = useQuery({
    queryKey: ['compass-goals', year],
    queryFn: () => fetchCompassAndGoals(year),
  });
  const days = useMemo(() => checkins.data?.days ?? [], [checkins.data]);

  const nums = useMemo(() => yearNumbers(year, days, tasks), [year, days, tasks]);
  const week = useMemo(() => tasksThisWeek(today, tasks), [today, tasks]);
  const habitWeeks = useMemo(() => habitTicksByWeek(today, days, 16), [today, days]);
  const energy = useMemo(() => energyByMonth(year, days), [year, days]);
  const heat = useMemo(() => yearHeat(year, today, days), [year, today, days]);
  const monthBoxes = useMemo(
    () => monthGoalBoxes(year, goals.data?.goals ?? []),
    [year, goals.data]
  );

  const weekDone = week.reduce((s, d) => s + d.done, 0);
  const weekAll = weekDone + week.reduce((s, d) => s + d.open, 0);
  const weekPct = weekAll ? Math.round((weekDone / weekAll) * 100) : 0;
  const word = goals.data?.visionYear.wordOfYear?.trim();
  const areas = goals.data?.sixAreaSummary ?? [];
  const shortDate = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  // Day-by-day grid: columns are weeks (Monday first), rows are weekdays.
  const firstWeekday = (new Date(`${year}-01-01T00:00:00`).getDay() + 6) % 7;
  const cells = [...Array<null>(firstWeekday).fill(null), ...heat];
  const heatColor = (level: number) =>
    level === 0
      ? 'var(--c-soft)'
      : `color-mix(in srgb, var(--c-secondary) ${[0, 30, 52, 74, 100][level]}%, var(--c-card-pure))`;

  if (checkins.isError) {
    return (
      <p
        role="alert"
        className="sk-card rounded-[20px] border bg-[var(--c-card)] p-5 text-[14px] font-semibold text-[var(--c-alert)]"
      >
        Couldn&rsquo;t load your year.{' '}
        <button
          type="button"
          className="underline cursor-pointer"
          onClick={() => void checkins.refetch()}
        >
          Try again
        </button>
      </p>
    );
  }

  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-12 lg:gap-5"
      aria-busy={checkins.isLoading}
    >
      {/* Word of the year on ruled paper */}
      <motion.div
        initial={{ opacity: 0, rotate: -2, y: 10 }}
        animate={{ opacity: 1, rotate: -1, y: 0 }}
        transition={{ ...springSoft, delay: 0.05 }}
        className="lg:col-span-4"
      >
        <TactilePaper
          variant="ruled"
          stacked
          className="flex h-full min-h-[220px] flex-col justify-between p-6"
        >
          <p className="text-[13px] font-bold text-[var(--c-muted)]">My word for {year}</p>
          {word ? (
            <p className="font-hand text-[40px] leading-tight text-[var(--c-tertiary)]">{word}</p>
          ) : (
            <button
              type="button"
              onClick={() => onOpenSpace('planner', 'goals')}
              className="self-start font-hand text-[26px] text-[var(--c-primary-ink)] underline decoration-dotted cursor-pointer"
            >
              Choose a word in Goals
            </button>
          )}
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            {goals.data?.visionYear.yearlyFocus || 'One word to come back to all year.'}
          </p>
        </TactilePaper>
      </motion.div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:col-span-8">
        <NumberTile
          index={0}
          icon="spiral-calendar"
          label="days checked in"
          value={nums.daysCheckedIn}
        />
        <NumberTile index={1} icon="check-mark-button" label="tasks done" value={nums.tasksDone} />
        <NumberTile index={2} icon="seedling" label="habit check-offs" value={nums.habitTicks} />
        <NumberTile index={3} icon="droplet" label="glasses of water" value={nums.waterGlasses} />
        <NumberTile index={4} icon="running-shoe" label="steps" value={nums.steps} />
        <NumberTile
          index={5}
          icon="coin"
          label="in your alkansya"
          value={savedCentavos}
          format={(n) => formatPHP(Math.round(n), { discrete: discreteMode })}
        />
      </div>

      <Card
        index={2}
        title="Tasks this week"
        className="lg:col-span-5"
        action={
          <span className="rounded-full bg-[var(--c-secondary-soft)] px-2.5 py-1 text-[13px] font-extrabold text-[var(--c-secondary-ink)] tabular">
            {weekPct}% done
          </span>
        }
      >
        <AnimatedBarChart
          label="Tasks this week, done and still open, Monday to Sunday"
          data={week.map((d, i) => ({
            label: DAYS[i],
            longLabel: `${shortDate(d.date)}: ${d.done} done, ${d.open} open`,
            empty: d.date > today && d.open === 0,
            segments: [
              { key: 'done', value: d.done, color: 'var(--c-secondary)' },
              {
                key: 'open',
                value: d.open,
                color: 'color-mix(in srgb, var(--c-secondary) 30%, var(--c-card-pure))',
              },
            ],
          }))}
          format={(v) => `${v} task${v === 1 ? '' : 's'}`}
          maxLabel={String(Math.max(4, ...week.map((d) => d.done + d.open)))}
          max={Math.max(4, ...week.map((d) => d.done + d.open))}
          showAverage={false}
          height={170}
          depth3d
        />
        <p className="mt-3 flex gap-4 text-[12px] font-semibold text-[var(--c-muted)]">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[3px] bg-[var(--c-secondary)]" aria-hidden="true" />{' '}
            Done
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="h-3 w-3 rounded-[3px]"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--c-secondary) 30%, var(--c-card-pure))',
              }}
              aria-hidden="true"
            />{' '}
            Still open
          </span>
        </p>
      </Card>

      <Card index={3} title="Habit check-offs, last 16 weeks" className="lg:col-span-7">
        <AnimatedLineChart
          label="Habit check-offs per week, last 16 weeks"
          points={habitWeeks.map((w) => ({ label: shortDate(w.weekEnd), value: w.ticks }))}
          format={(v) => `${v} check-off${v === 1 ? '' : 's'}`}
          color="var(--c-primary)"
          height={190}
        />
      </Card>

      <Card
        index={4}
        title="Life balance"
        className="lg:col-span-4"
        action={
          <button
            type="button"
            onClick={() => onOpenSpace('planner', 'goals')}
            className="text-[13px] font-extrabold text-[var(--c-primary-ink)] cursor-pointer"
          >
            Goals
          </button>
        }
      >
        {areas.length ? (
          <>
            <SegmentRing
              label="Goal progress by life area"
              size={190}
              segments={areas.map((a) => ({
                key: a.lifeArea,
                label: a.label,
                progress: a.totalGoals ? a.progressPct / 100 : 0,
                color: a.color,
              }))}
            >
              <p className="text-[28px] font-extrabold leading-none text-[var(--c-tertiary)] tabular">
                {Math.round(areas.reduce((s, a) => s + a.progressPct, 0) / areas.length)}%
              </p>
              <p className="text-[12px] font-semibold text-[var(--c-muted)]">overall</p>
            </SegmentRing>
          </>
        ) : (
          <p className="text-[13px] font-semibold text-[var(--c-muted)]">
            Add goals in Planner to see your balance.
          </p>
        )}
      </Card>

      <Card index={5} title="Goals by area" className="lg:col-span-4">
        <ul className="space-y-3">
          {areas.map((a, i) => (
            <li key={a.lifeArea}>
              <div className="mb-1 flex justify-between text-[13px] font-bold text-[var(--c-tertiary)]">
                <span>{a.label}</span>
                <span className="text-[var(--c-muted)] tabular">
                  {a.achievedGoals}/{a.totalGoals}
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full sk-well" aria-hidden="true">
                <motion.div
                  className="h-full rounded-full"
                  style={{
                    backgroundColor: a.color,
                    boxShadow: 'inset 0 1px 0 var(--sk-highlight)',
                  }}
                  initial={{ width: '0%' }}
                  animate={{ width: `${a.progressPct}%` }}
                  transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1], delay: 0.3 + i * 0.07 }}
                />
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card
        index={6}
        title="Your year by month"
        className="lg:col-span-12"
        action={
          <span className="text-[12px] font-semibold text-[var(--c-muted)]">
            Darker means more of that month&rsquo;s goals done
          </span>
        }
      >
        <ol className="grid grid-cols-3 gap-2.5 sm:grid-cols-6 lg:grid-cols-12">
          {monthBoxes.map((b, i) => (
            <motion.li
              key={b.month}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ ...springSoft, delay: stagger(i, 0.03) }}
              aria-label={`${MONTHS_LONG[i]}: ${
                b.total ? `${b.done} of ${b.total} monthly goals done` : 'no monthly goals yet'
              }`}
              className={cn(
                'flex min-h-[84px] flex-col justify-between rounded-[14px] border p-2.5',
                MONTH_LEVEL_CLASS[b.level]
              )}
            >
              <span className="text-[12px] font-bold">{MONTHS_LONG[i]}</span>
              <span className="font-display text-[22px] leading-none tabular">
                {b.total ? `${b.done}/${b.total}` : '–'}
              </span>
            </motion.li>
          ))}
        </ol>
      </Card>

      <Card index={6} title="Energy by month" className="lg:col-span-4">
        <AnimatedBarChart
          label="Average energy per month, 1 to 5"
          data={energy.map((v, i) => ({
            label: MONTHS[i],
            longLabel: `${MONTHS_LONG[i]}: ${v === null ? 'not logged' : `${v} of 5`}`,
            empty: v === null,
            segments: v === null ? [] : [{ key: 'e', value: v, color: 'var(--c-primary)' }],
          }))}
          format={(v) => `${v} of 5`}
          maxLabel="5"
          max={5}
          height={150}
          depth3d
        />
      </Card>

      {/* Day-by-day grid */}
      <Card index={7} title={`${year}, day by day`} className="lg:col-span-12">
        <div className="overflow-x-auto pb-1">
          <div
            className="grid min-w-[640px] gap-[3px]"
            style={{
              gridTemplateRows: 'repeat(7, minmax(0, 1fr))',
              gridAutoFlow: 'column',
              gridAutoColumns: 'minmax(0, 1fr)',
            }}
            role="img"
            aria-label={`${nums.daysCheckedIn} days with something logged in ${year}`}
          >
            {cells.map((c, i) =>
              c === null ? (
                <span key={`pad-${i}`} aria-hidden="true" />
              ) : (
                <motion.span
                  key={c.date}
                  aria-hidden="true"
                  title={`${shortDate(c.date)}${c.future ? '' : ` · level ${c.level}`}`}
                  className="aspect-square rounded-[3px]"
                  style={{
                    backgroundColor: c.future ? 'transparent' : heatColor(c.level),
                    boxShadow: c.future
                      ? 'inset 0 0 0 1px var(--c-border)'
                      : c.date === today
                        ? '0 0 0 2px var(--c-primary)'
                        : undefined,
                  }}
                  initial={{ opacity: 0, scale: 0.4 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.25, delay: 0.3 + Math.floor(i / 7) * 0.012 }}
                />
              )
            )}
          </div>
        </div>
        <div className="mt-3 flex items-center justify-end gap-1.5 text-[12px] font-semibold text-[var(--c-muted)]">
          Quiet
          {[0, 1, 2, 3, 4].map((l) => (
            <span
              key={l}
              className="h-3 w-3 rounded-[3px]"
              style={{ backgroundColor: heatColor(l) }}
              aria-hidden="true"
            />
          ))}
          Full day
        </div>
      </Card>
    </div>
  );
};
