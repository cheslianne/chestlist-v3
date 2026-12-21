import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Plus, Timer } from 'lucide-react';
import {
  ClayIcon,
  Icon3D,
  TactileCheckButton,
  StitchButton,
  type ClayIconName,
} from '../../components/ui';
import {
  breakLabel,
  buildDayTimeline,
  formatDurationShort,
  manilaMinuteOfDay,
} from '@chestlist/domain/dayTimeline';
import { formatMinuteOfDay } from '@chestlist/domain/planner';
import type { PlannerTask, TimeBlock } from '@chestlist/domain/types';
import { springSoft, stagger } from '../../lib/motion';
import { cn } from '../../lib/cn';

/** Picks a clay icon from a block or task's category / title words. */
export function iconForActivity(text: string): ClayIconName {
  const t = text.toLowerCase();
  if (/water|drink|hydrat|glass/.test(t)) return 'drop';
  if (/breakfast|lunch|dinner|meal|food|eat|snack|cook/.test(t)) return 'bowl';
  if (/coffee|tea|break/.test(t)) return 'cup';
  if (/study|school|class|read|book|exam|thesis|capstone|homework/.test(t)) return 'book';
  if (/workout|gym|walk|run|exercise|stretch|yoga/.test(t)) return 'dumbbell';
  if (/sleep|nap|bed|wind down/.test(t)) return 'moon';
  if (/wake|morning|routine/.test(t)) return 'sun';
  if (/money|budget|pay|bill|bank|expense|allowance|save|saving/.test(t)) return 'coin';
  if (/shop|grocer|errand|buy/.test(t)) return 'cart';
  if (/clean|chore|laundry|home|house/.test(t)) return 'home';
  if (/commute|travel|bus|jeep|train/.test(t)) return 'bus';
  if (/church|pray|family|friend|call|date/.test(t)) return 'heart';
  if (/skin|self-care|bath|shower/.test(t)) return 'drop';
  if (/write|journal|diary|note/.test(t)) return 'pencil';
  if (/work|meeting|call/.test(t)) return 'folder';
  return 'calendar';
}

// The Manila clock as an external store, re-read every 30 s while today is shown.
const subscribeClock = (onChange: () => void) => {
  const id = window.setInterval(onChange, 30_000);
  return () => window.clearInterval(id);
};
const noopSubscribe = () => () => {};

function useNowMinute(enabled: boolean): number | null {
  return useSyncExternalStore(
    enabled ? subscribeClock : noopSubscribe,
    () => (enabled ? manilaMinuteOfDay() : null),
    () => null
  );
}

const capsuleHeight = (minutes: number) =>
  Math.round(Math.min(148, Math.max(56, 40 + minutes * 0.9)));

function timeParts(minute: number): { time: string; suffix: string } {
  const [time, suffix] = formatMinuteOfDay(minute).split(' ');
  return { time, suffix };
}

export interface DayTimelineProps {
  selectedDate: string;
  todayDate: string;
  blocks: TimeBlock[] | null;
  dayTasks: PlannerTask[];
  overdueTasks: PlannerTask[];
  onToggleTask: (taskId: string, currentlyDone: boolean) => Promise<void>;
  onToggleBlock: (block: TimeBlock) => Promise<void>;
  onAddTask: (title: string) => Promise<void>;
  onOpenPlanner: () => void;
}

/**
 * "Your day": capsules as tall as the block is long, the current one filling as time passes,
 * free gaps shown as breaks, then the day's other tasks and anything carried from earlier days.
 */
