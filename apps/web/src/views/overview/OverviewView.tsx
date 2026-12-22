import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CalendarCheck2, ChevronDown, ShieldCheck } from 'lucide-react';
import { Icon3D, StitchButton } from '../../components/ui';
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
import { splitTaskList } from '@chestlist/domain/taskList';
import { formatSleepDuration } from '@chestlist/domain/energy';
import type { EnergyCycleDashboardPayload } from '../../services/energyCycle';
import { updateTimeBlock, type PlannerDashboardPayload } from '../../services/planner';
import type { MonthlyHabitsPayload } from '../../services/habits';
import type {
  ChecklistItem,
  CompanionDashboardPayload,
  EnergyLevel,
  FinancialHealthOverview,
  PrimarySpace,
  TimeBlock,
  TreeIconPack,
} from '@chestlist/domain/types';
import { SundayResetModal } from './SundayResetModal';
import { DailyCheckinCard } from './DailyCheckinCard';
import { NewYearCard } from './NewYearCard';
import { DayTimeline } from './DayTimeline';
import { TodayTiles } from './TodayTiles';
import { ChestyStrip } from './ChestyStrip';
import { VisionBoard } from './VisionBoard';
import { YearDashboard } from './YearDashboard';
import { cn } from '../../lib/cn';
import { isHabitDueOn } from '@chestlist/domain/habits';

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
  // Kept in the props for App; the habit tree now lives in Planner → Habits.
  treeIconPack: _treeIconPack,
  financialHealth,
  plannerData,
  energyData,
  habitsData,
  companionData,
  onCompanionUpdated,
  onQuickAddTask,
  onToggleTaskDone,
  // Energy is set in the morning check-in (shared answers, ADR-034).
  onQuickSetEnergy: _onQuickSetEnergy,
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
  const [isSundayModalOpen, setIsSundayModalOpen] = useState(false);
  const [view, setView] = useState<'today' | 'year'>('today');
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

  const todayStr = getManilaDateString();
  const manilaHour = getManilaHour();
  const greeting =
    manilaHour < 12 ? 'Good morning' : manilaHour < 18 ? 'Good afternoon' : 'Good evening';
  const dailyHabits = (habitsData?.habits ?? []).filter(
    (h) =>
      h.cadence === 'daily' &&
      !h.isArchived &&
      isHabitDueOn(h, habitsData?.todayStr ?? selectedDate)
  );
  const habitDone = (id: string) =>
    (habitsData?.logs ?? []).some(
      (l) => l.habitId === id && l.logDate === habitsData?.todayStr && l.completed
    );
  const habitsTile = habitsData
    ? {
        done: dailyHabits.filter((h) => habitDone(h.id)).length,
        total: dailyHabits.length,
        segments: dailyHabits.map((h) => ({
          key: h.id,
          label: h.title,
          progress: habitDone(h.id) ? 1 : 0,
          color: h.color,
        })),
      }
    : null;

  const handleToggleBlock = async (block: TimeBlock) => {
    try {
      await updateTimeBlock(block.id, { isCompleted: !block.isCompleted });
      await onRefreshAll();
    } catch {
      showToast?.('Could not update that block. Try again.');
    }
  };

  return (
    <div className="space-y-4 lg:space-y-5">
      {/* Her corkboard photo sits above everything (ADR-051) */}
      <VisionBoard year={Number(selectedDate.slice(0, 4))} showToast={showToast} />

      <header className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-bold text-[var(--c-primary-ink)]">
            {new Date(`${selectedDate}T00:00:00`).toLocaleDateString('en-US', {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}
            {isSunday ? ' · Reset day' : ''}
          </p>
          <h1 className="font-display mt-0.5 text-[26px] leading-tight sm:text-[36px] text-[var(--c-tertiary)]">
            {greeting}
            {userName ? `, ${userName.split(' ')[0]}` : ''}
          </h1>
        </div>
        <StitchButton
          id="sunday-reset-button"
          variant={isSunday && !plannerData?.sundayResetCompleted ? 'primary' : 'outlined'}
          size="sm"
          onClick={() => setIsSundayModalOpen(true)}
          className="shrink-0"
        >
          <CalendarCheck2 className="w-4 h-4" aria-hidden="true" />
          <span>{plannerData?.sundayResetCompleted ? 'Weekly reset' : 'Reset'}</span>
        </StitchButton>
      </header>

      {/* Today / year switch (ADR-054) */}
      <div
        role="tablist"
        aria-label="Overview view"
        className="sk-well inline-flex rounded-[16px] p-1.5"
      >
        {(
          [
            ['today', 'Today'],
            ['year', `${selectedDate.slice(0, 4)} in numbers`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`overview-tab-${id}`}
            aria-selected={view === id}
            aria-controls="overview-panel"
            onClick={() => setView(id)}
            className={cn(
              'relative rounded-[11px] px-4 py-2 text-[13px] font-extrabold cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
              view === id ? 'text-[var(--c-tertiary)]' : 'text-[var(--c-muted)]'
            )}
          >
            {view === id && (
              <motion.span
                layoutId="overview-view-pill"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                className="absolute inset-0 -z-10 rounded-[11px] border border-[var(--c-border)] bg-[var(--c-card-pure)] sk-elevated"
              />
            )}
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>

      {view === 'year' ? (
        <div id="overview-panel" role="tabpanel" aria-labelledby="overview-tab-year">
          <YearDashboard
            year={Number(selectedDate.slice(0, 4))}
            today={todayStr}
            tasks={plannerData?.tasks ?? []}
            savedCentavos={financialHealth.totalSavedCentavos}
            discreteMode={discreteMode}
            onOpenSpace={onOpenSpace}
          />
        </div>
      ) : (
        <div
          id="overview-panel"
          role="tabpanel"
          aria-labelledby="overview-tab-today"
          className="space-y-4 lg:space-y-5"
        >
          {/* New Year nudge: goals + letter to future me (ADR-032), Dec 26 – Jan 14 only */}
          <NewYearCard
            onOpenGoals={(year) => {
              onOpenGoalsForYear?.(year);
              onOpenSpace('planner', 'goals');
            }}
            showToast={showToast}
          />

          {isSunday && !plannerData?.sundayResetCompleted && (
            <section className="sk-card flex items-center gap-3 rounded-[24px] border bg-[var(--c-primary-soft)] p-4">
              <Icon3D name="bubbles" size={44} />
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-[19px] text-[var(--c-tertiary)]">
                  Sunday Reset
                </h2>
                <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                  Carry or let go of this week&rsquo;s open tasks.
                </p>
              </div>
              <StitchButton
                size="sm"
                onClick={() => setIsSundayModalOpen(true)}
                className="shrink-0"
              >
                Start
              </StitchButton>
            </section>
          )}

          {/* Daily check-in (morning + night) — Trackers & Wrapped (ADR-030). Sits above the day (Dec 22 redesign). */}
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
              habits={dailyHabits.map((h) => ({
                id: h.id,
                title: h.title,
                color: h.color,
                done: habitDone(h.id),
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

          {/* Week strip: raised day pills, dots for open tasks */}
          <nav
            aria-label="Pick a day this week"
            className="sk-card rounded-[24px] border bg-[var(--c-card)] p-2.5"
          >
            <ol className="grid grid-cols-7 gap-1">
              {weekDays.map((day) => {
                const isSelected = day.dateStr === selectedDate;
                const isToday = day.dateStr === todayStr;
                const open = (plannerData?.tasks ?? []).filter(
                  (t) => t.scheduledDate === day.dateStr && t.status !== 'done'
                ).length;
                return (
                  <li key={day.dateStr}>
                    <motion.button
                      type="button"
                      onClick={() => onSelectDate(day.dateStr)}
                      aria-pressed={isSelected}
                      aria-label={`${day.label} ${day.dayNum}${isToday ? ', today' : ''}${
                        day.isResetDay ? ', reset day' : ''
                      }${open ? `, ${open} open task${open === 1 ? '' : 's'}` : ''}`}
                      whileTap={{ scale: 0.94 }}
                      className={cn(
                        'relative flex w-full flex-col items-center rounded-[16px] py-2 cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
                        isSelected
                          ? 'bg-[var(--c-primary-btn)] text-white sk-btn'
                          : 'text-[var(--c-tertiary)] hover:bg-[var(--c-soft)]'
                      )}
                    >
                      <span
                        className={cn(
                          'text-[12px] font-bold',
                          isSelected ? 'text-white/85' : 'text-[var(--c-muted)]'
                        )}
                      >
                        {day.label.slice(0, 2)}
                      </span>
                      <span className="text-[17px] font-extrabold leading-tight tabular">
                        {day.dayNum}
                      </span>
                      <span className="mt-0.5 flex h-1.5 items-center gap-0.5" aria-hidden="true">
                        {Array.from({ length: Math.min(3, open) }, (_, k) => (
                          <span
                            key={k}
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              isSelected ? 'bg-white/80' : 'bg-[var(--c-primary)]'
                            )}
                          />
                        ))}
                        {open === 0 && day.isResetDay && (
                          <span
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              isSelected ? 'bg-white/80' : 'bg-[var(--c-secondary)]'
                            )}
                          />
                        )}
                      </span>
                      {isToday && !isSelected && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 rounded-[16px] ring-2 ring-[var(--c-primary)]/50"
                        />
                      )}
                    </motion.button>
                  </li>
                );
              })}
            </ol>
          </nav>

          {/* Phone: one column in this order. Laptop: day + check-in left, tiles + Chesty right. */}
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
            <div className="contents lg:block lg:col-span-7 lg:space-y-5">
              <div className="max-lg:order-1">
                <DayTimeline
                  selectedDate={selectedDate}
                  todayDate={todayStr}
                  blocks={plannerData ? plannerData.todayBlocks : null}
                  dayTasks={taskSplit.day}
                  overdueTasks={taskSplit.overdue}
                  onToggleTask={onToggleTaskDone}
                  onToggleBlock={handleToggleBlock}
                  onAddTask={onQuickAddTask}
                  onOpenPlanner={() => onOpenSpace('planner', 'today')}
                />
              </div>

              {/* Everything else for today, folded so the phone page stays short */}
              <details className="group max-lg:order-5 sk-card rounded-[24px] border bg-[var(--c-card)]">
                <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                  <Icon3D name="sparkles" size={30} />
                  <span className="flex-1 text-[15px] font-extrabold text-[var(--c-tertiary)]">
                    More for today
                  </span>
                  <ChevronDown
                    className="w-5 h-5 text-[var(--c-muted)] transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div className="space-y-4 px-4 pb-4">
                  <div className="rounded-[18px] sk-well p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon3D name="cherry-blossom" size={26} />
                        <div className="min-w-0">
                          <p className="text-[14px] font-extrabold text-[var(--c-tertiary)]">
                            Energy &amp; cycle
                          </p>
                          <p className="text-[12px] font-semibold text-[var(--c-muted)] truncate">
                            {cycleBadgeText}
                          </p>
                        </div>
                      </div>
                      <StitchButton
                        variant="outlined"
                        size="sm"
                        onClick={() => onOpenSpace('energy-cycle', 'dashboard')}
                      >
                        Open
                      </StitchButton>
                    </div>
                    <p className="mt-2 text-[12px] font-semibold text-[var(--c-muted)]">
                      Focus budget today:{' '}
                      <span className="font-extrabold text-[var(--c-secondary-ink)] tabular">
                        {formatSleepDuration(energyData?.recommendedCapacityMinutes ?? 180)}
                      </span>
                    </p>
                    {energyData?.fitness && (
                      <div className="mt-2">
                        <FitnessStreakChip
                          streak={energyData.fitness.streak}
                          onClick={() => onOpenSpace('energy-cycle', 'dashboard')}
                        />
                      </div>
                    )}
                  </div>

                  {discreteMode && (
                    <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--c-secondary-ink)]">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Discrete Mode is on: amounts and cycle labels stay hidden.</span>
                    </p>
                  )}
                </div>
              </details>
            </div>

            <div className="contents lg:block lg:col-span-5 lg:space-y-5">
              {/* Daily affirmation sits beside Your day (Dec 22); on phones it follows it. */}
              <div className="max-lg:order-1">
                <AffirmationStickyNote
                  selectedDate={selectedDate}
                  affirmation={plannerData?.dailyPlan?.affirmation ?? ''}
                  onSaved={onRefreshAll}
                  showToast={showToast}
                />
              </div>
              <div className="max-lg:order-2">
                <TodayTiles
                  financialHealth={financialHealth}
                  discreteMode={discreteMode}
                  habits={habitsTile}
                  water={
                    plannerData
                      ? {
                          cups: plannerData.dailyPlan.hydrationCups,
                          target: plannerData.dailyPlan.hydrationTarget,
                        }
                      : null
                  }
                  steps={
                    energyData
                      ? {
                          steps: energyData.dailyLog?.steps ?? null,
                          goal: energyData.fitness?.settings.dailyStepGoal ?? 8000,
                        }
                      : null
                  }
                  sleep={
                    energyData
                      ? {
                          minutes: energyData.dailyLog?.sleepMinutes ?? null,
                          quality: energyData.dailyLog?.sleepMinutes
                            ? energyData.sleepQuality.label || null
                            : null,
                          energy: activeEnergy,
                        }
                      : null
                  }
                  onOpenSpace={onOpenSpace}
                  onOpenQuickDeposit={onOpenQuickDeposit}
                />
              </div>

              {companionData && (
                <div className="max-lg:order-4">
                  <ChestyStrip
                    data={companionData}
                    checkingIn={checkingIn}
                    sayHiLabel={sayHiOpensNight ? 'Night check-in (+5 ★)' : 'Say hi (+5 ★)'}
                    onSayHi={() => void handleChestyCheckin()}
                    onOpenCloset={() => setIsClosetOpen(true)}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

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
