import React, { useMemo, useRef, useState } from 'react';
import {
  CalendarCheck2,
  Sparkles,
  CheckCircle2,
  Circle,
  Plus,
  Wallet,
  PiggyBank,
  AlertCircle,
  ArrowUpRight,
  Moon,
  ShieldCheck,
  Clock,
  Check,
  Star,
  Flame,
  Shirt,
} from 'lucide-react';
import {
  StitchCard,
  StitchButton,
  StitchMedallion,
  StitchProgressTrack,
} from '../../components/ui';
import { HabitTreeIllustration } from '../../components/HabitTreeIllustration';
import { ChestyIllustration } from '../../components/ChestyIllustration';
import { ChestyClosetModal } from '../../components/ChestyClosetModal';
import { AffirmationStickyNote } from '../../components/AffirmationStickyNote';
import { FitnessStreakChip } from '../../components/FitnessStreakChip';
import { checkinCompanion, fetchCompanionDashboard } from '../../services/companion';
import {
  addCalendarDays,
  getManilaDateString,
  getManilaHour,
  getManilaWeekBounds,
} from '@chestlist/domain/dates';
import { isEveningHour } from '@chestlist/domain/checkins';
import { formatPHP } from '@chestlist/domain/money';
import { dayTaskProgress, splitTaskList } from '@chestlist/domain/taskList';
import { ENERGY_PRESETS, formatSleepDuration } from '@chestlist/domain/energy';
import { formatMinuteOfDay, PRIORITY_META } from '@chestlist/domain/planner';
import type { EnergyCycleDashboardPayload } from '../../services/energyCycle';
import type { PlannerDashboardPayload } from '../../services/planner';
import type { MonthlyHabitsPayload } from '../../services/habits';
import type {
  ChecklistItem,
  CompanionDashboardPayload,
  EnergyLevel,
  FinancialHealthOverview,
  PrimarySpace,
  TreeIconPack,
} from '@chestlist/domain/types';
import { SundayResetModal } from './SundayResetModal';
import { DailyCheckinCard } from './DailyCheckinCard';
import { NewYearCard } from './NewYearCard';
import { cn } from '../../lib/cn';
import { isHabitDueOn } from '@chestlist/domain/habits';
import { inkSafeFill } from '@chestlist/domain/colorContrast';