export const DayTimeline: React.FC<DayTimelineProps> = ({
  selectedDate,
  todayDate,
  blocks,
  dayTasks,
  overdueTasks,
  onToggleTask,
  onToggleBlock,
  onAddTask,
  onOpenPlanner,
}) => {
  const isToday = selectedDate === todayDate;
  const now = useNowMinute(isToday);
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [showAllTasks, setShowAllTasks] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const rows = useMemo(
    () => buildDayTimeline(blocks ?? [], now, selectedDate < todayDate),
    [blocks, now, selectedDate, todayDate]
  );

  // Tasks already shown as a block (linked by taskId) are not repeated in "Anytime".
  const blockTaskIds = new Set((blocks ?? []).map((b) => b.taskId).filter(Boolean));
  const anytime = dayTasks.filter((t) => !blockTaskIds.has(t.id));
  // Ticked tasks fold away into "Done (n)" so the next open one moves up (Dec 22 redesign).
  const anytimeOpen = anytime.filter((t) => t.status !== 'done');
  const anytimeDone = anytime.filter((t) => t.status === 'done');
  const visibleAnytime = showAllTasks ? anytimeOpen : anytimeOpen.slice(0, 4);
  const doneCount =
    dayTasks.filter((t) => t.status === 'done').length +
    (blocks ?? []).filter((b) => b.isCompleted && !b.taskId).length;
  const totalCount = dayTasks.length + (blocks ?? []).filter((b) => !b.taskId).length;

  const blockDone = (b: TimeBlock) =>
    b.taskId
      ? dayTasks.find((t) => t.id === b.taskId)?.status === 'done' || b.isCompleted
      : b.isCompleted;

  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || adding) return;
    setAdding(true);
    try {
      await onAddTask(trimmed);
      setTitle('');
    } finally {
      setAdding(false);
    }
  };

  const loading = blocks === null;
  const empty = !loading && rows.length === 0 && anytime.length === 0 && overdueTasks.length === 0;
  let rowIndex = 0;

  return (
    <section
      aria-labelledby="your-day-heading"
      className="sk-card rounded-[24px] border bg-[var(--c-card)] p-4 sm:p-5"
    >
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Icon3D name="spiral-calendar" size={34} />
          <div className="min-w-0">
            <h2
              id="your-day-heading"
              className="text-[17px] font-extrabold text-[var(--c-tertiary)] leading-tight"
            >
              Your day
            </h2>
            <p className="text-[12px] font-semibold text-[var(--c-muted)] tabular">
              {loading
                ? 'Loading…'
                : totalCount > 0
                  ? `${doneCount} of ${totalCount} done`
                  : 'Nothing planned yet'}
            </p>
          </div>
        </div>
        <StitchButton variant="outlined" size="sm" onClick={onOpenPlanner} className="shrink-0">
          <span>Planner</span>
          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        </StitchButton>
      </header>

      {loading && (
        <p role="status" className="mt-4 text-[13px] font-semibold text-[var(--c-muted)]">
          Loading your day…
        </p>
      )}

      {empty && (
        <div className="mt-4 flex flex-col items-center gap-2 rounded-[18px] sk-well px-4 py-5 text-center">
          <Icon3D name="sparkles" size={44} />
          <p className="text-[14px] font-bold text-[var(--c-tertiary)]">A free day so far</p>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            Add a task below, or plan time blocks in Planner.
          </p>
        </div>
      )}

      {rows.length > 0 && (
        <ol className="mt-4" aria-label="Time blocks">
          {rows.map((row) => {
            const i = rowIndex++;
            if (row.kind === 'gap') {
              return (
                <motion.li
                  key={`gap-${row.startMinute}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...springSoft, delay: stagger(i) }}
                  className="grid grid-cols-[44px_44px_minmax(0,1fr)] gap-x-3"
                >
                  <span />
                  <span className="flex justify-center" aria-hidden="true">
                    <span className="w-0 h-12 border-l-2 border-dashed border-[var(--c-border-strong)]" />
                  </span>
                  <p className="self-center flex items-center gap-1.5 text-[13px] font-semibold text-[var(--c-muted)]">
                    <Timer className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {row.isNow && (
                      <span className="font-extrabold text-[var(--c-primary-ink)]">Free now ·</span>
                    )}
                    <span>{breakLabel(row.minutes)}</span>
                  </p>
                </motion.li>
              );
            }
            const b = row.block;
            const done = blockDone(b);
            const start = timeParts(b.startMinute);
            const h = capsuleHeight(row.durationMinutes);
            const color = b.color || 'var(--c-primary)';
            const filled = done ? 1 : row.progress;
            const isLast = i === rows.length - 1;
            return (
              <motion.li
                key={b.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...springSoft, delay: stagger(i) }}
                className="grid grid-cols-[44px_44px_minmax(0,1fr)_auto] gap-x-3"
              >
                <p
                  className={cn(
                    'pt-3 text-right leading-tight tabular',
                    row.state === 'now' ? 'text-[var(--c-tertiary)]' : 'text-[var(--c-muted)]'
                  )}
                >
                  <span className="block text-[13px] font-bold">{start.time}</span>
                  <span className="block text-[11px] font-semibold">{start.suffix}</span>
                </p>

                <div className="relative flex flex-col items-center" aria-hidden="true">
                  <div
                    className="relative w-11 overflow-hidden rounded-full"
                    style={{
                      height: h,
                      backgroundColor: `color-mix(in srgb, ${color} 18%, var(--c-card-pure))`,
                      boxShadow: 'var(--sk-well-shadow)',
                    }}
                  >
                    <motion.div
                      className="absolute inset-x-0 top-0"
                      style={{
                        backgroundColor: color,
                        boxShadow: 'inset 0 1px 0 var(--sk-highlight)',
                      }}
                      initial={{ height: '0%' }}
                      animate={{ height: `${Math.round(filled * 100)}%` }}
                      transition={{ duration: 1, ease: [0.16, 1, 0.3, 1], delay: stagger(i) + 0.1 }}
                    />
                    <span className="absolute left-1/2 top-1.5 -translate-x-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--c-card-pure)] sk-elevated">
                      <ClayIcon
                        name={iconForActivity(`${b.category ?? ''} ${b.title}`)}
                        size={22}
                      />
                    </span>
                  </div>
                  {!isLast && <span className="w-0.5 flex-1 min-h-3 bg-[var(--c-border-strong)]" />}
                </div>

                <div className="min-w-0 pt-2 pb-4">
                  {row.state === 'now' && !done && row.minutesLeft !== null && (
                    <p className="text-[12px] font-extrabold text-[var(--c-primary-ink)] tabular">
                      {formatDurationShort(row.minutesLeft)} remaining
                    </p>
                  )}
                  {row.state === 'next' && !done && (
                    <p className="text-[12px] font-extrabold text-[var(--c-secondary-ink)]">Next</p>
                  )}
                  <p
                    className={cn(
                      'text-[15px] font-extrabold leading-snug [overflow-wrap:anywhere]',
                      done ? 'line-through text-[var(--c-muted)]' : 'text-[var(--c-tertiary)]'
                    )}
                  >
                    {b.title}
                  </p>
                  <p className="text-[12px] font-semibold text-[var(--c-muted)] tabular">
                    {formatMinuteOfDay(b.startMinute)} – {formatMinuteOfDay(b.endMinute)} ·{' '}
                    {formatDurationShort(row.durationMinutes)}
                  </p>
                </div>

                <div className="pt-2">
                  <TactileCheckButton
                    shape="round"
                    size="sm"
                    checked={done}
                    disabled={busy !== null}
                    onCheckedChange={() =>
                      void run(b.id, () =>
                        b.taskId ? onToggleTask(b.taskId, Boolean(done)) : onToggleBlock(b)
                      )
                    }
                    label={`Mark ${b.title} ${done ? 'not done' : 'done'}`}
                  />
                </div>
              </motion.li>
            );
          })}
        </ol>
      )}

      {(anytime.length > 0 || overdueTasks.length > 0) && (
        <div className={cn(rows.length > 0 && 'mt-2 pt-4 border-t border-[var(--c-border)]')}>
          {anytime.length > 0 && (
            <>
              <h3 className="text-[13px] font-extrabold text-[var(--c-muted)] mb-2">
                Anytime today
              </h3>
              <ul className="space-y-2">
                <AnimatePresence initial={false}>
                  {visibleAnytime.map((t, i) => (
                    <TaskRowCompact
                      key={t.id}
                      task={t}
                      index={i}
                      busy={busy !== null}
                      onToggle={() => void run(t.id, () => onToggleTask(t.id, t.status === 'done'))}
                    />
                  ))}
                </AnimatePresence>
              </ul>
              {anytimeOpen.length === 0 && (
                <p className="text-[13px] font-semibold text-[var(--c-muted)]">All done here.</p>
              )}
              {anytimeOpen.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllTasks((v) => !v)}
                  className="mt-2 min-h-10 px-1 text-[13px] font-extrabold text-[var(--c-primary-ink)] cursor-pointer"
                >
                  {showAllTasks ? 'Show less' : `Show ${anytimeOpen.length - 4} more`}
                </button>
              )}
              {anytimeDone.length > 0 && (
                <>
                  <button
                    type="button"
                    aria-expanded={showDone}
                    onClick={() => setShowDone((v) => !v)}
                    className="mt-2 flex min-h-10 items-center gap-1 px-1 text-[13px] font-extrabold text-[var(--c-muted)] cursor-pointer"
                  >
                    {showDone ? 'Hide done' : `Done (${anytimeDone.length})`}
                  </button>
                  {showDone && (
                    <ul className="space-y-2">
                      <AnimatePresence initial={false}>
                        {anytimeDone.map((t, i) => (
                          <TaskRowCompact
                            key={t.id}
                            task={t}
                            index={i}
                            busy={busy !== null}
                            onToggle={() =>
                              void run(t.id, () => onToggleTask(t.id, t.status === 'done'))
                            }
                          />
                        ))}
                      </AnimatePresence>
                    </ul>
                  )}
                </>
              )}
            </>
          )}
          {overdueTasks.length > 0 && (
            <>
              <h3 className="text-[13px] font-extrabold text-[var(--c-muted)] mt-4 mb-2">
                From earlier days
              </h3>
              <ul className="space-y-2">
                {overdueTasks.slice(0, 3).map((t, i) => (
                  <TaskRowCompact
                    key={t.id}
                    task={t}
                    index={i}
                    busy={busy !== null}
                    note={t.scheduledDate ?? t.dueDate ?? undefined}
                    onToggle={() => void run(t.id, () => onToggleTask(t.id, t.status === 'done'))}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      <form onSubmit={submit} className="mt-4 flex items-center gap-2">
        <label htmlFor="your-day-add" className="sr-only">
          Add a task for today
        </label>
        <input
          id="your-day-add"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a task…"
          autoComplete="off"
          className="chest-input min-w-0 flex-1 px-3.5 py-2.5 text-[14px]"
        />
        <StitchButton
          type="submit"
          size="md"
          disabled={adding || !title.trim()}
          className="shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Add</span>
        </StitchButton>
      </form>
    </section>
  );
};

const shortDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const TaskRowCompact: React.FC<{
  task: PlannerTask;
  index: number;
  busy: boolean;
  note?: string;
  onToggle: () => void;
}> = ({ task, index, busy, note, onToggle }) => {
  const done = task.status === 'done';
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ ...springSoft, delay: stagger(index, 0.03) }}
      className="flex items-center gap-3 rounded-[16px] bg-[var(--c-card-pure)] px-3 py-2.5 sk-elevated"
    >
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full sk-well"
        aria-hidden="true"
      >
        <ClayIcon name={iconForActivity(`${task.category} ${task.title}`)} size={22} />
      </span>
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'text-[14px] font-bold leading-snug [overflow-wrap:anywhere]',
            done ? 'line-through text-[var(--c-muted)]' : 'text-[var(--c-tertiary)]'
          )}
        >
          {task.isTopThree && !done && (
            <span className="mr-1 text-[var(--c-sticky-muted)]" aria-label="Top 3">
              ★
            </span>
          )}
          {task.title}
        </p>
        {note && (
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">From {shortDate(note)}</p>
        )}
      </div>
      <TactileCheckButton
        shape="round"
        size="sm"
        checked={done}
        disabled={busy}
        onCheckedChange={onToggle}
        label={`Mark ${task.title} ${done ? 'not done' : 'done'}`}
      />
    </motion.li>
  );
};
