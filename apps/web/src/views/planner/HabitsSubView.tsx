import { CategoryPicker } from '../../components/CategoryPicker';
import { useActivityCategories } from '../../hooks/useActivityCategories';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Flame,
  Trophy,
  Archive,
  RotateCcw,
  Trash2,
  Check,
  Sparkles,
  BookOpen,
  Clock,
  Calendar,
  Award,
  Loader2,
  Pencil,
} from 'lucide-react';
import {
  AnimatedLineChart,
  ClayIcon,
  Icon3D,
  StitchButton,
  StitchCard,
  StitchDialog,
  StitchDialogContent,
  StitchDialogDescription,
  StitchDialogTitle,
  StitchProgressTrack,
} from '../../components/ui';
import { HabitTreeIllustration } from '../../components/HabitTreeIllustration';
import { HabitDayPicker } from '../../components/HabitDayPicker';
import {
  MONTH_LABELS_SHORT,
  type YearlyHabitDashboard,
  describeHabitDays,
  isHabitDueOn,
} from '@chestlist/domain/habits';
import { formatSleepDuration } from '@chestlist/domain/energy';
import { LIFE_AREA_META } from '@chestlist/domain/planner';
import {
  createHabit,
  deleteHabit,
  saveMonthlyNotes,
  tickHabit,
  updateHabit,
  type MonthlyHabitsPayload,
} from '../../services/habits';
import type { HabitCadence, HabitRecord, LifeArea, TreeIconPack } from '@chestlist/domain/types';
import { cn } from '../../lib/cn';
import { motion } from 'motion/react';
import { springSoft, stagger } from '../../lib/motion';
import { iconForActivity } from '../overview/DayTimeline';

interface HabitsSubViewProps {
  year: number;
  month: number;
  treeIconPack?: TreeIconPack;
  onChangeYearMonth: (year: number, month: number) => void;
  monthlyData: MonthlyHabitsPayload | null;
  yearlyData: YearlyHabitDashboard | null;
  loadingYearly: boolean;
  onLoadYearly: (year: number) => Promise<void>;
  onRefresh: () => Promise<void>;
  showToast?: (message: string) => void;
}

const WEEK_COLORS = ['#B85D43', '#2C5E5A', '#C26D1F', '#6D8C54', '#C45B76'];

const CADENCE_HINT: Record<Exclude<HabitCadence, 'daily'>, string> = {
  weekly: 'Ticks W1–W5 / month',
  monthly: '1 tick / month',
  yearly: 'Ticks Q1–Q4 / year',
};

const ProgressRing: React.FC<{
  percent: number;
  label: string;
  sublabel?: string;
  color?: string;
  size?: number;
}> = ({ percent, label, sublabel, color = 'var(--c-primary)', size = 76 }) => {
  const safe = Math.max(0, Math.min(100, Math.round(percent)));
  const stroke = 7;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (safe / 100) * c;

  return (
    <div className="flex flex-col items-center text-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--c-soft)"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className="transition-all duration-300"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-sm font-extrabold tabular-numbers text-[var(--c-tertiary)]">
          {safe}%
        </span>
      </div>
      <span className="text-[12px] font-extrabold text-[var(--c-tertiary)] mt-1.5">{label}</span>
      {sublabel && (
        <span className="text-[12px] font-semibold text-[var(--c-muted)]">{sublabel}</span>
      )}
    </div>
  );
};