interface OverviewViewProps {
  userName?: string;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  discreteMode: boolean;
  treeIconPack?: TreeIconPack;
  financialHealth: FinancialHealthOverview;
  checklist: ChecklistItem[];
  plannerData: PlannerDashboardPayload | null;
  energyData: EnergyCycleDashboardPayload | null;
  habitsData: MonthlyHabitsPayload | null;
  companionData: CompanionDashboardPayload | null;
  onCompanionUpdated: (next: CompanionDashboardPayload) => void;
  onQuickAddTask: (title: string) => Promise<void>;
  onToggleTaskDone: (taskId: string, currentlyDone: boolean) => Promise<void>;
  onQuickSetEnergy: (level: EnergyLevel) => Promise<void>;
  onQuickTickHabit: (habitId: string, currentlyDone: boolean) => Promise<void>;
  /** Adds a Planner daily habit from the check-in. */
  onQuickAddHabit?: (title: string) => Promise<void>;
  onOpenSpace: (space: PrimarySpace, subTab?: string) => void;
  /** Switch Planner → Goals to a given year (New Year card). */
  onOpenGoalsForYear?: (year: number) => void;
  onOpenQuickDeposit: () => void;
  onRefreshAll: () => Promise<void>;
  showToast?: (message: string) => void;
}

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const OverviewView: React.FC<OverviewViewProps> = ({
  userName,
  selectedDate,
  onSelectDate,
  discreteMode,
  treeIconPack = 'botanical',
  financialHealth,
  plannerData,
  energyData,
  habitsData,
  companionData,
  onCompanionUpdated,
  onQuickAddTask,
  onToggleTaskDone,
  onQuickSetEnergy,
  onQuickTickHabit,
  onQuickAddHabit,
  onOpenSpace,
  onOpenGoalsForYear,
  onOpenQuickDeposit,
  onRefreshAll,
  showToast,
}) => {
  // Shared answers (ADR-034): the check-in reloads when these change on this page.
  const checkinSyncKey = [
    energyData?.dailyLog?.energyLevel ?? '',
    ...(plannerData?.tasks ?? [])
      .filter((t) => t.isTopThree && t.scheduledDate === selectedDate)
      .map((t) => `${t.id}:${t.status}`),
  ].join('|');
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [addingTask, setAddingTask] = useState(false);
  const [isSundayModalOpen, setIsSundayModalOpen] = useState(false);
  const [isClosetOpen, setIsClosetOpen] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);

  const refreshCompanion = async () => {
    try {
      onCompanionUpdated(await fetchCompanionDashboard());
    } catch {
      // Chesty's card simply keeps its last state.
    }
  };

  // In the evening, Say Hi opens tonight's check-in instead of a separate hello (ADR-034).
  const [nightSignal, setNightSignal] = useState(0);
  const [checkinExpandSignal, setCheckinExpandSignal] = useState(0);
  const checkinRef = useRef<HTMLDivElement>(null);
  const sayHiOpensNight = selectedDate === getManilaDateString() && isEveningHour(getManilaHour());
  const openNightCheckin = () => {
    setNightSignal((n) => n + 1);
    checkinRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    requestAnimationFrame(() => document.getElementById('checkin-tab-night')?.focus());
  };

  const handleChestyCheckin = async () => {
    if (sayHiOpensNight) {
      openNightCheckin();
      return;
    }
    if (checkingIn) return;
    setCheckingIn(true);
    try {
      const res = await checkinCompanion();
      onCompanionUpdated(res.dashboard);
      if (res.starsAwarded > 0) {
        showToast?.(`${res.dashboard.companion.name} is smiling! +${res.starsAwarded} ★ earned.`);
      } else {
        showToast?.(`You already checked in with ${res.dashboard.companion.name} today.`);
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not check in with Chesty.');
    } finally {
      setCheckingIn(false);
    }
  };

  const { weekStart, isSunday } = useMemo(() => getManilaWeekBounds(selectedDate), [selectedDate]);
  // The weekly reset belongs to the end of the week: show it in the header Fri–Sun only.
  const isWeekendStretch = addCalendarDays(weekStart, 4) <= selectedDate;

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, idx) => {
      const dateStr = addCalendarDays(weekStart, idx);
      return {
        dateStr,
        label: WEEKDAY_SHORT[idx],
        dayNum: Number(dateStr.slice(8, 10)),
        isResetDay: idx === 6,
      };
    });
  }, [weekStart]);

  // One task list (ADR-046): the day's tasks first (starred on top), then overdue ones.
  const taskSplit = useMemo(
    () => splitTaskList(plannerData?.tasks ?? [], selectedDate, getManilaDateString()),
    [plannerData, selectedDate]
  );
  const checklistProgress = useMemo(() => dayTaskProgress(taskSplit.day), [taskSplit]);

  const topTasks = useMemo(
    () => [...taskSplit.day.filter((t) => t.status !== 'done'), ...taskSplit.overdue].slice(0, 5),
    [taskSplit]
  );
  // A badge every task shares tells nothing apart, so only show badges that differ.
  const showTopThreeBadge = topTasks.some((t) => t.isTopThree) && topTasks.some((t) => !t.isTopThree);
  const showPriorityBadge = new Set(topTasks.map((t) => t.priority)).size > 1;

  const budgetPercent =
    financialHealth.weeklyBudgetCentavos > 0
      ? Math.min(
          100,
          Math.round(
            (financialHealth.budgetSpentCentavos / financialHealth.weeklyBudgetCentavos) * 100
          )
        )
      : 0;

  const activeEnergy = energyData?.dailyLog?.energyLevel ?? null;
  const cycleStatus = energyData?.cycleStatus;
  const cycleBadgeText = useMemo(() => {
    if (!cycleStatus || !cycleStatus.trackingEnabled) {
      return 'Cycle tracking off (opt-in)';
    }
    if (!cycleStatus.hasLogs || !cycleStatus.phase) {
      return 'Cycle tracking on · Log start date';
    }
    if (discreteMode) {
      return cycleStatus.discreteLabel;
    }
    return `${cycleStatus.phase} · Day ${cycleStatus.cycleDay}`;
  }, [cycleStatus, discreteMode]);

  const handleAddInlineTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickTaskTitle.trim();
    if (!trimmed || addingTask) return;
    setAddingTask(true);
    try {
      await onQuickAddTask(trimmed);
      setQuickTaskTitle('');
    } finally {
      setAddingTask(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--c-primary-ink)]">
            {selectedDate} · {isSunday ? 'Sunday Reset Day' : 'Daily Overview'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--c-tertiary)] tracking-tight mt-1">
            Good day{userName ? `, ${userName.split(' ')[0]}` : ''}
          </h1>
          <p className="text-xs sm:text-sm font-semibold text-[var(--c-muted)] mt-1">
            Everything calm in one glance — tasks, energy, and money.
          </p>
        </div>

        {isWeekendStretch && (
          <div className="flex flex-wrap items-center gap-2">
            <StitchButton
              id="sunday-reset-button"
              variant={isSunday && !plannerData?.sundayResetCompleted ? 'primary' : 'secondary'}
              onClick={() => setIsSundayModalOpen(true)}
            >
              <CalendarCheck2 className="w-4 h-4" />
              <span>{plannerData?.sundayResetCompleted ? 'View Weekly Reset' : 'Sunday Reset'}</span>
            </StitchButton>
          </div>
        )}
      </div>

      {/* New Year nudge: goals + letter to future me (ADR-032), Dec 26 – Jan 14 only */}
      <NewYearCard
        onOpenGoals={(year) => {
          onOpenGoalsForYear?.(year);
          onOpenSpace('planner', 'goals');
        }}
        showToast={showToast}
      />

      {/* Daily check-in (morning + night) — Trackers & Wrapped (ADR-030) */}
      <div
        ref={checkinRef}
        id="daily-checkin"
        tabIndex={-1}
        onFocus={(e) => {
          if (e.target === e.currentTarget) setCheckinExpandSignal((n) => n + 1);
        }}
        className="scroll-mt-4 outline-none"
      >
        <DailyCheckinCard
          date={selectedDate}
          openNightSignal={nightSignal}
          expandSignal={checkinExpandSignal}
          habits={(habitsData?.habits ?? [])
            .filter(
              (h) =>
                h.cadence === 'daily' &&
                !h.isArchived &&
                isHabitDueOn(h, habitsData?.todayStr ?? selectedDate)
            )
            .map((h) => ({
              id: h.id,
              title: h.title,
              color: h.color,
              done: (habitsData?.logs ?? []).some(
                (l) => l.habitId === h.id && l.logDate === habitsData?.todayStr && l.completed
              ),
            }))}
          onToggleHabit={onQuickTickHabit}
          onAddHabit={onQuickAddHabit}
          showToast={showToast}
          onStarsAwarded={() => {
            void refreshCompanion();
          }}
          onOpenTrackers={() => onOpenSpace('energy-cycle', 'trackers')}
          syncKey={checkinSyncKey}
          onSaved={() => {
            void onRefreshAll();
          }}
        />
      </div>

      {/* Interactive 7-Day Week Strip (Sunday clearly marked as Reset Day) */}
      <StitchCard className="p-3.5 sm:p-4">
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {weekDays.map((day) => {
            const isSelected = day.dateStr === selectedDate;
            return (
              <button
                key={day.dateStr}
                type="button"
                onClick={() => onSelectDate(day.dateStr)}
                aria-pressed={isSelected}
                className={cn(
                  'rounded-[14px] py-2.5 px-1 flex flex-col items-center justify-center transition-all cursor-pointer border',
                  isSelected
                    ? 'bg-[var(--c-primary-btn)] text-white border-transparent shadow-sm'
                    : day.isResetDay
                      ? 'bg-[var(--c-primary-soft)]/70 text-[var(--c-tertiary)] border-[var(--c-border-strong)] hover:bg-[var(--c-primary-soft)]'
                      : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border)] hover:bg-[var(--c-soft)]'
                )}
              >
                <span
                  className={cn(
                    'text-[12px] font-extrabold uppercase tracking-wider',
                    isSelected ? 'text-white' : 'text-[var(--c-muted)]'
                  )}
                >
                  {day.label}
                </span>
                <span className="text-base font-extrabold tabular-numbers mt-0.5">
                  {day.dayNum}
                </span>
                {day.isResetDay && (
                  <>
                    {/* Phones: a dot (the word doesn't fit a 1/7-width cell); wider screens: the word. */}
                    <span
                      aria-hidden="true"
                      className={cn(
                        'sm:hidden w-1.5 h-1.5 rounded-full mt-1',
                        isSelected ? 'bg-white' : 'bg-[var(--c-primary)]'
                      )}
                    />
                    <span
                      className={cn(
                        'max-sm:sr-only text-[12px] font-extrabold uppercase mt-0.5 px-1.5 rounded-full',
                        isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-[var(--c-card-pure)] text-[var(--c-primary-ink)]'
                      )}
                    >
                      Reset
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
        {!isWeekendStretch && (
          <div className="flex justify-end pt-2">
            <button
              id="sunday-reset-button"
              type="button"
              onClick={() => setIsSundayModalOpen(true)}
              className="text-xs font-extrabold text-[var(--c-primary-ink)] inline-flex items-center gap-1 hover:underline cursor-pointer min-h-9 px-1"
            >
              <CalendarCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{plannerData?.sundayResetCompleted ? 'View weekly reset' : 'Weekly reset'}</span>
            </button>
          </div>
        )}
      </StitchCard>

      {/* Conditional Sunday Reset Banner */}
      {isSunday && !plannerData?.sundayResetCompleted && (
        <StitchCard
          tone="primarySoft"
          className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <StitchMedallion tone="primary" size="md">
              <CalendarCheck2 className="w-5 h-5" />
            </StitchMedallion>
            <div>
              <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">
                Ready for your Sunday Reset?
              </h2>
              <p className="text-xs font-semibold text-[var(--c-muted)] mt-0.5">
                Carry unfinished tasks cleanly into next week and keep a calm record of your wins.
                Evening expenses still count through 11:59 PM.
              </p>
            </div>
          </div>
          <StitchButton onClick={() => setIsSundayModalOpen(true)} className="shrink-0">
            Start Sunday Reset
          </StitchButton>
        </StitchCard>
      )}

      {/* Main 12-Col Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 7 Cols: Priorities + Time Blocks + Unlocked Checklist */}
        <div className="lg:col-span-7 space-y-5">
          {/* Today's Priorities Card with inline add (zero Cmd+K modal) */}
          <StitchCard className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <StitchMedallion tone="primary" size="sm">
                  <CheckCircle2 className="w-4 h-4" />
                </StitchMedallion>
                <div>
                  <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">
                    Today’s Priorities
                  </h2>
                  <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                    {!plannerData
                      ? 'Loading…'
                      : topTasks.length > 0
                        ? `${topTasks.length} open · tap to mark done`
                        : 'Nothing open for today'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenSpace('planner', 'today')}
                className="text-xs font-extrabold text-[var(--c-primary-ink)] inline-flex items-center gap-1 hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>
                  <span className="max-sm:hidden">Open </span>Planner
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>

            <form onSubmit={handleAddInlineTask} className="flex items-center gap-2 min-w-0">
              <input
                type="text"
                value={quickTaskTitle}
                onChange={(e) => setQuickTaskTitle(e.target.value)}
                placeholder="Add a priority for today..."
                aria-label="Add a priority for today"
                className="flex-1 min-w-0 chest-input px-3.5 py-2.5 text-xs"
              />
              <StitchButton
                type="submit"
                size="sm"
                disabled={addingTask || !quickTaskTitle.trim()}
                className="shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Add</span>
              </StitchButton>
            </form>

            {!plannerData ? (
              <p role="status" className="text-xs font-semibold text-[var(--c-muted)] py-2">
                Loading today’s priorities…
              </p>
            ) : topTasks.length === 0 ? (
              <div className="rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-4 text-center">
                <p className="text-xs font-bold text-[var(--c-muted)]">
                  Your priority list is clear! Add a task above or head to Planner.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {topTasks.map((task) => {
                  const pMeta = PRIORITY_META[task.priority];
                  return (
                    <li
                      key={task.id}
                      className="flex items-center justify-between gap-3 rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3.5 py-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => void onToggleTaskDone(task.id, task.status === 'done')}
                        className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                      >
                        {task.status === 'done' ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--c-secondary-ink)] shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-[var(--c-muted)] group-hover:text-[var(--c-primary-ink)] shrink-0" />
                        )}
                        <span
                          className={cn(
                            'text-xs font-bold truncate',
                            task.status === 'done'
                              ? 'line-through text-[var(--c-muted)]'
                              : 'text-[var(--c-tertiary)]'
                          )}
                        >
                          {task.title}
                        </span>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {showTopThreeBadge && task.isTopThree && (
                          <span className="text-[12px] font-extrabold px-2 py-0.5 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)]">
                            Top 3
                          </span>
                        )}
                        {showPriorityBadge && (
                          <span
                            className="text-[12px] font-extrabold px-2 py-0.5 rounded-full"
                            style={{ backgroundColor: pMeta.softBg, color: pMeta.inkColor }}
                          >
                            {pMeta.shortLabel}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Unlocked Checklist Companion Progress Strip */}
            <div className="pt-3 border-t border-[var(--c-border)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => onOpenSpace('planner', 'today')}
                  className="font-extrabold text-[var(--c-tertiary)] hover:underline cursor-pointer"
                >
                  Today&rsquo;s tasks
                </button>
                <span className="font-extrabold tabular-numbers text-[var(--c-secondary-ink)]">
                  {checklistProgress.total > 0
                    ? `${checklistProgress.completed} of ${checklistProgress.total} done`
                    : 'Empty'}
                </span>
              </div>
              <StitchProgressTrack
                value={checklistProgress.percentage}
                tone="secondary"
                label="Today's tasks completion"
              />
              <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                {checklistProgress.mascotCaption}
              </p>
            </div>
          </StitchCard>

          {/* Today's Time Blocks Preview */}
          <StitchCard className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[var(--c-primary-ink)]" />
                <h2 className="text-sm font-extrabold text-[var(--c-tertiary)]">
                  Today’s Time Blocks
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onOpenSpace('planner', 'today')}
                className="text-xs font-extrabold text-[var(--c-primary-ink)] hover:underline cursor-pointer"
              >
                Edit schedule
              </button>
            </div>

            {!plannerData ? (
              <p role="status" className="text-xs font-semibold text-[var(--c-muted)]">
                Loading today’s schedule…
              </p>
            ) : plannerData.todayBlocks.length > 0 ? (
              <div className="space-y-2">
                {plannerData.todayBlocks.slice(0, 4).map((block) => (
                  <div
                    key={block.id}
                    className="flex items-center justify-between gap-3 rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-8 rounded-full shrink-0"
                        style={{ backgroundColor: block.color }}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-[var(--c-tertiary)] truncate">
                          {block.title}
                        </p>
                        <p className="text-[12px] font-semibold text-[var(--c-muted)] tabular-numbers">
                          {formatMinuteOfDay(block.startMinute)} –{' '}
                          {formatMinuteOfDay(block.endMinute)}
                        </p>
                      </div>
                    </div>
                    <span className="text-[12px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-[var(--c-soft)] text-[var(--c-muted)]">
                      {block.isCompleted ? 'Done' : 'Planned'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs font-semibold text-[var(--c-muted)]">
                No time blocks set yet for {selectedDate}. Add one in Planner or let the Energy Day
                Coach draft a gentle schedule.
              </p>
            )}
          </StitchCard>

          {/* Today's Growing Habit Tree 1-Tap Bloom Card (R-40) */}
          <StitchCard className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <HabitTreeIllustration
                  stage={habitsData?.analytics.todayTree.stage ?? 1}
                  size="md"
                  pack={treeIconPack}
                />
                <div>
                  <span className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-secondary-ink)]">
                    Today’s Habit Tree · Stage {habitsData?.analytics.todayTree.stage ?? 1}/5
                  </span>
                  <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">
                    {habitsData?.analytics.todayTree.name ?? 'Seed'} (
                    {habitsData?.analytics.momentumRings.todayPct ?? 0}%)
                  </h2>
                  <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                    Tap a habit below to watch your tree grow
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenSpace('planner', 'habits')}
                className="text-xs font-extrabold text-[var(--c-primary-ink)] inline-flex items-center gap-1 hover:underline cursor-pointer shrink-0"
              >
                <span>Habit Forest</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {(() => {
              if (!habitsData) {
                return (
                  <p role="status" className="text-xs font-semibold text-[var(--c-muted)]">
                    Loading your habits…
                  </p>
                );
              }
              const todayKey = habitsData?.todayStr ?? selectedDate;
              const dailyHabits = (habitsData?.habits ?? []).filter(
                (h) => h.cadence === 'daily' && !h.isArchived && isHabitDueOn(h, todayKey)
              );
              if (dailyHabits.length === 0) {
                return (
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    Plant your first habit in Planner → Habits to grow your daily forest.
                  </p>
                );
              }
              return (
                <div className="flex flex-wrap gap-2">
                  {dailyHabits.map((h) => {
                    const done = (habitsData?.logs ?? []).some(
                      (l) => l.habitId === h.id && l.logDate === todayKey && l.completed
                    );
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => void onQuickTickHabit(h.id, done)}
                        aria-pressed={done}
                        className={cn(
                          'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold border transition-all cursor-pointer',
                          done
                            ? 'text-white border-transparent shadow-xs'
                            : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border-strong)] hover:bg-[var(--c-soft)]'
                        )}
                        style={done ? { backgroundColor: inkSafeFill(h.color) } : undefined}
                      >
                        <span
                          className={cn(
                            'w-4 h-4 rounded-full flex items-center justify-center',
                            done ? 'bg-white/25' : 'border border-[var(--c-border-strong)]'
                          )}
                        >
                          {done && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                        </span>
                        <span>{h.title}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </StitchCard>
        </div>

        {/* Right 5 Cols: Money Pulse + Energy & Cycle + Daily Affirmation + Chesty */}
        <div className="lg:col-span-5 space-y-5">
          {/* Money Pulse Card (Honors Discrete Mode ₱••••) */}
          <StitchCard className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <StitchMedallion tone="primary" size="sm">
                  <Wallet className="w-4 h-4" />
                </StitchMedallion>
                <div>
                  <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">Money Pulse</h2>
                  <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                    {financialHealth.weekRangeLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenSpace('finances', 'budget')}
                className="text-xs font-extrabold text-[var(--c-primary-ink)] inline-flex items-center gap-1 hover:underline cursor-pointer"
              >
                <span>Finances</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-bold text-[var(--c-muted)]">
                  Left in weekly budget
                </span>
                <span className="text-xl font-extrabold tabular-numbers text-[var(--c-tertiary)]">
                  {formatPHP(financialHealth.budgetLeftCentavos, { discrete: discreteMode })}
                </span>
              </div>
              <StitchProgressTrack
                value={budgetPercent}
                tone={budgetPercent >= 80 ? 'alert' : 'primary'}
                label="Weekly budget usage"
              />
              <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--c-muted)] tabular-numbers">
                <span>
                  Spent:{' '}
                  {formatPHP(financialHealth.budgetSpentCentavos, { discrete: discreteMode })}
                </span>
                <span>
                  Limit:{' '}
                  {financialHealth.weeklyBudgetCentavos > 0
                    ? formatPHP(financialHealth.weeklyBudgetCentavos, { discrete: discreteMode })
                    : 'Not set'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3">
                <span className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                  Alkansya Saved
                </span>
                <p className="text-base font-extrabold tabular-numbers text-[var(--c-secondary-ink)] mt-1">
                  {formatPHP(financialHealth.totalSavedCentavos, { discrete: discreteMode })}
                </p>
              </div>
              <div className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3">
                <span className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                  All Accounts
                </span>
                <p className="text-base font-extrabold tabular-numbers text-[var(--c-tertiary)] mt-1">
                  {formatPHP(financialHealth.allAccountsTotalCentavos, { discrete: discreteMode })}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <StitchButton
                variant="secondary"
                size="sm"
                onClick={onOpenQuickDeposit}
                className="flex-1"
              >
                <PiggyBank className="w-4 h-4 shrink-0" />
                <span>Deposit to Alkansya</span>
              </StitchButton>
              <StitchButton
                variant="secondary"
                size="sm"
                onClick={() => onOpenSpace('finances', 'debt-wallet')}
              >
                <Wallet className="w-4 h-4 shrink-0" />
                <span>Wallet</span>
              </StitchButton>
            </div>

            {/* Conditional 3-day Debt Reminder */}
            {financialHealth.activeReminders.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenSpace('finances', 'debt-wallet')}
                className="w-full text-left rounded-[14px] bg-[var(--c-alert-soft)] border border-[var(--c-alert)]/30 p-3 flex items-start gap-2.5 cursor-pointer hover:opacity-95"
              >
                <AlertCircle className="w-4 h-4 text-[var(--c-alert)] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[var(--c-alert)]">
                    {financialHealth.activeReminders[0].debt.title} ·{' '}
                    {financialHealth.activeReminders[0].message}
                  </p>
                  <p className="text-[12px] font-semibold text-[var(--c-tertiary)]">
                    Remaining:{' '}
                    {formatPHP(financialHealth.activeReminders[0].debt.remainingCentavos, {
                      discrete: discreteMode,
                    })}
                  </p>
                </div>
              </button>
            )}
          </StitchCard>

          {/* Energy & Cycle Check-in Card (Discrete Mode aware!) */}
          <StitchCard className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <StitchMedallion tone="secondary" size="sm">
                  <Sparkles className="w-4 h-4" />
                </StitchMedallion>
                <div>
                  <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">
                    Energy &amp; Cycle
                  </h2>
                  <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                    {cycleBadgeText}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenSpace('energy-cycle', 'dashboard')}
                className="text-xs font-extrabold text-[var(--c-primary-ink)] inline-flex items-center gap-1 hover:underline cursor-pointer"
              >
                <span>Open</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {energyData?.fitness && (
              <FitnessStreakChip
                streak={energyData.fitness.streak}
                onClick={() => onOpenSpace('energy-cycle', 'dashboard')}
              />
            )}

            {/* Quick Energy Scrubber */}
            <div className="space-y-1.5">
              <p className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                How charged do you feel today?
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {ENERGY_PRESETS.map((preset) => {
                  const selected = activeEnergy === preset.level;
                  return (
                    <button
                      key={preset.level}
                      type="button"
                      onClick={() => void onQuickSetEnergy(preset.level)}
                      aria-pressed={selected}
                      className={cn(
                        'py-2 px-2 rounded-[12px] text-xs font-extrabold border transition-all cursor-pointer',
                        selected
                          ? 'bg-[var(--c-primary-btn)] text-white border-transparent shadow-xs'
                          : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border)] hover:bg-[var(--c-soft)]'
                      )}
                    >
                      {preset.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sleep & Capacity Snapshot */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3">
                <span className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-muted)] flex items-center gap-1">
                  <Moon className="w-3 h-3 text-[var(--c-primary-ink)]" />
                  Sleep
                </span>
                <p className="text-base font-extrabold tabular-numbers text-[var(--c-tertiary)] mt-1">
                  {formatSleepDuration(energyData?.dailyLog?.sleepMinutes)}
                </p>
                <p className="text-[12px] font-semibold text-[var(--c-muted)] truncate">
                  {energyData?.sleepQuality.label || 'Log sleep or import Huawei'}
                </p>
              </div>

              <div className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3">
                <span className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                  Gentle Focus Budget
                </span>
                <p className="text-base font-extrabold tabular-numbers text-[var(--c-secondary-ink)] mt-1">
                  {formatSleepDuration(energyData?.recommendedCapacityMinutes ?? 180)}
                </p>
                <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                  Auto-adjusted to your pace
                </p>
              </div>
            </div>

            {discreteMode && (
              <p className="text-[12px] font-semibold text-[var(--c-secondary-ink)] flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Discrete Mode is active — balances &amp; cycle labels stay subtle.</span>
              </p>
            )}
          </StitchCard>

          <AffirmationStickyNote
            selectedDate={selectedDate}
            affirmation={plannerData?.dailyPlan?.affirmation ?? ''}
            onSaved={onRefreshAll}
            showToast={showToast}
            compact
          />

          {/* Cozy Chesty Companion Card (R-32..R-34, strictly independent from Checklist Companion) */}
          {companionData && (
            <StitchCard className="space-y-3.5">
              <div className="flex items-center gap-3.5">
                <ChestyIllustration
                  stage={companionData.stageInfo.stage}
                  equippedHat={companionData.companion.equippedHat}
                  equippedAccessory={companionData.companion.equippedAccessory}
                  equippedAura={companionData.companion.equippedAura}
                  happy={companionData.checkedInToday}
                  size="md"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-primary-ink)]">
                      Stage {companionData.stageInfo.stage}/5 · {companionData.stageInfo.name}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)] text-[12px] font-extrabold tabular-numbers">
                      <Star className="w-3 h-3 fill-current" />
                      <span>{companionData.starsBalance}</span>
                    </span>
                  </div>
                  <h2 className="text-base font-extrabold text-[var(--c-tertiary)] truncate">
                    {companionData.companion.name}
                  </h2>
                  <p className="text-[12px] font-semibold text-[var(--c-muted)] flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-[var(--c-secondary-ink)] shrink-0" />
                    <span>
                      {companionData.companion.currentStreak}-day calm streak
                      {companionData.companion.bestStreak > companionData.companion.currentStreak
                        ? ` · Best ${companionData.companion.bestStreak}d`
                        : ''}
                    </span>
                  </p>
                </div>
              </div>

              <div className="space-y-1">
                <StitchProgressTrack
                  value={companionData.progressToNextPct}
                  tone="primary"
                  label="Chesty evolution stage progress"
                />
                <div className="flex items-center justify-between text-[12px] font-bold text-[var(--c-muted)] tabular-numbers">
                  <span>{companionData.lifetimeStars} lifetime ★</span>
                  <span>
                    {companionData.stageInfo.nextStageStars != null
                      ? `${companionData.starsNeededForNext} ★ to Stage ${companionData.stageInfo.stage + 1}`
                      : 'Golden Hearth reached'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {companionData.checkedInToday ? (
                  <div className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-[12px] bg-[var(--c-secondary-soft)] text-[var(--c-secondary-ink)] py-2 px-3 text-xs font-extrabold">
                    <Check className="w-3.5 h-3.5" strokeWidth={2.8} />
                    <span>Checked in today</span>
                  </div>
                ) : (
                  <StitchButton
                    type="button"
                    size="sm"
                    disabled={checkingIn}
                    onClick={() => void handleChestyCheckin()}
                    className="flex-1"
                  >
                    <Star className="w-3.5 h-3.5" />
                    <span>
                      {checkingIn
                        ? 'Checking in...'
                        : sayHiOpensNight
                          ? 'Night check-in (+5 ★)'
                          : 'Say Hi (+5 ★)'}
                    </span>
                  </StitchButton>
                )}

                <StitchButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setIsClosetOpen(true)}
                >
                  <Shirt className="w-3.5 h-3.5 shrink-0" />
                  <span>Closet</span>
                </StitchButton>
              </div>
            </StitchCard>
          )}
        </div>
      </div>

      <SundayResetModal
        open={isSundayModalOpen}
        onOpenChange={setIsSundayModalOpen}
        date={selectedDate}
        financialHealth={financialHealth}
        discreteMode={discreteMode}
        habitCompletionPct={habitsData?.analytics.momentumRings.last7DaysPct ?? 0}
        onCompleted={onRefreshAll}
        showToast={showToast}
      />

      {companionData && (
        <ChestyClosetModal
          open={isClosetOpen}
          onOpenChange={setIsClosetOpen}
          data={companionData}
          onUpdated={onCompanionUpdated}
          showToast={showToast}
        />
      )}
    </div>
  );
};