export const HabitsSubView: React.FC<HabitsSubViewProps> = ({
  year,
  month,
  treeIconPack = 'botanical',
  onChangeYearMonth,
  monthlyData,
  yearlyData,
  loadingYearly,
  onLoadYearly,
  onRefresh,
  showToast,
}) => {
  const [innerView, setInnerView] = useState<'monthly' | 'cadences' | 'yearly' | 'archive'>(
    'monthly'
  );

  // Add Habit Form
  const [newTitle, setNewTitle] = useState('');
  const [newCadence, setNewCadence] = useState<HabitCadence>('daily');
  const [newWeeklyGoal, setNewWeeklyGoal] = useState(5);
  const [newDays, setNewDays] = useState<number[]>([]);
  const [newArea, setNewArea] = useState<LifeArea>('growth');
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState<string | null>(null);
  const { categories, reload: reloadCategories } = useActivityCategories();
  const [addingHabit, setAddingHabit] = useState(false);

  // Edit Habit Modal
  const [editingHabit, setEditingHabit] = useState<HabitRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCadence, setEditCadence] = useState<HabitCadence>('daily');
  const [editWeeklyGoal, setEditWeeklyGoal] = useState(5);
  const [editDays, setEditDays] = useState<number[]>([]);
  const [deletingHabit, setDeletingHabit] = useState<HabitRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [editArea, setEditArea] = useState<LifeArea>('growth');
  const [savingEdit, setSavingEdit] = useState(false);

  // Optional habit time tracking input (minutes for today)
  const [durationDraft, setDurationDraft] = useState<Record<string, string>>({});

  // Monthly Learning & Reflections (render-synced by year/month revision — React 19 clean)
  const learningSyncKey = monthlyData?.monthlyLearning
    ? `${monthlyData.year}:${monthlyData.month}:${monthlyData.monthlyLearning.updatedAt}`
    : '';
  const [lastLearningKey, setLastLearningKey] = useState('');
  const [learningsList, setLearningsList] = useState<string[]>([]);
  const [remindersList, setRemindersList] = useState<string[]>([]);
  const [habitReflection, setHabitReflection] = useState('');
  const [newLearningText, setNewLearningText] = useState('');
  const [newReminderText, setNewReminderText] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);

  if (monthlyData?.monthlyLearning && learningSyncKey !== lastLearningKey) {
    setLastLearningKey(learningSyncKey);
    setLearningsList(monthlyData.monthlyLearning.learnings);
    setRemindersList(monthlyData.monthlyLearning.reminders);
    setHabitReflection(monthlyData.monthlyLearning.habitReflection);
  }

  const ymPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const daysInMonth = monthlyData?.analytics.daysInMonth ?? 30;
  const todayStr = monthlyData?.todayStr ?? `${ymPrefix}-01`;

  // Lookup completed habit logs quickly
  const completedLogMap = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const log of monthlyData?.logs ?? []) {
      if (log.completed) {
        map.set(`${log.habitId}:${log.logDate}`, log.durationMinutes);
      }
    }
    return map;
  }, [monthlyData?.logs]);

  const activeDailyHabits = useMemo(
    () => (monthlyData?.habits ?? []).filter((h) => h.cadence === 'daily' && !h.isArchived),
    [monthlyData?.habits]
  );
  // One habits card with a Week / Month switch (Dec 22): Week is the quick tick list,
  // Month is the full grid. Other months always show the grid.
  const [habitView, setHabitView] = useState<'week' | 'month'>('week');
  const canShowWeek = ymPrefix === todayStr.slice(0, 7) && activeDailyHabits.length > 0;
  const showWeek = canShowWeek && habitView === 'week';

  const activeWeeklyHabits = useMemo(
    () => (monthlyData?.habits ?? []).filter((h) => h.cadence === 'weekly' && !h.isArchived),
    [monthlyData?.habits]
  );
  const activeMonthlyHabits = useMemo(
    () => (monthlyData?.habits ?? []).filter((h) => h.cadence === 'monthly' && !h.isArchived),
    [monthlyData?.habits]
  );
  const activeYearlyHabits = useMemo(
    () => (monthlyData?.habits ?? []).filter((h) => h.cadence === 'yearly' && !h.isArchived),
    [monthlyData?.habits]
  );
  const archivedHabits = useMemo(
    () => (monthlyData?.habits ?? []).filter((h) => h.isArchived),
    [monthlyData?.habits]
  );
  const nonDailyActiveCount =
    activeWeeklyHabits.length + activeMonthlyHabits.length + activeYearlyHabits.length;

  const statsByHabitId = useMemo(() => {
    const map = new Map<string, MonthlyHabitsPayload['analytics']['perHabit'][number]>();
    for (const row of monthlyData?.analytics.perHabit ?? []) {
      map.set(row.habitId, row);
    }
    return map;
  }, [monthlyData?.analytics.perHabit]);

  const activeMonthBtnRef = useRef<HTMLButtonElement | null>(null);
  const nonDailySectionRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    activeMonthBtnRef.current?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [month, innerView]);

  const handleSwitchInnerView = (next: typeof innerView) => {
    setInnerView(next);
    if (next === 'yearly' && (!yearlyData || yearlyData.year !== year)) {
      void onLoadYearly(year);
    }
  };

  const openEditHabit = (habit: HabitRecord) => {
    setEditingHabit(habit);
    setEditTitle(habit.title);
    setEditCadence(habit.cadence);
    setEditWeeklyGoal(habit.weeklyGoalCount || 5);
    setEditDays(habit.daysOfWeek ?? []);
    setEditArea(habit.lifeArea);
    setEditCategory(habit.category ?? null);
  };

  const handleSaveEditHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingHabit || savingEdit) return;
    const trimmed = editTitle.trim();
    if (!trimmed) return;
    setSavingEdit(true);
    try {
      await updateHabit(editingHabit.id, {
        title: trimmed,
        cadence: editCadence,
        weeklyGoalCount:
          editCadence !== 'daily' ? 1 : editDays.length > 0 ? editDays.length : editWeeklyGoal,
        daysOfWeek: editCadence === 'daily' && editDays.length > 0 ? editDays : null,
        lifeArea: editArea,
        category: editCategory,
        color: LIFE_AREA_META[editArea].color,
      });
      setEditingHabit(null);
      await onRefresh();
      showToast?.('Habit updated!');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not update habit.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingHabit || deletingBusy) return;
    setDeletingBusy(true);
    try {
      await deleteHabit(deletingHabit.id);
      setDeletingHabit(null);
      await onRefresh();
      showToast?.('Habit deleted.');
      window.setTimeout(() => document.getElementById('daily-habit-grid-title')?.focus(), 0);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not delete habit.');
    } finally {
      setDeletingBusy(false);
    }
  };

  const renderHabitActions = (habit: HabitRecord) => (
    <div className="flex items-center justify-end shrink-0">
      <button
        type="button"
        title="Edit habit"
        aria-label={`Edit ${habit.title}`}
        onClick={() => openEditHabit(habit)}
        className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
      >
        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        title="Archive habit"
        aria-label={`Archive ${habit.title}`}
        onClick={() => void handleArchiveHabit(habit.id)}
        className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
      >
        <Archive className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        title="Delete habit"
        aria-label={`Delete ${habit.title}`}
        onClick={() => setDeletingHabit(habit)}
        className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] cursor-pointer"
      >
        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );

  const handleArchiveHabit = async (habitId: string) => {
    try {
      await updateHabit(habitId, { isArchived: true });
      await onRefresh();
      showToast?.('Habit moved to Archive.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not archive habit.');
    }
  };

  const handleAddHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed || addingHabit) return;
    const chosenCadence = newCadence;
    setAddingHabit(true);
    try {
      await createHabit({
        title: trimmed,
        cadence: chosenCadence,
        weeklyGoalCount:
          chosenCadence !== 'daily' ? 1 : newDays.length > 0 ? newDays.length : newWeeklyGoal,
        daysOfWeek: chosenCadence === 'daily' && newDays.length > 0 ? newDays : null,
        lifeArea: newArea,
        category: newCategory,
        color: LIFE_AREA_META[newArea].color,
      });
      setNewTitle('');
      setNewDays([]);
      await onRefresh();
      if (chosenCadence === 'weekly') {
        showToast?.('Weekly habit added! Tick W1–W5 below.');
        if (innerView === 'monthly') {
          window.setTimeout(() => {
            nonDailySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }, 80);
        }
      } else if (chosenCadence === 'monthly') {
        showToast?.('Monthly habit added! Check it off below.');
        if (innerView === 'monthly') {
          window.setTimeout(() => {
            nonDailySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }, 80);
        }
      } else if (chosenCadence === 'yearly') {
        showToast?.('Yearly habit added! Track Q1–Q4 below.');
        if (innerView === 'monthly') {
          window.setTimeout(() => {
            nonDailySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }, 80);
        }
      } else {
        showToast?.('Daily habit planted in your grid!');
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not create habit.');
    } finally {
      setAddingHabit(false);
    }
  };

  const handleToggleTick = async (habitId: string, logDate: string) => {
    const key = `${habitId}:${logDate}`;
    const currentlyDone = completedLogMap.has(key);
    const parsedDur = durationDraft[habitId] ? Number(durationDraft[habitId]) : null;
    try {
      const res = await tickHabit(habitId, {
        logDate,
        completed: !currentlyDone,
        durationMinutes:
          !currentlyDone && parsedDur && parsedDur > 0
            ? Math.min(1440, Math.round(parsedDur))
            : undefined,
      });
      await onRefresh();
      if (!currentlyDone && logDate === todayStr && res.dayTree.stage === 5) {
        showToast?.('100% Full Bloom! Your habit tree blossomed today!');
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not update habit tick.');
    }
  };

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    try {
      await saveMonthlyNotes(year, month, {
        learnings: learningsList,
        reminders: remindersList,
        habitReflection: habitReflection.trim(),
      });
      await onRefresh();
      showToast?.('Monthly learnings & reflection saved.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save notes.');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleAddLearning = () => {
    const t = newLearningText.trim();
    if (!t) return;
    setLearningsList((prev) => [...prev, t]);
    setNewLearningText('');
  };

  const handleAddReminder = () => {
    const t = newReminderText.trim();
    if (!t) return;
    setRemindersList((prev) => [...prev, t]);
    setNewReminderText('');
  };

  // Weekly habits ring calculation (5 weeks of selected month)
  const weeklyDates = useMemo(
    () =>
      [1, 8, 15, 22, 29]
        .filter((d) => d <= daysInMonth)
        .map((d) => `${ymPrefix}-${String(d).padStart(2, '0')}`),
    [daysInMonth, ymPrefix]
  );
  const weeklyDoneCount = activeWeeklyHabits.reduce(
    (sum, h) => sum + weeklyDates.filter((wd) => completedLogMap.has(`${h.id}:${wd}`)).length,
    0
  );
  const weeklyTotalPossible = activeWeeklyHabits.length * weeklyDates.length;
  const weeklyRingPct =
    weeklyTotalPossible === 0 ? 0 : Math.round((weeklyDoneCount / weeklyTotalPossible) * 100);

  // Monthly habits ring calculation
  const monthAnchor = `${ymPrefix}-01`;
  const monthlyDoneCount = activeMonthlyHabits.filter((h) =>
    completedLogMap.has(`${h.id}:${monthAnchor}`)
  ).length;
  const monthlyRingPct =
    activeMonthlyHabits.length === 0
      ? 0
      : Math.round((monthlyDoneCount / activeMonthlyHabits.length) * 100);

  const analytics = monthlyData?.analytics;
  const addInputRef = useRef<HTMLInputElement | null>(null);

  const focusAddWithCadence = (cadence: HabitCadence) => {
    setNewCadence(cadence);
    addInputRef.current?.focus();
    addInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const renderAddHabitBar = () => (
    <StitchCard className="p-4">
      <form
        onSubmit={handleAddHabit}
        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
      >
        <input
          ref={addInputRef}
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Plant a new habit (e.g., 20m walk, Study flashcards, Hydrate)"
          aria-label="New habit title"
          className="sm:col-span-5 chest-input px-3.5 py-2 text-xs"
        />
        <select
          value={newCadence}
          onChange={(e) => setNewCadence(e.target.value as HabitCadence)}
          aria-label="Habit cadence"
          className="sm:col-span-2 chest-input px-2.5 py-2 text-xs"
        >
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
          <option value="yearly">Yearly</option>
        </select>
        {newCadence === 'daily' && newDays.length > 0 ? (
          <div className="hidden sm:block sm:col-span-2 text-[12px] font-bold text-[var(--c-muted)] px-2">
            Only on picked days
          </div>
        ) : newCadence === 'daily' ? (
          <select
            value={newWeeklyGoal}
            onChange={(e) => setNewWeeklyGoal(Number(e.target.value))}
            aria-label="Weekly goal days"
            className="sm:col-span-2 chest-input px-2.5 py-2 text-xs"
          >
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                Goal: {n}d / week
              </option>
            ))}
          </select>
        ) : (
          <div className="sm:col-span-2 text-[12px] font-bold text-[var(--c-muted)] px-2">
            {CADENCE_HINT[newCadence]}
          </div>
        )}
        {newCadence === 'daily' && (
          <div className="sm:col-span-12 sm:max-w-sm sm:order-last">
            <HabitDayPicker
              value={newDays}
              onChange={setNewDays}
              label="Only on these days (optional)"
              compact
            />
          </div>
        )}
        <CategoryPicker
          label="Habit category"
          value={newCategory}
          onChange={(v) => {
            setNewCategory(v);
            const area = categories.find((c) => c.name === v)?.lifeArea;
            if (area) setNewArea(area);
          }}
          categories={categories}
          onCreated={reloadCategories}
          allowNone
          className="sm:col-span-2 chest-input px-2.5 py-2 text-xs"
        />
        <select
          value={newArea}
          onChange={(e) => setNewArea(e.target.value as LifeArea)}
          aria-label="Life area"
          className="sm:col-span-2 chest-input px-2.5 py-2 text-xs"
        >
          {Object.entries(LIFE_AREA_META).map(([k, m]) => (
            <option key={k} value={k}>
              {m.label}
            </option>
          ))}
        </select>
        <StitchButton
          type="submit"
          size="sm"
          disabled={addingHabit || !newTitle.trim()}
          aria-label="Add habit"
          className="sm:col-span-1 px-2"
        >
          <Plus className="w-4 h-4" />
        </StitchButton>
      </form>
    </StitchCard>
  );

  const renderWeeklyHabitsCard = () => (
    <StitchCard className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
            Weekly Habits ({activeWeeklyHabits.length})
          </h3>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            Weeks 1–5 of {MONTH_LABELS_SHORT[month - 1]}
          </p>
        </div>
        <ProgressRing percent={weeklyRingPct} label="Weeks" size={62} />
      </div>

      {activeWeeklyHabits.length === 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--c-muted)]">
            No weekly habits yet. Add one above using the Weekly cadence.
          </p>
          <StitchButton size="sm" variant="outlined" onClick={() => focusAddWithCadence('weekly')}>
            <Plus className="w-3.5 h-3.5" />
            <span>Add Weekly Habit</span>
          </StitchButton>
        </div>
      ) : (
        <div className="space-y-3">
          {activeWeeklyHabits.map((h) => (
            <div
              key={h.id}
              className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: h.color }}
                  />
                  <p className="text-xs font-extrabold text-[var(--c-tertiary)] truncate">
                    {h.title}
                  </p>
                </div>
                {renderHabitActions(h)}
              </div>
              <div className="flex items-center gap-1.5">
                {weeklyDates.map((wd, idx) => {
                  const done = completedLogMap.has(`${h.id}:${wd}`);
                  return (
                    <button
                      key={wd}
                      type="button"
                      onClick={() => void handleToggleTick(h.id, wd)}
                      aria-label={`W${idx + 1}: ${h.title}, week ${idx + 1}`}
                      aria-pressed={done}
                      className={cn(
                        'flex-1 py-1.5 rounded-[9px] text-[12px] font-extrabold border transition-colors cursor-pointer',
                        done
                          ? 'bg-[var(--c-secondary)] text-[var(--c-on-secondary)] border-transparent'
                          : 'bg-[var(--c-card)] text-[var(--c-muted)] border-[var(--c-border)] hover:border-[var(--c-border-strong)] hover:text-[var(--c-tertiary)]'
                      )}
                    >
                      W{idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </StitchCard>
  );

  const renderMonthlyHabitsCard = () => (
    <StitchCard className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
            Monthly Habits ({activeMonthlyHabits.length}/16)
          </h3>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            Once-a-month anchors for {MONTH_LABELS_SHORT[month - 1]}
          </p>
        </div>
        <ProgressRing
          percent={monthlyRingPct}
          label="Monthly"
          color="var(--c-secondary)"
          size={62}
        />
      </div>

      {activeMonthlyHabits.length === 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--c-muted)]">
            No monthly habits yet (up to 16). Add one above using the Monthly cadence.
          </p>
          <StitchButton size="sm" variant="outlined" onClick={() => focusAddWithCadence('monthly')}>
            <Plus className="w-3.5 h-3.5" />
            <span>Add Monthly Habit</span>
          </StitchButton>
        </div>
      ) : (
        <ul className="space-y-2">
          {activeMonthlyHabits.map((h) => {
            const done = completedLogMap.has(`${h.id}:${monthAnchor}`);
            return (
              <li
                key={h.id}
                className="rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3 py-2.5 flex items-center justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => void handleToggleTick(h.id, monthAnchor)}
                  aria-pressed={done}
                  className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                >
                  <span
                    className={cn(
                      'w-5 h-5 rounded-[7px] border flex items-center justify-center shrink-0',
                      done
                        ? 'bg-[var(--c-primary-btn)] text-white border-transparent'
                        : 'border-[var(--c-border-strong)] bg-[var(--c-card)]'
                    )}
                  >
                    {done && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                  </span>
                  <span
                    className={cn(
                      'text-xs font-extrabold truncate',
                      done ? 'line-through text-[var(--c-muted)]' : 'text-[var(--c-tertiary)]'
                    )}
                  >
                    {h.title}
                  </span>
                </button>
                {renderHabitActions(h)}
              </li>
            );
          })}
        </ul>
      )}
    </StitchCard>
  );

  const renderYearlyHabitsCard = () => (
    <StitchCard className="space-y-4">
      <div>
        <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
          Yearly Habits ({activeYearlyHabits.length}/15)
        </h3>
        <p className="text-[12px] font-semibold text-[var(--c-muted)]">
          Big-picture rhythms tracked across {year} quarters
        </p>
      </div>

      {activeYearlyHabits.length === 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--c-muted)]">
            No yearly habits yet (up to 15). Add one above using the Yearly cadence.
          </p>
          <StitchButton size="sm" variant="outlined" onClick={() => focusAddWithCadence('yearly')}>
            <Plus className="w-3.5 h-3.5" />
            <span>Add Yearly Habit</span>
          </StitchButton>
        </div>
      ) : (
        <div className="space-y-3">
          {activeYearlyHabits.map((h) => {
            const quarterDates = [
              `${year}-01-01`,
              `${year}-04-01`,
              `${year}-07-01`,
              `${year}-10-01`,
            ];
            const qDone = quarterDates.filter((qd) => completedLogMap.has(`${h.id}:${qd}`)).length;
            const pct = Math.round((qDone / 4) * 100);
            return (
              <div
                key={h.id}
                className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: h.color }}
                    />
                    <span className="text-[var(--c-tertiary)] truncate">{h.title}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="tabular-numbers text-[var(--c-primary-ink)] mr-1">{pct}%</span>
                    <button
                      type="button"
                      title="Edit habit"
                      aria-label={`Edit ${h.title}`}
                      onClick={() => openEditHabit(h)}
                      className="p-1 rounded-[7px] text-[var(--c-muted)] hover:text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Archive habit"
                      aria-label={`Archive ${h.title}`}
                      onClick={() => void handleArchiveHabit(h.id)}
                      className="p-1 rounded-[7px] text-[var(--c-muted)] hover:text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <StitchProgressTrack
                  value={pct}
                  tone="primary"
                  label={`${h.title} yearly progress`}
                />
                <div className="grid grid-cols-4 gap-1.5">
                  {quarterDates.map((qd, idx) => {
                    const done = completedLogMap.has(`${h.id}:${qd}`);
                    return (
                      <button
                        key={qd}
                        type="button"
                        onClick={() => void handleToggleTick(h.id, qd)}
                        aria-label={`Q${idx + 1}: ${h.title}, quarter ${idx + 1}`}
                        aria-pressed={done}
                        className={cn(
                          'py-1 rounded-[8px] text-[12px] font-extrabold border transition-colors cursor-pointer',
                          done
                            ? 'bg-[var(--c-primary-btn)] text-white border-transparent'
                            : 'bg-[var(--c-card)] text-[var(--c-muted)] border-[var(--c-border)] hover:border-[var(--c-border-strong)] hover:text-[var(--c-tertiary)]'
                        )}
                      >
                        Q{idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </StitchCard>
  );

  return (
    <div className="space-y-6">
      {/* Top Bar: Inner View Tabs + Year Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-[13px] bg-[var(--c-card)] border border-[var(--c-border)] p-1">
          {(
            [
              ['monthly', 'Monthly Grid'],
              [
                'cadences',
                nonDailyActiveCount > 0
                  ? `Weekly · Monthly · Yearly (${nonDailyActiveCount})`
                  : 'Weekly · Monthly · Yearly',
              ],
              ['yearly', 'Yearly Overview'],
              ['archive', `Archive (${archivedHabits.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => handleSwitchInnerView(id)}
              className={cn(
                'px-3 py-1.5 rounded-[9px] text-xs font-extrabold cursor-pointer transition-colors',
                innerView === id
                  ? 'bg-[var(--c-primary-btn)] text-white'
                  : 'text-[var(--c-muted)] hover:text-[var(--c-tertiary)]'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onChangeYearMonth(year - 1, month);
              if (innerView === 'yearly') void onLoadYearly(year - 1);
            }}
            aria-label={`Previous year, ${year - 1}`}
            className="px-2.5 py-1.5 rounded-[10px] bg-[var(--c-card)] border border-[var(--c-border)] text-xs font-extrabold cursor-pointer hover:bg-[var(--c-soft)]"
          >
            ←
          </button>
          <span className="text-sm font-extrabold tabular-numbers text-[var(--c-tertiary)] px-1">
            {year}
          </span>
          <button
            type="button"
            onClick={() => {
              onChangeYearMonth(year + 1, month);
              if (innerView === 'yearly') void onLoadYearly(year + 1);
            }}
            aria-label={`Next year, ${year + 1}`}
            className="px-2.5 py-1.5 rounded-[10px] bg-[var(--c-card)] border border-[var(--c-border)] text-xs font-extrabold cursor-pointer hover:bg-[var(--c-soft)]"
          >
            →
          </button>
        </div>
      </div>

      {/* 12-Month Tabs Ribbon (for Monthly Grid & W/M/Y) */}
      {(innerView === 'monthly' || innerView === 'cadences') && (
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {MONTH_LABELS_SHORT.map((mLabel, idx) => {
            const mNum = idx + 1;
            const active = mNum === month;
            return (
              <button
                key={mLabel}
                ref={active ? activeMonthBtnRef : undefined}
                type="button"
                onClick={() => onChangeYearMonth(year, mNum)}
                className={cn(
                  'px-3 py-1.5 rounded-full text-xs font-extrabold shrink-0 border transition-colors cursor-pointer',
                  active
                    ? 'bg-[var(--c-secondary)] text-[var(--c-on-secondary)] border-transparent'
                    : 'bg-[var(--c-card)] text-[var(--c-muted)] border-[var(--c-border)] hover:text-[var(--c-tertiary)]'
                )}
              >
                {mLabel}
              </button>
            );
          })}
        </div>
      )}

      {/* VIEW 1: MONTHLY GRID + GROWING HABIT TREE + DAILY FOREST */}
      {innerView === 'monthly' && (
        <div className="space-y-6">
          {/* Hero Row: Today's Growing Habit Tree + 4 Momentum Rings */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <StitchCard tone="secondarySoft" className="lg:col-span-5 flex items-center gap-4 p-5">
              <HabitTreeIllustration
                stage={analytics?.todayTree.stage ?? 1}
                size="lg"
                pack={treeIconPack}
              />
              <div className="min-w-0 space-y-1">
                <span className="inline-block whitespace-nowrap text-[12px] font-extrabold px-2.5 py-0.5 rounded-full bg-[var(--c-card-pure)] text-[var(--c-secondary-ink)]">
                  Today’s Bloom · Stage {analytics?.todayTree.stage ?? 1}/5
                </span>
                <h2 className="font-display text-[23px] text-[var(--c-tertiary)]">
                  {analytics?.todayTree.name ?? 'Seed'} ({analytics?.momentumRings.todayPct ?? 0}%)
                </h2>
                <p className="text-xs font-semibold text-[var(--c-muted)] leading-relaxed">
                  {analytics?.todayTree.caption ?? 'Tick one habit to sprout your tree today.'}
                </p>
              </div>
            </StitchCard>

            <StitchCard className="lg:col-span-7 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-[var(--c-tertiary)]">
                  Habit Momentum &amp; Progress Rings ({MONTH_LABELS_SHORT[month - 1]} {year})
                </h3>
                <span className="text-xs font-extrabold tabular-numbers text-[var(--c-muted)]">
                  {analytics?.momentumRings.totalDone ?? 0} done ·{' '}
                  {analytics?.momentumRings.totalRemaining ?? 0} left
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <ProgressRing
                  percent={analytics?.momentumRings.momentumPct ?? 0}
                  label="Momentum"
                  color="var(--c-primary)"
                />
                <ProgressRing
                  percent={analytics?.momentumRings.todayPct ?? 0}
                  label="Today"
                  color="var(--c-secondary)"
                />
                <ProgressRing
                  percent={analytics?.momentumRings.last7DaysPct ?? 0}
                  label="Last 7 Days"
                  color="#6D8C54"
                />
                <ProgressRing
                  percent={analytics?.momentumRings.monthPct ?? 0}
                  label={MONTH_LABELS_SHORT[month - 1]}
                  color="#C26D1F"
                />
              </div>
            </StitchCard>
          </div>

          {/* Add New Habit Bar */}
          {renderAddHabitBar()}

          {canShowWeek && (
            <div
              role="group"
              aria-label="Habits view"
              className="inline-flex rounded-full bg-[var(--c-soft)] p-1"
            >
              {(
                [
                  ['week', 'This week'],
                  ['month', 'Whole month'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={habitView === v}
                  onClick={() => setHabitView(v)}
                  className={cn(
                    'min-h-9 rounded-full px-4 text-[13px] font-extrabold cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
                    habitView === v
                      ? 'bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)]'
                      : 'text-[var(--c-tertiary)]'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {/* Habit rows with streaks and the last 5 days (ADR-055) */}
          {showWeek && (
            <StitchCard className="space-y-1">
              {(() => {
                const dayN = Number(todayStr.slice(8, 10));
                const recent = Array.from({ length: Math.min(5, dayN) }, (_, k) => {
                  const d = dayN - (Math.min(5, dayN) - 1) + k;
                  return `${ymPrefix}-${String(d).padStart(2, '0')}`;
                });
                const short = (d: string) =>
                  new Date(`${d}T00:00:00`)
                    .toLocaleDateString('en-US', { weekday: 'short' })
                    .slice(0, 2);
                return (
                  <>
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
                        Your habits
                      </h3>
                      <div className="flex gap-1.5 pr-1" aria-hidden="true">
                        {recent.map((d) => (
                          <span
                            key={d}
                            className={cn(
                              'w-7 text-center text-[12px] font-bold',
                              d === todayStr
                                ? 'rounded-[8px] bg-[var(--c-soft)] text-[var(--c-tertiary)]'
                                : 'text-[var(--c-muted)]'
                            )}
                          >
                            {short(d)}
                          </span>
                        ))}
                      </div>
                    </div>
                    <ul className="divide-y divide-[var(--c-border)]">
                      {activeDailyHabits.map((habit, i) => {
                        const streak = statsByHabitId.get(habit.id)?.currentStreak ?? 0;
                        return (
                          <motion.li
                            key={habit.id}
                            initial={{ opacity: 0, x: -8 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ ...springSoft, delay: stagger(i, 0.05) }}
                            className="flex items-center gap-3 py-2.5"
                          >
                            <span
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                              style={{
                                backgroundColor: `color-mix(in srgb, ${habit.color} 22%, var(--c-card-pure))`,
                              }}
                              aria-hidden="true"
                            >
                              <ClayIcon name={iconForActivity(habit.title)} size={26} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[15px] font-bold text-[var(--c-tertiary)]">
                                {habit.title}
                              </p>
                              {streak > 0 ? (
                                <p className="flex items-center gap-1 text-[13px] font-bold text-[var(--c-sticky-muted)]">
                                  <Icon3D name="fire" size={15} />
                                  {streak} {streak === 1 ? 'day' : 'days'}
                                </p>
                              ) : (
                                <p className="text-[13px] font-semibold text-[var(--c-muted)]">
                                  {habit.daysOfWeek?.length
                                    ? describeHabitDays(habit.daysOfWeek)
                                    : 'Every day'}
                                </p>
                              )}
                            </div>
                            <div className="flex gap-1.5">
                              {recent.map((d) => {
                                const done = completedLogMap.has(`${habit.id}:${d}`);
                                const due = isHabitDueOn(habit, d);
                                return (
                                  <button
                                    key={d}
                                    type="button"
                                    disabled={!due && !done}
                                    onClick={() => void handleToggleTick(habit.id, d)}
                                    aria-pressed={done}
                                    aria-label={`${habit.title} on ${d}: ${done ? 'done' : due ? 'not done' : 'not due'}`}
                                    className="flex h-7 w-7 items-center justify-center rounded-[8px] cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)] disabled:cursor-default"
                                  >
                                    <motion.span
                                      initial={false}
                                      animate={
                                        done
                                          ? { width: 22, height: 22, borderRadius: 7 }
                                          : { width: 8, height: 8, borderRadius: 8 }
                                      }
                                      transition={{ type: 'spring', stiffness: 500, damping: 24 }}
                                      className="block"
                                      style={{
                                        backgroundColor: done
                                          ? habit.color
                                          : due
                                            ? `color-mix(in srgb, ${habit.color} 35%, var(--c-card-pure))`
                                            : 'transparent',
                                        boxShadow: done
                                          ? 'inset 0 1px 0 var(--sk-highlight)'
                                          : undefined,
                                      }}
                                    />
                                  </button>
                                );
                              })}
                            </div>
                          </motion.li>
                        );
                      })}
                    </ul>
                  </>
                );
              })()}
            </StitchCard>
          )}

          {/* 1-Click Monthly Daily Habit Grid */}
          <StitchCard className={cn('space-y-3 overflow-hidden', showWeek && 'hidden')}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3
                  id="daily-habit-grid-title"
                  tabIndex={-1}
                  className="text-base font-extrabold text-[var(--c-tertiary)] outline-none"
                >
                  {MONTH_LABELS_SHORT[month - 1]} {year} Daily Habit Grid (
                  {activeDailyHabits.length}/15)
                </h3>
                <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                  Tick any box once — streaks, rings, bars, and your Habit Tree update immediately.
                </p>
              </div>
            </div>

            {activeDailyHabits.length === 0 ? (
              <p className="text-xs font-bold text-[var(--c-muted)] py-6 text-center">
                No daily habits yet — plant your first habit above!
              </p>
            ) : (
              <div className="overflow-x-auto pb-2">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--c-border-strong)] text-[12px] font-extrabold text-[var(--c-muted)]">
                      <th className="sticky left-0 z-10 bg-[var(--c-card)] text-left py-2 pr-3 min-w-[200px]">
                        Habit
                      </th>
                      <th className="px-2 py-2 text-center min-w-[68px]">Progress</th>
                      <th className="px-1.5 py-2 text-center min-w-[44px]" title="Current streak">
                        <Flame className="w-3.5 h-3.5 inline text-[var(--c-primary-ink)]" />
                      </th>
                      <th
                        className="px-1.5 py-2 text-center min-w-[54px]"
                        title="Optional minutes today"
                      >
                        <Clock className="w-3.5 h-3.5 inline text-[var(--c-secondary-ink)]" />
                      </th>
                      {Array.from({ length: daysInMonth }, (_, i) => {
                        const d = i + 1;
                        const dStr = `${ymPrefix}-${String(d).padStart(2, '0')}`;
                        const isToday = dStr === todayStr;
                        return (
                          <th
                            key={d}
                            className={cn(
                              'px-0.5 py-2 text-center tabular-numbers min-w-[26px]',
                              isToday ? 'text-[var(--c-primary-ink)] font-extrabold' : ''
                            )}
                          >
                            {d}
                          </th>
                        );
                      })}
                      <th className="sticky right-0 z-10 bg-[var(--c-card)] px-2 py-2 text-right shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.12)]">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeDailyHabits.map((habit) => {
                      const rowStats = statsByHabitId.get(habit.id);
                      return (
                        <tr
                          key={habit.id}
                          className="border-b border-[var(--c-border)] hover:bg-[var(--c-soft)]/35 transition-colors"
                        >
                          <td className="sticky left-0 z-10 bg-[var(--c-card)] py-2.5 pr-3">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: habit.color }}
                              />
                              <div className="min-w-0">
                                <p className="font-extrabold text-[var(--c-tertiary)] truncate max-w-[150px] sm:max-w-[175px]">
                                  {habit.title}
                                </p>
                                <p className="text-[12px] font-semibold text-[var(--c-muted)] tabular-numbers">
                                  {habit.daysOfWeek?.length
                                    ? describeHabitDays(habit.daysOfWeek)
                                    : `Goal ${habit.weeklyGoalCount}d/wk`}{' '}
                                  · {rowStats?.doneDays ?? 0}/{rowStats?.goalDays ?? daysInMonth}
                                  {rowStats && rowStats.totalMinutes > 0
                                    ? ` · ${rowStats.totalMinutes}m`
                                    : ''}
                                </p>
                              </div>
                            </div>
                          </td>

                          <td className="px-2 py-2">
                            <div className="flex flex-col items-center gap-1">
                              <span className="text-[12px] font-extrabold tabular-numbers text-[var(--c-tertiary)]">
                                {rowStats?.percentage ?? 0}%
                              </span>
                              <div className="w-12 h-1.5 rounded-full bg-[var(--c-soft)] overflow-hidden">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${rowStats?.percentage ?? 0}%`,
                                    backgroundColor: habit.color,
                                  }}
                                />
                              </div>
                            </div>
                          </td>

                          <td className="px-1.5 py-2 text-center tabular-numbers font-extrabold text-[var(--c-primary-ink)]">
                            {rowStats?.currentStreak ?? 0}d
                          </td>

                          <td className="px-1.5 py-2 text-center">
                            <input
                              type="number"
                              min={0}
                              max={360}
                              placeholder="m"
                              aria-label={`Minutes spent on ${habit.title} today`}
                              value={durationDraft[habit.id] ?? ''}
                              onChange={(e) =>
                                setDurationDraft((prev) => ({
                                  ...prev,
                                  [habit.id]: e.target.value,
                                }))
                              }
                              className="w-11 chest-input px-1.5 py-1 text-[12px] text-center tabular-numbers"
                            />
                          </td>

                          {Array.from({ length: daysInMonth }, (_, i) => {
                            const d = i + 1;
                            const dStr = `${ymPrefix}-${String(d).padStart(2, '0')}`;
                            const checked = completedLogMap.has(`${habit.id}:${dStr}`);
                            const isToday = dStr === todayStr;
                            if (!checked && !isHabitDueOn(habit, dStr)) {
                              return (
                                <td key={d} className="px-0.5 py-1.5 text-center">
                                  <span
                                    role="img"
                                    aria-label={`${habit.title} is not due on ${dStr}`}
                                    title="Not due this day"
                                    className="inline-block w-1.5 h-1.5 rounded-full bg-[var(--c-border)]"
                                  />
                                </td>
                              );
                            }
                            return (
                              <td key={d} className="px-0.5 py-1.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => void handleToggleTick(habit.id, dStr)}
                                  aria-label={`${habit.title} on ${dStr}: ${checked ? 'done' : 'not done'}`}
                                  aria-pressed={checked}
                                  className={cn(
                                    'w-6 h-6 rounded-[7px] border inline-flex items-center justify-center transition-all cursor-pointer',
                                    checked
                                      ? 'text-white border-transparent scale-105'
                                      : isToday
                                        ? 'bg-[var(--c-primary-soft)]/70 border-[var(--c-primary-btn)] hover:bg-[var(--c-primary-soft)]'
                                        : 'bg-[var(--c-card-pure)] border-[var(--c-border)] hover:border-[var(--c-border-strong)]'
                                  )}
                                  style={checked ? { backgroundColor: habit.color } : undefined}
                                >
                                  {checked && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                                </button>
                              </td>
                            );
                          })}

                          <td className="sticky right-0 z-10 bg-[var(--c-card)] px-1 py-2 text-right shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.12)]">
                            {renderHabitActions(habit)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </StitchCard>

          {/* Immediate Weekly · Monthly · Yearly Habits (visible right away without switching tabs) */}
          {nonDailyActiveCount > 0 && (
            <div ref={nonDailySectionRef} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <div>
                  <h3 className="text-sm font-extrabold text-[var(--c-tertiary)]">
                    Weekly · Monthly · Yearly Habits
                  </h3>
                  <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                    Habits you planted with a weekly, monthly, or yearly rhythm appear right here
                    too.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleSwitchInnerView('cadences')}
                  className="text-xs font-extrabold text-[var(--c-primary-ink)] hover:underline cursor-pointer"
                >
                  Open full view →
                </button>
              </div>
              <div
                className={cn(
                  'grid grid-cols-1 gap-5',
                  [
                    activeWeeklyHabits.length > 0,
                    activeMonthlyHabits.length > 0,
                    activeYearlyHabits.length > 0,
                  ].filter(Boolean).length === 2
                    ? 'lg:grid-cols-2'
                    : [
                          activeWeeklyHabits.length > 0,
                          activeMonthlyHabits.length > 0,
                          activeYearlyHabits.length > 0,
                        ].filter(Boolean).length >= 3
                      ? 'lg:grid-cols-3'
                      : ''
                )}
              >
                {activeWeeklyHabits.length > 0 && renderWeeklyHabitsCard()}
                {activeMonthlyHabits.length > 0 && renderMonthlyHabitsCard()}
                {activeYearlyHabits.length > 0 && renderYearlyHabitsCard()}
              </div>
            </div>
          )}

          {/* Daily Progress Chart + Daily Forest */}
          <StitchCard className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
                  Daily Progress Chart &amp; Daily Forest
                </h3>
                <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                  Each week has its own warm color, and a mini tree grows beneath every day.
                </p>
              </div>
              <span className="text-xs font-extrabold text-[var(--c-secondary-ink)] tabular-numbers">
                {analytics?.summary.daysTracked ?? 0} days tracked ·{' '}
                {analytics?.summary.consistencyPct ?? 0}% consistency
              </span>
            </div>

            <div
              role="region"
              aria-label="Daily progress by day"
              tabIndex={0}
              className="overflow-x-auto rounded-[8px] pb-2 outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
            >
              <div className="flex items-end gap-1.5 min-w-[660px] pt-2">
                {(analytics?.dailyForest ?? []).map((pt) => {
                  const barColor = WEEK_COLORS[(pt.weekIndex - 1) % WEEK_COLORS.length];
                  return (
                    <div
                      key={pt.date}
                      title={`${pt.date}: ${pt.doneCount}/${pt.totalHabits} (${pt.percentage}%)`}
                      className="flex-1 flex flex-col items-center gap-1"
                    >
                      <div className="w-full h-24 rounded-t-[8px] bg-[var(--c-soft)]/60 flex items-end overflow-hidden p-0.5">
                        <div
                          className="w-full rounded-[6px] transition-all duration-300"
                          style={{
                            height: `${Math.max(pt.percentage, pt.doneCount > 0 ? 12 : 4)}%`,
                            backgroundColor: pt.doneCount > 0 ? barColor : 'var(--c-border)',
                          }}
                        />
                      </div>
                      <HabitTreeIllustration stage={pt.treeStage} size="xs" pack={treeIconPack} />
                      <span
                        className={cn(
                          'text-[12px] font-extrabold tabular-numbers',
                          pt.date === todayStr
                            ? 'text-[var(--c-primary-ink)]'
                            : 'text-[var(--c-muted)]'
                        )}
                      >
                        {pt.dayNum}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </StitchCard>

          {/* Weekly Bars + Top Habits + Monthly Learning/Reflection */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Weekly Progress Bars + Best Week */}
            <StitchCard className="lg:col-span-4 space-y-3">
              <h3 className="text-sm font-extrabold text-[var(--c-tertiary)] flex items-center gap-1.5">
                <Award className="w-4 h-4 text-[var(--c-primary-ink)]" />
                <span>Weekly Progress</span>
              </h3>
              <div className="space-y-3">
                {(analytics?.weeklyBars ?? []).map((bar) => (
                  <div key={bar.weekIndex} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-[var(--c-tertiary)] flex items-center gap-1.5">
                        <span>
                          {bar.label} (Days {bar.startDay}–{bar.endDay})
                        </span>
                        {bar.isBestWeek && (
                          <span className="text-[12px] font-extrabold px-1.5 py-0.5 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)]">
                            Best
                          </span>
                        )}
                      </span>
                      <span className="tabular-numbers text-[var(--c-muted)]">
                        {bar.percentage}%
                      </span>
                    </div>
                    <StitchProgressTrack
                      value={bar.percentage}
                      tone={bar.isBestWeek ? 'primary' : 'secondary'}
                      label={`${bar.label} habit progress`}
                    />
                  </div>
                ))}
              </div>
            </StitchCard>

            {/* Top Habits Ranked Automatically */}
            <StitchCard className="lg:col-span-4 space-y-3">
              <h3 className="text-sm font-extrabold text-[var(--c-tertiary)] flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-[var(--c-secondary-ink)]" />
                <span>Top Habits</span>
              </h3>
              {(analytics?.topHabits ?? []).length === 0 ? (
                <p className="text-xs font-semibold text-[var(--c-muted)]">
                  Tick your habits to see your top performers ranked here.
                </p>
              ) : (
                <ol className="space-y-2">
                  {(analytics?.topHabits ?? []).map((h, idx) => (
                    <li
                      key={h.habitId}
                      className="rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)] text-[12px] font-extrabold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-extrabold text-[var(--c-tertiary)] truncate">
                          {h.title}
                        </span>
                      </div>
                      <span className="text-[12px] font-extrabold tabular-numbers text-[var(--c-secondary-ink)] shrink-0">
                        {h.doneDays}d ({h.percentage}%)
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </StitchCard>

            {/* Monthly Learning, Mini Reminders & Habit Reflection */}
            <StitchCard className="lg:col-span-4 space-y-3">
              <h3 className="text-sm font-extrabold text-[var(--c-tertiary)] flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-[var(--c-primary-ink)]" />
                <span>{MONTH_LABELS_SHORT[month - 1]} Learnings &amp; Reflection</span>
              </h3>

              {/* Learnings */}
              <div className="space-y-1.5">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newLearningText}
                    onChange={(e) => setNewLearningText(e.target.value)}
                    placeholder="What I learned this month..."
                    className="flex-1 chest-input px-2.5 py-1.5 text-xs"
                  />
                  <StitchButton
                    size="sm"
                    variant="secondary"
                    onClick={handleAddLearning}
                    aria-label="Add learning"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </StitchButton>
                </div>
                {learningsList.length > 0 && (
                  <ul className="space-y-1">
                    {learningsList.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--c-tertiary)] bg-[var(--c-card-pure)] rounded-[9px] px-2.5 py-1 border border-[var(--c-border)]"
                      >
                        <span className="truncate">• {item}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setLearningsList((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remove learning"
                          className="text-[var(--c-muted)] hover:text-[var(--c-alert)] cursor-pointer"
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Mini Reminders */}
              <div className="space-y-1.5">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newReminderText}
                    onChange={(e) => setNewReminderText(e.target.value)}
                    placeholder="Add a mini reminder..."
                    className="flex-1 chest-input px-2.5 py-1.5 text-xs"
                  />
                  <StitchButton
                    size="sm"
                    variant="secondary"
                    onClick={handleAddReminder}
                    aria-label="Add reminder"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </StitchButton>
                </div>
                {remindersList.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {remindersList.map((rem, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-tertiary)] text-[12px] font-bold"
                      >
                        {rem}
                        <button
                          type="button"
                          onClick={() =>
                            setRemindersList((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="ml-0.5 text-[var(--c-muted)] hover:text-[var(--c-alert)] cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <textarea
                rows={2}
                value={habitReflection}
                onChange={(e) => setHabitReflection(e.target.value)}
                placeholder="Short habit reflection for the month..."
                className="w-full chest-input px-3 py-2 text-xs resize-none"
              />

              <StitchButton size="sm" disabled={savingNotes} onClick={() => void handleSaveNotes()}>
                {savingNotes ? 'Saving...' : 'Save Monthly Notes'}
              </StitchButton>
            </StitchCard>
          </div>
        </div>
      )}

      {/* VIEW 2: WEEKLY, MONTHLY & YEARLY HABITS */}
      {innerView === 'cadences' && (
        <div className="space-y-6">
          {renderAddHabitBar()}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {renderWeeklyHabitsCard()}
            {renderMonthlyHabitsCard()}
            {renderYearlyHabitsCard()}
          </div>
        </div>
      )}

      {/* VIEW 3: SELF-UPDATING YEARLY DASHBOARD */}
      {innerView === 'yearly' && (
        <div className="space-y-6">
          {loadingYearly || !yearlyData ? (
            <StitchCard className="py-12 flex flex-col items-center justify-center gap-2 text-[var(--c-muted)]">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--c-primary-ink)]" />
              <p className="text-xs font-bold">Growing your {year} forest...</p>
            </StitchCard>
          ) : (
            <>
              {/* Year in Numbers */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { label: 'Habits Ticked', value: String(yearlyData.yearInNumbers.habitsTicked) },
                  {
                    label: '100% Bloom Days',
                    value: String(yearlyData.yearInNumbers.perfectDaysCount),
                  },
                  {
                    label: 'Best Month',
                    value: yearlyData.yearInNumbers.bestMonthLabel
                      ? `${yearlyData.yearInNumbers.bestMonthLabel} (${yearlyData.yearInNumbers.bestMonthPct}%)`
                      : '—',
                  },
                  { label: 'Best Streak', value: `${yearlyData.yearInNumbers.bestStreak}d` },
                  {
                    label: 'Avg Sleep',
                    value: formatSleepDuration(yearlyData.yearInNumbers.avgSleepMinutes),
                  },
                  { label: 'Days Tracked', value: String(yearlyData.yearInNumbers.daysTracked) },
                ].map((stat) => (
                  <StitchCard key={stat.label} className="p-3.5 text-center">
                    <span className="text-[12px] font-extrabold text-[var(--c-muted)] block">
                      {stat.label}
                    </span>
                    <span className="text-lg font-extrabold tabular-numbers text-[var(--c-tertiary)] block mt-1">
                      {stat.value}
                    </span>
                  </StitchCard>
                ))}
              </div>

              {/* Monthly habit completion as a line (ADR-055) */}
              <StitchCard className="space-y-2">
                <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
                  Habit completion by month
                </h3>
                <AnimatedLineChart
                  label={`Habit completion each month of ${year}`}
                  points={yearlyData.months
                    .filter((m) => m.doneCount + m.leftCount > 0)
                    .map((m) => ({ label: m.label, value: m.percentage }))}
                  format={(v) => `${Math.round(v)}%`}
                  color="var(--c-secondary)"
                  height={190}
                />
              </StitchCard>

              {/* Year At A Glance — All 12 Months + Monthly Trees */}
              <StitchCard className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-extrabold text-[var(--c-tertiary)] flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[var(--c-primary-ink)]" />
                    <span>{year} Forest at a Glance</span>
                  </h3>
                  <span className="text-xs font-bold text-[var(--c-muted)]">
                    Tap any month to open its grid
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2.5">
                  {yearlyData.months.map((m) => (
                    <button
                      key={m.month}
                      type="button"
                      onClick={() => {
                        onChangeYearMonth(year, m.month);
                        setInnerView('monthly');
                      }}
                      className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-2.5 flex flex-col items-center gap-1 hover:bg-[var(--c-soft)] transition-colors cursor-pointer"
                    >
                      <div className="w-full h-16 rounded-[8px] bg-[var(--c-soft)]/70 flex items-end p-0.5">
                        <div
                          className="w-full rounded-[6px] bg-[var(--c-secondary)]"
                          style={{ height: `${Math.max(m.percentage, m.doneCount > 0 ? 12 : 4)}%` }}
                        />
                      </div>
                      <HabitTreeIllustration stage={m.treeStage} size="sm" pack={treeIconPack} />
                      <span className="text-[12px] font-extrabold text-[var(--c-tertiary)]">
                        {m.label}
                      </span>
                      <span className="text-[12px] font-bold tabular-numbers text-[var(--c-muted)]">
                        {m.percentage}%
                      </span>
                    </button>
                  ))}
                </div>
              </StitchCard>

              {/* 12 Monthly Breakdown Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {yearlyData.months.map((m) => (
                  <StitchCard key={m.month} className="p-4 flex items-center gap-3.5">
                    <ProgressRing percent={m.percentage} label={m.label} size={64} />
                    <div className="min-w-0 space-y-0.5 text-xs">
                      <p className="font-extrabold text-[var(--c-tertiary)] tabular-numbers">
                        {m.doneCount} done · {m.leftCount} left
                      </p>
                      <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                        Top mood: {m.topMood || '—'}
                      </p>
                      <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                        Avg sleep: {formatSleepDuration(m.avgSleepMinutes)}
                      </p>
                    </div>
                  </StitchCard>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* VIEW 4: ARCHIVED HABITS */}
      {innerView === 'archive' && (
        <StitchCard className="space-y-4">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[var(--c-primary-ink)]" />
            <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">Archived Habits</h3>
          </div>
          {archivedHabits.length === 0 ? (
            <p className="text-xs font-semibold text-[var(--c-muted)] py-4 text-center">
              No archived habits yet. Finished or paused habits you archive will stay safely stored
              here.
            </p>
          ) : (
            <div className="space-y-2">
              {archivedHabits.map((h) => (
                <div
                  key={h.id}
                  className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-xs font-extrabold text-[var(--c-tertiary)]">{h.title}</p>
                    <p className="text-[12px] font-semibold text-[var(--c-muted)] capitalize">
                      {h.cadence} · {h.category ? `${h.category} · ` : ''}
                      {LIFE_AREA_META[h.lifeArea]?.label}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StitchButton
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void updateHabit(h.id, { isArchived: false }).then(() => {
                          void onRefresh();
                          showToast?.('Habit restored!');
                        })
                      }
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restore</span>
                    </StitchButton>
                    <button
                      type="button"
                      onClick={() => setDeletingHabit(h)}
                      aria-label={`Delete ${h.title}`}
                      className="p-2 rounded-[10px] text-[var(--c-muted)] hover:text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </StitchCard>
      )}

      {/* Edit Habit Dialog */}
      <StitchDialog
        open={Boolean(editingHabit)}
        onOpenChange={(open) => {
          if (!open) setEditingHabit(null);
        }}
      >
        <StitchDialogContent className="w-[min(92vw,440px)]">
          <StitchDialogTitle className="text-lg font-extrabold text-[var(--c-tertiary)]">
            Edit Habit
          </StitchDialogTitle>
          <StitchDialogDescription className="text-xs font-semibold text-[var(--c-muted)] mt-1">
            Rename your habit, switch its rhythm, or adjust your weekly target.
          </StitchDialogDescription>

          <form onSubmit={handleSaveEditHabit} className="mt-4 space-y-3.5">
            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-[var(--c-tertiary)]">Habit Name</span>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                maxLength={140}
                required
                className="w-full chest-input px-3.5 py-2 text-xs"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-extrabold text-[var(--c-tertiary)]">Rhythm</span>
                <select
                  value={editCadence}
                  onChange={(e) => setEditCadence(e.target.value as HabitCadence)}
                  className="w-full chest-input px-3 py-2 text-xs"
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </label>

              <div className="block space-y-1">
                <span className="text-xs font-extrabold text-[var(--c-tertiary)]">Category</span>
                <CategoryPicker
                  label="Edit habit category"
                  value={editCategory}
                  onChange={setEditCategory}
                  categories={categories}
                  onCreated={reloadCategories}
                  allowNone
                  className="w-full chest-input px-3 py-2 text-xs"
                />
              </div>
              <label className="block space-y-1">
                <span className="text-xs font-extrabold text-[var(--c-tertiary)]">Life Area</span>
                <select
                  value={editArea}
                  onChange={(e) => setEditArea(e.target.value as LifeArea)}
                  className="w-full chest-input px-3 py-2 text-xs"
                >
                  {Object.entries(LIFE_AREA_META).map(([k, m]) => (
                    <option key={k} value={k}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {editCadence === 'daily' && (
              <HabitDayPicker
                value={editDays}
                onChange={setEditDays}
                label="Only on these days (optional)"
              />
            )}

            {editCadence === 'daily' && editDays.length === 0 && (
              <label className="block space-y-1">
                <span className="text-xs font-extrabold text-[var(--c-tertiary)]">Weekly Goal</span>
                <select
                  value={editWeeklyGoal}
                  onChange={(e) => setEditWeeklyGoal(Number(e.target.value))}
                  className="w-full chest-input px-3 py-2 text-xs"
                >
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n} value={n}>
                      Goal: {n} days / week
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--c-border)]">
              <StitchButton
                type="button"
                variant="outlined"
                size="sm"
                onClick={() => setEditingHabit(null)}
              >
                Cancel
              </StitchButton>
              <StitchButton type="submit" size="sm" disabled={savingEdit || !editTitle.trim()}>
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </StitchButton>
            </div>
          </form>
        </StitchDialogContent>
      </StitchDialog>

      {/* Delete Habit confirmation */}
      <StitchDialog
        open={Boolean(deletingHabit)}
        onOpenChange={(open) => {
          if (!open && !deletingBusy) setDeletingHabit(null);
        }}
      >
        <StitchDialogContent className="w-[min(92vw,420px)]">
          <StitchDialogTitle className="text-lg font-extrabold text-[var(--c-tertiary)]">
            Delete “{deletingHabit?.title}”?
          </StitchDialogTitle>
          <StitchDialogDescription className="text-xs font-semibold text-[var(--c-muted)] mt-1">
            Its ticks and streak are deleted too, and this can&apos;t be undone.
            {deletingHabit && !deletingHabit.isArchived
              ? ' To keep its history, archive it instead.'
              : ''}
          </StitchDialogDescription>
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <StitchButton
              variant="outlined"
              size="sm"
              disabled={deletingBusy}
              onClick={() => setDeletingHabit(null)}
            >
              Cancel
            </StitchButton>
            {deletingHabit && !deletingHabit.isArchived && (
              <StitchButton
                variant="secondary"
                size="sm"
                disabled={deletingBusy}
                onClick={() => {
                  const id = deletingHabit.id;
                  setDeletingHabit(null);
                  void handleArchiveHabit(id);
                }}
              >
                Archive instead
              </StitchButton>
            )}
            <StitchButton
              size="sm"
              disabled={deletingBusy}
              onClick={() => void handleConfirmDelete()}
              className="bg-[var(--c-alert)] hover:bg-[var(--c-alert)] text-white"
            >
              {deletingBusy ? 'Deleting…' : 'Delete'}
            </StitchButton>
          </div>
        </StitchDialogContent>
      </StitchDialog>
    </div>
  );
};
