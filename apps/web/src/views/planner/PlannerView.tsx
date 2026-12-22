import React, { useMemo, useRef, useState } from 'react';
import {
  Cake,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  CheckCircle2,
  Circle,
  Clock,
  Droplets,
  Sparkles,
  FolderKanban,
  Target,
  Wallet,
  Upload,
  X,
  Pencil,
  Check,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  Icon3D,
  type Icon3DName,
  StitchAnimatedTabs,
  StitchButton,
  StitchCard,
  StitchMedallion,
  StitchProgressTrack,
  StitchTabPanel,
} from '../../components/ui';
import { AffirmationStickyNote } from '../../components/AffirmationStickyNote';
import { BibleVerseCard } from '../../components/BibleVerseCard';
import { ChecklistMascot } from '../../components/ChecklistMascot';
import { TaskRow, type TaskPatch } from '../../components/TaskRow';
import { HydrationGlass } from '../../components/HydrationGlass';
import { CategoryChip, CategoryPicker } from '../../components/CategoryPicker';
import { useActivityCategories } from '../../hooks/useActivityCategories';
import {
  canStarTask,
  dayTaskProgress,
  overdueLabel,
  splitTaskList,
  taskDay,
} from '@chestlist/domain/taskList';
import type { AccountWallet, Expense, PlannerTask } from '@chestlist/domain/types';
import { CompactFocusTimer } from '../../components/CompactFocusTimer';
import { addCalendarDays, getManilaDateString, getManilaWeekBounds } from '@chestlist/domain/dates';
import { formatPHP } from '@chestlist/domain/money';
import { MAX_ICS_BYTES } from '@chestlist/domain/ics';
import type { YearlyHabitDashboard } from '@chestlist/domain/habits';
import {
  buildQuietFinanceMarkers,
  formatMinuteOfDay,
  LIFE_AREA_META,
  PRIORITY_META,
} from '@chestlist/domain/planner';
import {
  commitIcsImport,
  createPlannerProject,
  createPlannerTask,
  createTimeBlock,
  deletePlannerProject,
  setPlannerProjectGoal,
  deletePlannerTask,
  deleteTimeBlock,
  previewIcsImport,
  saveDailyPlan,
  updatePlannerTask,
  updateTimeBlock,
  type PlannerDashboardPayload,
} from '../../services/planner';
import type { MonthlyHabitsPayload } from '../../services/habits';
import type { CompassGoalsPayload } from '../../services/compass';
import type {
  ChecklistItem,
  DebtItem,
  ExternalCalendarEvent,
  IcsPreviewEvent,
  LifeArea,
  PlannerSubTab,
  SavingsGoal,
  TaskPriority,
  TreeIconPack,
} from '@chestlist/domain/types';
import { HabitsSubView } from './HabitsSubView';
import { GoogleCalendarCard } from './GoogleCalendarCard';
import { GoalsSubView } from './GoalsSubView';
import { LearningView } from './LearningView';
import type { ReceiptLogInput } from './ReceiptScan';
import { TimeGrid } from './TimeGrid';
import { MealsView } from './MealsView';
import { RoutinesCard } from './RoutinesCard';
import { cn } from '../../lib/cn';
import { inkSafeFill } from '@chestlist/domain/colorContrast';
import { ConfirmDeleteButton } from '../../components/ui/ConfirmDeleteButton';

/** Same day in the month `delta` months away, clamped to that month's length (Jan 31 → Feb 28). */
function shiftMonth(date: string, delta: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  const ny = Math.floor(index / 12);
  const nm = (index % 12) + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
}

const formatUtcDate = (date: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });

/** Dot colour for a Google event: its calendar's colour from Google, else the theme accent. */
const googleColor = (e: ExternalCalendarEvent): string => e.color ?? 'var(--c-secondary)';

/** Small leading mark: a cake for birthdays, a colour dot for everything else. */
const GoogleEventMark: React.FC<{ event: ExternalCalendarEvent }> = ({ event }) =>
  event.kind === 'birthday' ? (
    <Cake
      className="inline w-3 h-3 shrink-0 -mt-0.5"
      style={{ color: googleColor(event) }}
      aria-label="Birthday"
    />
  ) : (
    <span
      aria-hidden="true"
      className="inline-block w-2 h-2 rounded-full shrink-0"
      style={{ backgroundColor: googleColor(event) }}
    />
  );

/** Time label for a read-only Google Calendar event on one day. */
function googleEventTime(e: ExternalCalendarEvent): string {
  if (e.allDay) return 'All day';
  if (e.startMinute != null) return formatMinuteOfDay(e.startMinute);
  return e.endMinute != null ? `Until ${formatMinuteOfDay(e.endMinute)}` : 'All day';
}

interface PlannerViewProps {
  activeSubTab: PlannerSubTab;
  onSubTabChange: (tab: PlannerSubTab) => void;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  discreteMode: boolean;
  treeIconPack?: TreeIconPack;
  showFinanceOnCalendar: boolean;
  onToggleFinanceOnCalendar: (enabled: boolean) => void;
  data: PlannerDashboardPayload | null;
  checklistItems: ChecklistItem[];
  debts: DebtItem[];
  savingsGoals: SavingsGoal[];
  habitsYear: number;
  habitsMonth: number;
  onChangeHabitsYearMonth: (year: number, month: number) => void;
  habitsData: MonthlyHabitsPayload | null;
  yearlyHabitsData: YearlyHabitDashboard | null;
  loadingYearlyHabits: boolean;
  onLoadYearlyHabits: (year: number) => Promise<void>;
  onRefreshHabits: () => Promise<void>;
  goalsYear: number;
  onChangeGoalsYear: (year: number) => void;
  compassData: CompassGoalsPayload | null;
  onRefreshCompass: () => Promise<void>;
  onRefreshPlanner: () => Promise<void>;
  onRefreshChecklist: () => Promise<void>;
  onJumpToFinances: (subTab: 'savings' | 'debt-wallet') => void;
  showToast?: (message: string) => void;
  /** Meals tab (ADR-063): Food expenses fill the meal slots; bought groceries log as one expense. */
  expenses?: Expense[];
  onLogGroceries?: (input: { title: string; amountCentavos: number }) => Promise<void>;
  /** Wallets for the receipt scan, and how a checked receipt is logged (ADR-063). */
  accounts?: AccountWallet[];
  onLogReceipt?: (input: ReceiptLogInput) => Promise<void>;
}

const PLANNER_PANEL_ID = 'planner-subtab-panel';
const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PRIORITY_ORDER: readonly TaskPriority[] = ['very_high', 'high', 'medium', 'low'];

function timeStringToMinutes(val: string): number {
  const [hStr, mStr] = val.split(':');
  return Math.max(0, Math.min(1439, Number(hStr || 0) * 60 + Number(mStr || 0)));
}

function minutesToTimeString(min: number): string {
  const safe = Math.max(0, Math.min(1439, Math.round(min)));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const PlannerView: React.FC<PlannerViewProps> = ({
  activeSubTab,
  onSubTabChange,
  selectedDate,
  onSelectDate,
  discreteMode,
  treeIconPack = 'botanical',
  showFinanceOnCalendar,
  onToggleFinanceOnCalendar,
  data,
  debts,
  savingsGoals,
  habitsYear,
  habitsMonth,
  onChangeHabitsYearMonth,
  habitsData,
  yearlyHabitsData,
  loadingYearlyHabits,
  onLoadYearlyHabits,
  onRefreshHabits,
  goalsYear,
  onChangeGoalsYear,
  compassData,
  onRefreshCompass,
  onRefreshPlanner,
  onJumpToFinances,
  showToast,
  expenses,
  onLogGroceries,
  accounts,
  onLogReceipt,
}) => {
  // Add Task form state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('high');
  const [taskTopThree, setTaskTopThree] = useState(false);
  const [taskEstimate, setTaskEstimate] = useState('');
  const [taskProjectId, setTaskProjectId] = useState<string>('');
  const [taskCategory, setTaskCategory] = useState<string>('General');
  const { categories, reload: reloadCategories } = useActivityCategories();
  const [blockCategory, setBlockCategory] = useState<string | null>(null);
  const [editBlockCategory, setEditBlockCategory] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [addingTask, setAddingTask] = useState(false);

  // Add Time Block form state
  const [blockTitle, setBlockTitle] = useState('');
  const [blockStart, setBlockStart] = useState('09:00');
  const [blockEnd, setBlockEnd] = useState('10:00');
  const [blockPriority, setBlockPriority] = useState<TaskPriority>('high');
  const [addingBlock, setAddingBlock] = useState(false);

  // Inline Edit Time Block state
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [blockView, setBlockView] = useState<'grid' | 'list'>('grid');
  const [editBlockTitle, setEditBlockTitle] = useState('');
  const [editBlockStart, setEditBlockStart] = useState('09:00');
  const [editBlockEnd, setEditBlockEnd] = useState('10:00');
  const [editBlockPriority, setEditBlockPriority] = useState<TaskPriority>('high');
  const [savingBlockEdit, setSavingBlockEdit] = useState(false);

  // Daily Plan form state (Hydration, Notes, End-of-Day; Daily Affirmation is handled by AffirmationStickyNote)
  const [hydrationTarget, setHydrationTarget] = useState(8);
  const [hydrationCups, setHydrationCups] = useState(0);
  const hydrationSaveTimer = useRef<number | null>(null);
  const [hydrationPending, setHydrationPending] = useState(false);
  const [dailyNotes, setDailyNotes] = useState('');
  const [eodWin, setEodWin] = useState('');
  const [eodGratitude, setEodGratitude] = useState('');
  const [eodTomorrowPlan, setEodTomorrowPlan] = useState('');
  const [savingDailyPlan, setSavingDailyPlan] = useState(false);

  // Google Calendar connection panel (read-only feed, ADR-028)
  const [googlePanelOpen, setGooglePanelOpen] = useState(false);
  const googleEvents = data?.googleEvents ?? [];
  const googleConnected = Boolean(data?.googleCalendar?.connected);

  // Calendar sub-view state
  const [calendarMode, setCalendarMode] = useState<'week' | 'month'>('week');
  const [activeQueue, setActiveQueue] = useState<'today' | 'yesterday' | 'overdue' | 'inbox'>(
    'today'
  );

  // Lightweight .ics Calendar Import state (ADR-022)
  const icsInputRef = useRef<HTMLInputElement>(null);
  const [icsRawText, setIcsRawText] = useState<string | null>(null);
  const [icsPreviewEvents, setIcsPreviewEvents] = useState<IcsPreviewEvent[]>([]);
  const [icsSelectedUids, setIcsSelectedUids] = useState<Set<string>>(() => new Set());
  const [icsWarnings, setIcsWarnings] = useState<string[]>([]);
  const [icsError, setIcsError] = useState<string | null>(null);
  const [icsBusy, setIcsBusy] = useState(false);

  // New Project form state
  const [projectTitle, setProjectTitle] = useState('');
  const [projectArea, setProjectArea] = useState<LifeArea>('career');
  const [projectTargetDate, setProjectTargetDate] = useState('');
  const [projectGoalId, setProjectGoalId] = useState('');
  const [addingProject, setAddingProject] = useState(false);

  const handleIcsFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIcsError(null);
    setIcsWarnings([]);

    if (file.size > MAX_ICS_BYTES) {
      setIcsError('Calendar file is over 1 MB. Export one term or month instead.');
      return;
    }

    setIcsBusy(true);
    try {
      const text = await file.text();
      const preview = await previewIcsImport(text, selectedDate);
      if (preview.events.length === 0) {
        setIcsError('No calendar events were found inside that .ics file.');
        setIcsRawText(null);
        setIcsPreviewEvents([]);
        return;
      }
      setIcsRawText(text);
      setIcsPreviewEvents(preview.events);
      setIcsSelectedUids(new Set(preview.events.map((ev) => ev.externalIcsUid)));
      setIcsWarnings(preview.warnings);
    } catch (err) {
      setIcsError(err instanceof Error ? err.message : 'Could not read that .ics file.');
    } finally {
      setIcsBusy(false);
    }
  };

  const handleToggleIcsUid = (uid: string) => {
    setIcsSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const handleConfirmIcsImport = async () => {
    if (!icsRawText || icsSelectedUids.size === 0) return;
    setIcsBusy(true);
    setIcsError(null);
    try {
      const res = await commitIcsImport({
        icsContent: icsRawText,
        referenceDate: selectedDate,
        selectedUids: Array.from(icsSelectedUids),
      });
      setIcsRawText(null);
      setIcsPreviewEvents([]);
      setIcsSelectedUids(new Set());
      setIcsWarnings([]);
      await onRefreshPlanner();
      showToast?.(
        res.importedCount > 0
          ? `Added ${res.importedCount} calendar ${res.importedCount === 1 ? 'block' : 'blocks'}${res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} already on calendar)` : ''}.`
          : 'All selected events were already on your calendar.'
      );
    } catch (err) {
      setIcsError(err instanceof Error ? err.message : 'Could not save imported blocks.');
    } finally {
      setIcsBusy(false);
    }
  };

  const dailyPlanSyncKey = data?.dailyPlan
    ? `${data.dailyPlan.planDate}:${data.dailyPlan.updatedAt}`
    : '';
  const [lastPlanSyncKey, setLastPlanSyncKey] = useState<string>('');
  const [lastPlanDate, setLastPlanDate] = useState<string>('');
  if (data?.dailyPlan && dailyPlanSyncKey !== lastPlanSyncKey) {
    setLastPlanSyncKey(dailyPlanSyncKey);
    const dp = data.dailyPlan;
    if (dp.planDate !== lastPlanDate) {
      setLastPlanDate(dp.planDate);
      setDailyNotes(dp.dailyNotes || '');
      setEodWin(dp.eodWin || '');
      setEodGratitude(dp.eodGratitude || '');
      setEodTomorrowPlan(dp.eodTomorrowPlan || '');
    }
    setHydrationTarget(dp.hydrationTarget || 8);
    if (!hydrationPending) setHydrationCups(dp.hydrationCups || 0);
  }

  // Quiet Cross-Space Finance Markers (ADR-022)
  const financeMarkers = useMemo(() => {
    if (!showFinanceOnCalendar) return [];
    return buildQuietFinanceMarkers({ debts, savingsGoals });
  }, [showFinanceOnCalendar, debts, savingsGoals]);

  const { weekStart } = useMemo(() => getManilaWeekBounds(selectedDate), [selectedDate]);
  const weekDates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addCalendarDays(weekStart, i)),
    [weekStart]
  );

  // Monthly Calendar cells for selectedDate's month
  const monthGrid = useMemo(() => {
    const year = Number(selectedDate.slice(0, 4));
    const month = Number(selectedDate.slice(5, 7));
    const firstDayOfMonth = new Date(Date.UTC(year, month - 1, 1));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const firstWeekdayMondayBased = (firstDayOfMonth.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
    const cells: Array<{ date: string | null; dayNum?: number; isSunday?: boolean }> = [];
    for (let i = 0; i < firstWeekdayMondayBased; i++) cells.push({ date: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const date = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dow = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
      cells.push({ date, dayNum: d, isSunday: dow === 0 });
    }
    return { year, month, cells };
  }, [selectedDate]);

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = taskTitle.trim();
    if (!trimmed || addingTask) return;
    const star =
      taskTopThree &&
      canStarTask(data?.tasks ?? [], {
        id: '',
        isTopThree: false,
        scheduledDate: selectedDate,
        dueDate: selectedDate,
      });
    setAddingTask(true);
    try {
      await createPlannerTask({
        title: trimmed,
        category: taskCategory,
        priority: taskPriority,
        isTopThree: star,
        scheduledDate: selectedDate,
        dueDate: selectedDate,
        estimatedMinutes: taskEstimate.trim()
          ? Math.max(5, Math.min(360, Number(taskEstimate) || 30))
          : null,
        projectId: taskProjectId || null,
      });
      setTaskTitle('');
      await onRefreshPlanner();
      showToast?.(
        taskTopThree && !star
          ? 'Task added. You already have 3 in your Top 3, so it wasn’t starred.'
          : 'Task added to your plan.'
      );
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not add task.');
    } finally {
      setAddingTask(false);
    }
  };

  const handleToggleTask = async (id: string, currentStatus: string) => {
    try {
      await updatePlannerTask(id, {
        status: currentStatus === 'done' ? 'not_started' : 'done',
      });
      await onRefreshPlanner();
    } catch {
      showToast?.('Could not update task.');
    }
  };

  const handleToggleStar = async (task: PlannerTask) => {
    if (!canStarTask(data?.tasks ?? [], task)) {
      showToast?.('You already have 3 in your Top 3. Unstar one first.');
      return;
    }
    try {
      await updatePlannerTask(task.id, { isTopThree: !task.isTopThree });
      await onRefreshPlanner();
    } catch {
      showToast?.('Could not update your Top 3.');
    }
  };

  const handleUpdateTask = async (task: PlannerTask, patch: TaskPatch): Promise<boolean> => {
    // Moving a starred task onto a day that already has 3 stars unstars it.
    const movedDay = patch.scheduledDate !== undefined && patch.scheduledDate !== taskDay(task);
    const keepStar =
      !task.isTopThree ||
      !movedDay ||
      canStarTask(data?.tasks ?? [], { ...task, isTopThree: false, ...patch });
    try {
      await updatePlannerTask(task.id, keepStar ? patch : { ...patch, isTopThree: false });
      await onRefreshPlanner();
      showToast?.(
        keepStar
          ? 'Task updated.'
          : 'Task updated. That day already has 3 stars, so it was unstarred.'
      );
      return true;
    } catch {
      showToast?.('Could not update task.');
      return false;
    }
  };

  const handleDeleteTask = async (id: string) => {
    try {
      await deletePlannerTask(id);
      await onRefreshPlanner();
      showToast?.('Task removed.');
    } catch {
      showToast?.('Could not remove task.');
    }
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = blockTitle.trim();
    const startMinute = timeStringToMinutes(blockStart);
    const endMinute = timeStringToMinutes(blockEnd);
    if (!trimmed || endMinute <= startMinute) {
      showToast?.('Pick an end time after the start time.');
      return;
    }
    setAddingBlock(true);
    try {
      await createTimeBlock({
        planDate: selectedDate,
        taskId: null,
        title: trimmed,
        lifeArea: null,
        category: blockCategory,
        priority: blockPriority,
        startMinute,
        endMinute,
        color: PRIORITY_META[blockPriority].dotColor,
        source: 'manual',
        isCompleted: false,
      });
      setBlockTitle('');
      await onRefreshPlanner();
      showToast?.('Time block scheduled.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not add time block.');
    } finally {
      setAddingBlock(false);
    }
  };

  const startEditBlock = (block: {
    id: string;
    title: string;
    startMinute: number;
    endMinute: number;
    priority: TaskPriority;
    category?: string | null;
  }) => {
    setEditingBlockId(block.id);
    setEditBlockTitle(block.title);
    setEditBlockStart(minutesToTimeString(block.startMinute));
    setEditBlockEnd(minutesToTimeString(block.endMinute));
    setEditBlockPriority(block.priority);
    setEditBlockCategory(block.category ?? null);
  };

  const handleSaveBlockEdit = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    const trimmed = editBlockTitle.trim();
    const startMinute = timeStringToMinutes(editBlockStart);
    const endMinute = timeStringToMinutes(editBlockEnd);
    if (!trimmed || endMinute <= startMinute) {
      showToast?.('Pick an end time after the start time.');
      return;
    }
    setSavingBlockEdit(true);
    try {
      await updateTimeBlock(id, {
        title: trimmed,
        startMinute,
        endMinute,
        priority: editBlockPriority,
        category: editBlockCategory,
        color: PRIORITY_META[editBlockPriority].dotColor,
      });
      setEditingBlockId(null);
      await onRefreshPlanner();
      showToast?.('Time block updated.');
    } catch {
      showToast?.('Could not update time block.');
    } finally {
      setSavingBlockEdit(false);
    }
  };

  // Water: the glass updates instantly; quick taps are saved once, 600 ms after the last tap,
  // without reloading the whole Planner (that reload used to reset the count mid-tap).
  const handleSetHydration = (nextCups: number) => {
    setHydrationCups(nextCups);
    setHydrationPending(true);
    if (hydrationSaveTimer.current) window.clearTimeout(hydrationSaveTimer.current);
    const date = selectedDate;
    const target = hydrationTarget;
    hydrationSaveTimer.current = window.setTimeout(() => {
      hydrationSaveTimer.current = null;
      saveDailyPlan(date, { hydrationCups: nextCups, hydrationTarget: target })
        .catch(() => showToast?.('Could not save your water. Tap again to retry.'))
        .finally(() => setHydrationPending(false));
    }, 600);
  };

  const handleSaveReflection = async () => {
    setSavingDailyPlan(true);
    try {
      await saveDailyPlan(selectedDate, {
        hydrationTarget,
        hydrationCups,
        dailyNotes,
        eodWin,
        eodGratitude,
        eodTomorrowPlan,
      });
      await onRefreshPlanner();
      showToast?.('Daily notes & reflection saved.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save daily reflection.');
    } finally {
      setSavingDailyPlan(false);
    }
  };

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = projectTitle.trim();
    if (!trimmed || addingProject) return;
    setAddingProject(true);
    try {
      await createPlannerProject({
        title: trimmed,
        lifeArea: projectArea,
        color: LIFE_AREA_META[projectArea].color,
        targetDate: projectTargetDate || null,
        goalId: projectGoalId || null,
      });
      setProjectTitle('');
      setProjectTargetDate('');
      setProjectGoalId('');
      await onRefreshPlanner();
      showToast?.('Project created.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not create project.');
    } finally {
      setAddingProject(false);
    }
  };

  // Goals a project can serve: this year's goals that aren't finished yet, plus any already linked.
  const linkedGoalIds = new Set((data?.projects ?? []).map((p) => p.goalId).filter(Boolean));
  const goalOptions = (compassData?.goals ?? []).filter(
    (g) => g.status !== 'achieved' || linkedGoalIds.has(g.id)
  );

  const realToday = getManilaDateString();
  const { day: todayTasks, overdue: overdueTasks } = useMemo(
    () => splitTaskList(data?.tasks ?? [], selectedDate, realToday),
    [data?.tasks, selectedDate, realToday]
  );
  const dayProgress = useMemo(() => dayTaskProgress(todayTasks), [todayTasks]);
  // Filter chips: only categories used by the day's tasks (ADR-048).
  const categoryOptions = useMemo(() => {
    const used = [...new Set(todayTasks.map((t) => t.category).filter(Boolean))];
    return ['All', ...used];
  }, [todayTasks]);
  const shownTasks =
    categoryFilter === 'All' ? todayTasks : todayTasks.filter((t) => t.category === categoryFilter);
  const taskRowHandlers = {
    onToggleDone: (t: PlannerTask) => void handleToggleTask(t.id, t.status),
    onToggleStar: (t: PlannerTask) => void handleToggleStar(t),
    onSave: handleUpdateTask,
    onDelete: (t: PlannerTask) => void handleDeleteTask(t.id),
    categories,
    onCategoryCreated: reloadCategories,
  };

  const queueTasks = data?.queues?.[activeQueue] ?? [];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Space Header + Horizontal Sub-Tabs (Today · Calendar · Habits · Goals) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 pb-2 sm:pb-3 border-b border-[var(--c-border-strong)]">
        <div className="flex items-center gap-3.5">
          <StitchMedallion className="hidden sm:inline-flex" tone="primary" size="md">
            <CalendarDays className="w-5 h-5" strokeWidth={2.2} />
          </StitchMedallion>
          <div>
            <h1 className="font-display text-[26px] leading-tight sm:text-[34px] text-[var(--c-tertiary)]">
              Planner
            </h1>
          </div>
        </div>

        <StitchAnimatedTabs
          value={activeSubTab}
          onValueChange={(v) => onSubTabChange(v as PlannerSubTab)}
          ariaLabel="Planner sections"
          panelId={PLANNER_PANEL_ID}
          layoutId="planner-subtabs"
          items={[
            { value: 'today', label: 'Today' },
            { value: 'calendar', label: 'Calendar' },
            { value: 'habits', label: 'Habits' },
            { value: 'goals', label: 'Goals' },
            { value: 'meals', label: 'Meals' },
            { value: 'learning', label: 'Learning' },
          ]}
        />
      </div>

      <StitchTabPanel panelId={PLANNER_PANEL_ID} activeValue={activeSubTab} className="space-y-6">
        {/* SUB-TAB 1: TODAY */}
        {activeSubTab === 'today' && (
          <div className="space-y-6">
            {/* Date Picker Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="planner-date-picker"
                  className="text-xs font-extrabold text-[var(--c-muted)]"
                >
                  Planning date:
                </label>
                <input
                  id="planner-date-picker"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => onSelectDate(e.target.value)}
                  className="chest-input px-3 py-1.5 text-xs tabular-numbers"
                />
              </div>
            </div>

            {/* At a glance: big-count tiles (ADR-055) */}
            {(() => {
              const done = todayTasks.filter((t) => t.status === 'done').length;
              const top = todayTasks.filter((t) => t.isTopThree);
              const blockMin = (data?.todayBlocks ?? []).reduce(
                (m, b) => m + (b.endMinute - b.startMinute),
                0
              );
              const tiles: Array<{ icon: Icon3DName; label: string; value: string; tone: string }> =
                [
                  {
                    icon: 'check-mark-button',
                    label: 'Tasks done',
                    value: `${done}/${todayTasks.length}`,
                    tone: 'var(--c-secondary)',
                  },
                  {
                    icon: 'glowing-star',
                    label: 'Top 3 done',
                    value: `${top.filter((t) => t.status === 'done').length}/${top.length}`,
                    tone: 'var(--c-sticky-border)',
                  },
                  {
                    icon: 'alarm-clock',
                    label: 'Planned time',
                    value: blockMin
                      ? `${Math.floor(blockMin / 60)}h ${blockMin % 60 ? `${blockMin % 60}m` : ''}`.trim()
                      : '0h',
                    tone: 'var(--c-primary)',
                  },
                  {
                    icon: 'droplet',
                    label: 'Water',
                    value: `${hydrationCups}/${hydrationTarget}`,
                    tone: 'var(--c-water)',
                  },
                ];
              return (
                <ul
                  className="grid grid-cols-2 gap-3 lg:grid-cols-4"
                  aria-label="Today at a glance"
                >
                  {tiles.map((t, i) => (
                    <motion.li
                      key={t.label}
                      initial={{ opacity: 0, y: 12, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{
                        type: 'spring',
                        stiffness: 260,
                        damping: 26,
                        delay: 0.05 + i * 0.06,
                      }}
                      className="sk-card relative flex min-h-[104px] flex-col justify-between overflow-hidden rounded-[22px] border p-4"
                      style={{
                        backgroundImage: `linear-gradient(135deg, color-mix(in srgb, ${t.tone} 26%, var(--c-card-pure)), color-mix(in srgb, ${t.tone} 10%, var(--c-card)))`,
                      }}
                    >
                      <span className="flex items-start justify-between">
                        <Icon3D name={t.icon} size={34} />
                        <span className="text-[30px] font-extrabold leading-none text-[var(--c-tertiary)] tabular">
                          {t.value}
                        </span>
                      </span>
                      <span className="text-[14px] font-extrabold text-[var(--c-tertiary)]">
                        {t.label}
                      </span>
                    </motion.li>
                  ))}
                </ul>
              );
            })()}

            {/* Morning, night and her own routines (ADR-056) */}
            <RoutinesCard date={selectedDate} showToast={showToast} />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left 7 Cols: Pinned Daily Affirmation Sticky Note + Top 3 Priorities + Custom Time Blocks */}
              <div className="lg:col-span-7 space-y-5">
                <AffirmationStickyNote
                  key={selectedDate}
                  selectedDate={selectedDate}
                  affirmation={data?.dailyPlan?.affirmation ?? ''}
                  onSaved={onRefreshPlanner}
                  showToast={showToast}
                />

                {/* Top 3 Priorities & Daily Tasks */}
                <StitchCard className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-[19px] text-[var(--c-tertiary)]">
                      Today&rsquo;s tasks
                    </h2>
                    <span
                      className="text-[12px] font-bold text-[var(--c-primary-ink)] tabular-numbers"
                      title="Star up to 3 tasks as your Top 3"
                    >
                      ★ Top 3: {todayTasks.filter((t) => t.isTopThree).length} of 3
                    </span>
                  </div>

                  <form onSubmit={handleAddTask} className="space-y-2.5">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        placeholder="What do you need to do?"
                        aria-label="New task title"
                        className="flex-1 chest-input px-3.5 py-2.5 text-xs"
                      />
                      <StitchButton
                        type="submit"
                        size="sm"
                        disabled={addingTask || !taskTitle.trim()}
                      >
                        <Plus className="w-4 h-4" />
                        <span>Add Task</span>
                      </StitchButton>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <select
                        aria-label="Task priority"
                        value={taskPriority}
                        onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                        className="chest-input px-2.5 py-1.5 text-xs"
                      >
                        <option value="very_high">Very High</option>
                        <option value="high">High Priority</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low / Anytime</option>
                      </select>
                      <CategoryPicker
                        label="Task category"
                        value={taskCategory}
                        onChange={(v) => setTaskCategory(v ?? 'General')}
                        categories={categories}
                        onCreated={reloadCategories}
                      />
                      <label className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--c-muted)]">
                        <span>Est. time</span>
                        <input
                          type="number"
                          min={5}
                          max={360}
                          value={taskEstimate}
                          onChange={(e) => setTaskEstimate(e.target.value)}
                          placeholder="optional"
                          className="w-24 chest-input px-2.5 py-1.5 text-xs tabular-numbers"
                        />
                        <span>min</span>
                      </label>

                      {(data?.projects ?? []).length > 0 && (
                        <select
                          aria-label="Link project"
                          value={taskProjectId}
                          onChange={(e) => setTaskProjectId(e.target.value)}
                          className="chest-input px-2.5 py-1.5 text-xs"
                        >
                          <option value="">No project</option>
                          {(data?.projects ?? []).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title}
                            </option>
                          ))}
                        </select>
                      )}

                      <label className="inline-flex items-center gap-1.5 text-[12px] font-extrabold text-[var(--c-tertiary)] cursor-pointer ml-auto">
                        <input
                          type="checkbox"
                          checked={taskTopThree}
                          onChange={(e) => setTaskTopThree(e.target.checked)}
                          className="accent-[var(--c-primary-btn)]"
                        />
                        <span>Top 3</span>
                      </label>
                    </div>
                  </form>

                  {todayTasks.length > 0 && (
                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      role="group"
                      aria-label="Filter tasks by category"
                    >
                      {categoryOptions.map((c) => {
                        const count =
                          c === 'All'
                            ? todayTasks.length
                            : todayTasks.filter((t) => t.category === c).length;
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setCategoryFilter(c)}
                            aria-pressed={categoryFilter === c}
                            className={cn(
                              'min-h-8 px-3 py-1 rounded-full text-[12px] font-extrabold border cursor-pointer transition-colors',
                              categoryFilter === c
                                ? 'bg-[var(--c-tertiary)] text-[var(--c-card-pure)] border-[var(--c-tertiary)]'
                                : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border)] hover:bg-[var(--c-soft)]'
                            )}
                          >
                            {c} ({count})
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {todayTasks.length === 0 ? (
                    <p className="text-xs font-semibold text-[var(--c-muted)] py-3 text-center">
                      No tasks for {selectedDate} yet. Add one above and star up to 3.
                    </p>
                  ) : shownTasks.length === 0 ? (
                    <p className="text-xs font-semibold text-[var(--c-muted)] py-3 text-center">
                      No {categoryFilter} tasks on this day.{' '}
                      <button
                        type="button"
                        onClick={() => setCategoryFilter('All')}
                        className="underline font-extrabold text-[var(--c-primary-ink)] cursor-pointer"
                      >
                        Show all
                      </button>
                    </p>
                  ) : (
                    <ul className="space-y-2" aria-label={`Tasks for ${selectedDate}`}>
                      {shownTasks.map((task) => (
                        <TaskRow
                          key={`${task.id}-${task.status}-${task.isTopThree}`}
                          task={task}
                          {...taskRowHandlers}
                        />
                      ))}
                    </ul>
                  )}

                  {overdueTasks.length > 0 && (
                    <section
                      aria-labelledby="overdue-tasks-title"
                      className="pt-3 border-t border-[var(--c-border)] space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <h3
                          id="overdue-tasks-title"
                          className="text-sm font-extrabold text-[var(--c-tertiary)]"
                        >
                          Overdue
                        </h3>
                        <span className="text-[12px] font-bold text-[var(--c-muted)] tabular-numbers">
                          {overdueTasks.length} not done yet
                        </span>
                      </div>
                      <ul className="space-y-2">
                        {overdueTasks.map((task) => (
                          <TaskRow
                            key={`${task.id}-${task.status}-${task.isTopThree}`}
                            task={task}
                            {...taskRowHandlers}
                            overdueText={overdueLabel(taskDay(task) ?? realToday, realToday)}
                            onMoveToToday={(t) =>
                              void handleUpdateTask(t, {
                                scheduledDate: realToday,
                                dueDate: realToday,
                              })
                            }
                          />
                        ))}
                      </ul>
                    </section>
                  )}
                </StitchCard>

                {/* Custom Color-Coded Time Blocks */}
                <StitchCard className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[var(--c-primary-ink)]" />
                      <h2 className="font-display text-[19px] text-[var(--c-tertiary)]">
                        Time Blocks
                      </h2>
                    </div>
                    {/* Grid (like a real day planner) or list with edit controls (ADR-055) */}
                    <div
                      role="group"
                      aria-label="Show time blocks as"
                      className="sk-well inline-flex rounded-[12px] p-1"
                    >
                      {(['grid', 'list'] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          aria-pressed={blockView === v}
                          onClick={() => setBlockView(v)}
                          className={cn(
                            'rounded-[9px] px-3 py-1 text-[12px] font-extrabold cursor-pointer',
                            blockView === v
                              ? 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] sk-elevated'
                              : 'text-[var(--c-muted)]'
                          )}
                        >
                          {v === 'grid' ? 'Grid' : 'List'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <form onSubmit={handleAddBlock} className="space-y-2.5">
                    <input
                      type="text"
                      value={blockTitle}
                      onChange={(e) => setBlockTitle(e.target.value)}
                      placeholder="e.g., Study Accounting Chapter 3"
                      aria-label="Time block title"
                      className="w-full chest-input px-3.5 py-2.5 text-xs"
                    />
                    <CategoryPicker
                      label="Time block category"
                      value={blockCategory}
                      onChange={setBlockCategory}
                      categories={categories}
                      onCreated={reloadCategories}
                      allowNone
                    />
                    <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
                      <label className="sm:col-span-4 space-y-1 min-w-0">
                        <span className="text-[12px] font-extrabold text-[var(--c-muted)]">
                          Start
                        </span>
                        <input
                          type="time"
                          value={blockStart}
                          onChange={(e) => setBlockStart(e.target.value)}
                          aria-label="Start time"
                          className="w-full min-w-[116px] chest-input px-2.5 py-2 text-xs tabular-numbers"
                        />
                      </label>
                      <label className="sm:col-span-4 space-y-1 min-w-0">
                        <span className="text-[12px] font-extrabold text-[var(--c-muted)]">
                          End
                        </span>
                        <input
                          type="time"
                          value={blockEnd}
                          onChange={(e) => setBlockEnd(e.target.value)}
                          aria-label="End time"
                          className="w-full min-w-[116px] chest-input px-2.5 py-2 text-xs tabular-numbers"
                        />
                      </label>
                      <label className="sm:col-span-2 space-y-1 min-w-0">
                        <span className="text-[12px] font-extrabold text-[var(--c-muted)]">
                          Priority
                        </span>
                        <select
                          value={blockPriority}
                          onChange={(e) => setBlockPriority(e.target.value as TaskPriority)}
                          aria-label="Block priority"
                          className="w-full chest-input px-2 py-2 text-xs"
                        >
                          <option value="very_high">Urgent</option>
                          <option value="high">High</option>
                          <option value="medium">Medium</option>
                          <option value="low">Low</option>
                        </select>
                      </label>
                      <StitchButton
                        type="submit"
                        size="sm"
                        disabled={addingBlock || !blockTitle.trim()}
                        className="sm:col-span-2 w-full"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Add</span>
                      </StitchButton>
                    </div>
                  </form>

                  {blockView === 'list' && googleEvents.some((e) => e.date === selectedDate) && (
                    <div className="space-y-1.5">
                      <p className="text-[12px] font-extrabold text-[var(--c-muted)] flex items-center gap-1">
                        <CalendarDays className="w-3 h-3 text-[var(--c-secondary-ink)]" />
                        From Google Calendar
                      </p>
                      {googleEvents
                        .filter((e) => e.date === selectedDate)
                        .map((e) => (
                          <div
                            key={e.id}
                            className="rounded-[12px] px-3 py-2 bg-[var(--c-card-pure)] border border-dashed border-[var(--c-secondary)]/60 flex items-center justify-between gap-2"
                            style={{ borderLeft: `4px solid ${googleColor(e)}` }}
                          >
                            <span className="text-xs font-bold text-[var(--c-tertiary)] truncate flex items-center gap-1.5 min-w-0">
                              <GoogleEventMark event={e} />
                              <span className="truncate">
                                {e.title}
                                {e.location && (
                                  <span className="font-semibold text-[var(--c-muted)]">
                                    {' '}
                                    · {e.location}
                                  </span>
                                )}
                                {e.calendarName && (
                                  <span className="font-semibold text-[var(--c-muted)]">
                                    {' '}
                                    · {e.calendarName}
                                  </span>
                                )}
                              </span>
                            </span>
                            <span className="text-[12px] font-extrabold tabular-numbers text-[var(--c-secondary-ink)] shrink-0">
                              {googleEventTime(e)}
                              {e.startMinute != null && e.endMinute != null
                                ? `–${formatMinuteOfDay(e.endMinute)}`
                                : ''}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}

                  {blockView === 'grid' ? (
                    <TimeGrid
                      blocks={data?.todayBlocks ?? []}
                      googleEvents={googleEvents.filter((e) => e.date === selectedDate)}
                      isToday={selectedDate === getManilaDateString()}
                      onEditBlock={(b) => {
                        setBlockView('list');
                        startEditBlock(b);
                      }}
                      onMoveBlock={(b, startMinute, endMinute) => {
                        void (async () => {
                          try {
                            await updateTimeBlock(b.id, { startMinute, endMinute });
                            await onRefreshPlanner();
                            showToast?.(
                              `Moved ${b.title} to ${formatMinuteOfDay(startMinute)}.`
                            );
                          } catch {
                            showToast?.('Could not move that block. Try again.');
                          }
                        })();
                      }}
                    />
                  ) : (data?.todayBlocks ?? []).length === 0 ? (
                    <p className="text-xs font-semibold text-[var(--c-muted)] py-2 text-center">
                      No blocks scheduled yet for {selectedDate}.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {(data?.todayBlocks ?? []).map((block) => {
                        const isEditing = editingBlockId === block.id;
                        if (isEditing) {
                          return (
                            <div
                              key={block.id}
                              className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-primary-btn)] p-3"
                            >
                              <form
                                onSubmit={(e) => void handleSaveBlockEdit(e, block.id)}
                                className="space-y-2.5"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={editBlockTitle}
                                  onChange={(e) => setEditBlockTitle(e.target.value)}
                                  aria-label="Edit time block title"
                                  className="w-full chest-input px-3 py-2 text-xs font-bold"
                                />
                                <CategoryPicker
                                  label="Edit time block category"
                                  value={editBlockCategory}
                                  onChange={setEditBlockCategory}
                                  categories={categories}
                                  onCreated={reloadCategories}
                                  allowNone
                                />
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                  <input
                                    type="time"
                                    value={editBlockStart}
                                    onChange={(e) => setEditBlockStart(e.target.value)}
                                    aria-label="Edit start time"
                                    className="w-full min-w-[116px] chest-input px-2.5 py-1.5 text-xs tabular-numbers"
                                  />
                                  <input
                                    type="time"
                                    value={editBlockEnd}
                                    onChange={(e) => setEditBlockEnd(e.target.value)}
                                    aria-label="Edit end time"
                                    className="w-full min-w-[116px] chest-input px-2.5 py-1.5 text-xs tabular-numbers"
                                  />
                                  <select
                                    value={editBlockPriority}
                                    onChange={(e) =>
                                      setEditBlockPriority(e.target.value as TaskPriority)
                                    }
                                    aria-label="Edit block priority"
                                    className="col-span-2 sm:col-span-1 w-full chest-input px-2.5 py-1.5 text-xs"
                                  >
                                    <option value="very_high">Urgent</option>
                                    <option value="high">High</option>
                                    <option value="medium">Medium</option>
                                    <option value="low">Low</option>
                                  </select>
                                </div>
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setEditingBlockId(null)}
                                    className="px-2.5 py-1.5 rounded-[9px] text-xs font-bold text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <StitchButton
                                    type="submit"
                                    size="sm"
                                    disabled={savingBlockEdit || !editBlockTitle.trim()}
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>{savingBlockEdit ? 'Saving...' : 'Save'}</span>
                                  </StitchButton>
                                </div>
                              </form>
                            </div>
                          );
                        }

                        return (
                          <div
                            key={block.id}
                            className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3.5 py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className="w-2.5 h-9 rounded-full shrink-0"
                                style={{ backgroundColor: block.color }}
                              />
                              <div className="min-w-0">
                                <p
                                  className={cn(
                                    'text-xs font-extrabold truncate',
                                    block.isCompleted
                                      ? 'line-through text-[var(--c-muted)]'
                                      : 'text-[var(--c-tertiary)]'
                                  )}
                                >
                                  {block.title}
                                </p>
                                <p className="text-[12px] font-bold text-[var(--c-muted)] tabular-numbers">
                                  {formatMinuteOfDay(block.startMinute)} –{' '}
                                  {formatMinuteOfDay(block.endMinute)}
                                  {block.source === 'ai_plan' ? ' · Energy Coach' : ''}
                                </p>
                                {block.category && (
                                  <div className="mt-0.5">
                                    <CategoryChip name={block.category} categories={categories} />
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  void updateTimeBlock(block.id, {
                                    isCompleted: !block.isCompleted,
                                  }).then(onRefreshPlanner)
                                }
                                aria-label="Toggle time block complete"
                                title="Toggle complete"
                                className="p-1.5 rounded-[8px] text-[var(--c-secondary-ink)] hover:bg-[var(--c-secondary-soft)] cursor-pointer"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditBlock(block)}
                                aria-label="Edit time block"
                                title="Edit time block"
                                className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-primary-ink)] hover:bg-[var(--c-primary-soft)]/60 cursor-pointer transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <ConfirmDeleteButton
                                itemLabel={`time block: ${block.title}`}
                                onConfirm={() => {
                                  if (editingBlockId === block.id) setEditingBlockId(null);
                                  void deleteTimeBlock(block.id).then(onRefreshPlanner);
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </StitchCard>
              </div>

              {/* Right 5 Cols: Bible Verse of the Day + Hydration + Focus Timer + End-of-Day Reflection */}
              <div className="lg:col-span-5 space-y-5">
                {/* Bible Verse of the Day & Hydration Cups */}
                <StitchCard className="space-y-4">
                  <BibleVerseCard
                    key={selectedDate}
                    selectedDate={selectedDate}
                    showToast={showToast}
                  />

                  <div className="space-y-2.5 pt-2 border-t border-[var(--c-border)]">
                    <span className="text-xs font-extrabold text-[var(--c-tertiary)] flex items-center gap-1.5">
                      <Droplets className="w-4 h-4 text-[var(--c-water-btn)]" aria-hidden="true" />
                      <span>Water</span>
                    </span>
                    <HydrationGlass
                      cups={hydrationCups}
                      target={hydrationTarget}
                      onChange={handleSetHydration}
                    />
                  </div>
                </StitchCard>

                {/* Compact Optional Focus Timer + Planned vs. Actual (ADR-015, ADR-025 — Today only) */}
                <CompactFocusTimer
                  selectedDate={selectedDate}
                  todayBlocks={data?.todayBlocks ?? []}
                  todayTasks={todayTasks}
                  sessions={data?.focusSessions ?? []}
                  plannedVsActual={data?.plannedVsActual ?? null}
                  onRefreshPlanner={onRefreshPlanner}
                  showToast={showToast}
                />

                {/* Daily Notes & End-of-Day Reflection */}
                <StitchCard className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[var(--c-primary-ink)]" />
                    <h2 className="font-display text-[19px] text-[var(--c-tertiary)]">
                      Daily Notes &amp; End of Day
                    </h2>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[12px] font-bold text-[var(--c-muted)]">
                      Scratchpad notes
                    </span>
                    <textarea
                      rows={2}
                      value={dailyNotes}
                      onChange={(e) => setDailyNotes(e.target.value)}
                      placeholder="Quick reminders or study notes..."
                      className="w-full chest-input px-3 py-2 text-xs resize-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[12px] font-bold text-[var(--c-muted)]">Today’s Win</span>
                    <input
                      type="text"
                      value={eodWin}
                      onChange={(e) => setEodWin(e.target.value)}
                      placeholder="One thing you’re glad you finished"
                      className="w-full chest-input px-3 py-2 text-xs"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[12px] font-bold text-[var(--c-muted)]">Gratitude</span>
                    <input
                      type="text"
                      value={eodGratitude}
                      onChange={(e) => setEodGratitude(e.target.value)}
                      placeholder="A small moment you appreciated today"
                      className="w-full chest-input px-3 py-2 text-xs"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[12px] font-bold text-[var(--c-muted)]">
                      Tomorrow’s #1 Plan
                    </span>
                    <input
                      type="text"
                      value={eodTomorrowPlan}
                      onChange={(e) => setEodTomorrowPlan(e.target.value)}
                      placeholder="First thing to start tomorrow calmly"
                      className="w-full chest-input px-3 py-2 text-xs"
                    />
                  </label>

                  <StitchButton
                    size="sm"
                    disabled={savingDailyPlan}
                    onClick={() => void handleSaveReflection()}
                  >
                    {savingDailyPlan ? 'Saving...' : 'Save Daily Reflection'}
                  </StitchButton>
                </StitchCard>
              </div>
            </div>

            {/* Chesty: progress on the day's tasks (ADR-046) */}
            <StitchCard className="space-y-3">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--c-border)] pb-2.5">
                <div>
                  <h2 className="font-display text-[19px] text-[var(--c-tertiary)]">
                    Daily Companion
                  </h2>
                  <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                    Chesty cheers you on as you finish the day&rsquo;s tasks
                  </p>
                </div>
                <span className="shrink-0 whitespace-nowrap text-[12px] font-extrabold text-[var(--c-muted)] tabular-numbers">
                  State {dayProgress.mascotState} of 5
                </span>
              </div>
              <ChecklistMascot progress={dayProgress} size="lg" showProgressBar={true} />
            </StitchCard>
          </div>
        )}

        {/* SUB-TAB 2: CALENDAR (Weekly Grid, Monthly Grid, Quiet Finance Markers, 4 Priority Buckets, Queues & Projects) */}
        {activeSubTab === 'calendar' && (
          <div className="space-y-6">
            {/* Calendar Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 rounded-[12px] bg-[var(--c-card)] border border-[var(--c-border)] p-1">
                <button
                  type="button"
                  onClick={() => setCalendarMode('week')}
                  className={cn(
                    'px-3.5 py-1.5 rounded-[9px] text-xs font-extrabold cursor-pointer',
                    calendarMode === 'week'
                      ? 'bg-[var(--c-primary-btn)] text-white'
                      : 'text-[var(--c-muted)]'
                  )}
                >
                  Week Grid
                </button>
                <button
                  type="button"
                  onClick={() => setCalendarMode('month')}
                  className={cn(
                    'px-3.5 py-1.5 rounded-[9px] text-xs font-extrabold cursor-pointer',
                    calendarMode === 'month'
                      ? 'bg-[var(--c-primary-btn)] text-white'
                      : 'text-[var(--c-muted)]'
                  )}
                >
                  Month Calendar
                </button>
              </div>

              {/* Quiet Cross-Space Finance Markers Toggle (ADR-022) + Lightweight .ics Timetable Import */}
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-2 rounded-[12px] bg-[var(--c-card)] border border-[var(--c-border)] px-3 py-2 text-xs font-bold text-[var(--c-tertiary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showFinanceOnCalendar}
                    onChange={(e) => onToggleFinanceOnCalendar(e.target.checked)}
                    className="accent-[var(--c-secondary)]"
                  />
                  <Wallet className="w-3.5 h-3.5 text-[var(--c-secondary-ink)]" />
                  <span>Show Debt &amp; Savings deadlines</span>
                </label>

                <StitchButton
                  type="button"
                  size="sm"
                  variant={googleConnected ? 'outlined' : 'secondary'}
                  aria-expanded={googlePanelOpen}
                  onClick={() => setGooglePanelOpen((open) => !open)}
                >
                  <CalendarDays className="w-3.5 h-3.5" />
                  <span>{googleConnected ? 'Google Calendar ✓' : 'Connect Google Calendar'}</span>
                </StitchButton>

                <input
                  ref={icsInputRef}
                  type="file"
                  accept=".ics,text/calendar"
                  onChange={handleIcsFileSelected}
                  className="hidden"
                  aria-label="Import .ics calendar file"
                />
                <StitchButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={icsBusy}
                  onClick={() => icsInputRef.current?.click()}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{icsBusy ? 'Reading .ics...' : 'Import .ics Timetable'}</span>
                </StitchButton>
              </div>
            </div>

            {googlePanelOpen && (
              <GoogleCalendarCard
                status={data?.googleCalendar}
                onChanged={onRefreshPlanner}
                onClose={() => setGooglePanelOpen(false)}
                showToast={showToast}
              />
            )}

            {/* .ics Calendar Import Preview & Confirmation Card (ADR-022) */}
            {icsError && (
              <div className="rounded-[14px] bg-[var(--c-alert-soft)] border border-[var(--c-alert)]/30 px-4 py-2.5 text-xs font-bold text-[var(--c-alert)] flex items-center justify-between gap-2">
                <span>{icsError}</span>
                <button
                  type="button"
                  onClick={() => setIcsError(null)}
                  aria-label="Dismiss calendar import error"
                  className="p-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {icsPreviewEvents.length > 0 && (
              <StitchCard tone="secondarySoft" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-[var(--c-secondary-ink)]">
                      Confirm .ics Import ({icsSelectedUids.size} of {icsPreviewEvents.length}{' '}
                      selected)
                    </p>
                    <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                      Review your classes or events before adding them as Time Blocks. Duplicates
                      are skipped automatically.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StitchButton
                      type="button"
                      size="sm"
                      disabled={icsBusy || icsSelectedUids.size === 0}
                      onClick={() => void handleConfirmIcsImport()}
                    >
                      {icsBusy ? 'Importing...' : `Add ${icsSelectedUids.size} to Calendar`}
                    </StitchButton>
                    <StitchButton
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setIcsRawText(null);
                        setIcsPreviewEvents([]);
                        setIcsSelectedUids(new Set());
                      }}
                    >
                      Cancel
                    </StitchButton>
                  </div>
                </div>

                {icsWarnings.length > 0 && (
                  <p className="text-[12px] font-bold text-[var(--c-primary-ink)]">
                    {icsWarnings.join(' ')}
                  </p>
                )}

                <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                  {icsPreviewEvents.map((ev) => {
                    const checked = icsSelectedUids.has(ev.externalIcsUid);
                    return (
                      <li key={ev.externalIcsUid}>
                        <label className="flex items-start gap-2 rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-2.5 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleIcsUid(ev.externalIcsUid)}
                            className="mt-0.5 accent-[var(--c-secondary)]"
                          />
                          <div className="min-w-0">
                            <p className="font-extrabold text-[var(--c-tertiary)] truncate">
                              {ev.title}
                            </p>
                            <p className="text-[12px] font-bold text-[var(--c-muted)] tabular-numbers">
                              {ev.planDate} · {formatMinuteOfDay(ev.startMinute)}–
                              {formatMinuteOfDay(ev.endMinute)}
                            </p>
                          </div>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </StitchCard>
            )}

            {/* Week / month navigation */}
            {(() => {
              const today = getManilaDateString();
              const isWeek = calendarMode === 'week';
              const label = isWeek
                ? `${formatUtcDate(weekDates[0], { month: 'short', day: 'numeric' })} – ${formatUtcDate(
                    weekDates[6],
                    { month: 'short', day: 'numeric', year: 'numeric' }
                  )}`
                : formatUtcDate(selectedDate, { month: 'long', year: 'numeric' });
              const step = (dir: -1 | 1) =>
                onSelectDate(
                  isWeek ? addCalendarDays(selectedDate, dir * 7) : shiftMonth(selectedDate, dir)
                );
              const showingToday = isWeek
                ? weekDates.includes(today)
                : selectedDate.slice(0, 7) === today.slice(0, 7);
              return (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => step(-1)}
                      aria-label={isWeek ? 'Previous week' : 'Previous month'}
                      className="h-9 w-9 inline-flex items-center justify-center rounded-full border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => step(1)}
                      aria-label={isWeek ? 'Next week' : 'Next month'}
                      className="h-9 w-9 inline-flex items-center justify-center rounded-full border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <h2
                      className="ml-1.5 font-display text-[21px] text-[var(--c-tertiary)]"
                      aria-live="polite"
                    >
                      {label}
                    </h2>
                  </div>
                  {!showingToday && (
                    <StitchButton size="sm" variant="outlined" onClick={() => onSelectDate(today)}>
                      Today
                    </StitchButton>
                  )}
                </div>
              );
            })()}

            {/* Weekly or Monthly Calendar View */}
            {calendarMode === 'week' ? (
              <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5">
                {weekDates.map((d, idx) => {
                  const isSunday = idx === 6;
                  const dayBlocks = (data?.weekBlocks ?? []).filter((b) => b.planDate === d);
                  const dayTasks = (data?.tasks ?? []).filter(
                    (t) => t.scheduledDate === d && t.status !== 'done'
                  );
                  const dayMarkers = financeMarkers.filter((m) => m.date === d);
                  const dayGoogle = googleEvents.filter((e) => e.date === d);
                  const isSelected = d === selectedDate;

                  return (
                    <StitchCard
                      key={d}
                      tone={isSunday ? 'primarySoft' : 'default'}
                      className={cn(
                        'p-3 space-y-2 cursor-pointer',
                        isSelected ? 'ring-2 ring-[var(--c-primary-btn)]' : ''
                      )}
                      onClick={() => onSelectDate(d)}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] font-extrabold text-[var(--c-muted)]">
                          {WEEKDAY_NAMES[idx]}
                        </span>
                        <span className="text-sm font-extrabold tabular-numbers text-[var(--c-tertiary)]">
                          {Number(d.slice(8, 10))}
                        </span>
                      </div>
                      {isSunday && (
                        <span className="inline-block text-[12px] font-extrabold px-2 py-0.5 rounded-full bg-[var(--c-primary-btn)] text-white">
                          Reset Day
                        </span>
                      )}

                      <div className="space-y-1.5">
                        {dayBlocks.map((b) => (
                          <div
                            key={b.id}
                            className="rounded-[9px] px-2 py-1 text-[12px] font-bold bg-[var(--c-card-pure)] border-l-4 truncate"
                            style={{ borderLeftColor: b.color }}
                          >
                            {formatMinuteOfDay(b.startMinute)} · {b.title}
                          </div>
                        ))}

                        {dayTasks.map((t) => (
                          <div
                            key={t.id}
                            className="rounded-[9px] px-2 py-1 text-[12px] font-bold bg-[var(--c-card-pure)] border border-[var(--c-border)] truncate text-[var(--c-tertiary)]"
                          >
                            • {t.title}
                          </div>
                        ))}

                        {dayMarkers.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onJumpToFinances(
                                m.targetSubTab === 'savings' ? 'savings' : 'debt-wallet'
                              );
                            }}
                            className="w-full text-left rounded-[9px] px-2 py-1 text-[12px] font-extrabold bg-[var(--c-secondary-soft)] text-[var(--c-secondary-ink)] hover:opacity-90 cursor-pointer truncate"
                          >
                            ₱ {m.title} ({formatPHP(m.amountCentavos, { discrete: discreteMode })})
                          </button>
                        ))}

                        {dayGoogle.map((e) => (
                          <div
                            key={e.id}
                            title={`${e.title}${e.location ? ` · ${e.location}` : ''} (${e.calendarName ?? 'Google Calendar'})`}
                            className="rounded-[9px] px-2 py-1 text-[12px] font-bold bg-[var(--c-card-pure)] border border-dashed border-[var(--c-secondary)]/60 text-[var(--c-tertiary)] truncate"
                            style={{ borderLeft: `3px solid ${googleColor(e)}` }}
                          >
                            <span className="mr-1">
                              <GoogleEventMark event={e} />
                            </span>
                            {e.allDay ? e.title : `${googleEventTime(e)} · ${e.title}`}
                          </div>
                        ))}

                        {dayBlocks.length === 0 &&
                          dayTasks.length === 0 &&
                          dayMarkers.length === 0 &&
                          dayGoogle.length === 0 && (
                            <p className="text-[12px] font-semibold text-[var(--c-muted)] italic">
                              Open day
                            </p>
                          )}
                      </div>
                    </StitchCard>
                  );
                })}
              </div>
            ) : (
              <StitchCard className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-[19px] text-[var(--c-tertiary)]">Month View</h2>
                  <span className="text-xs font-bold text-[var(--c-muted)]">
                    Click any day to open it in Today
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1.5 text-center text-[12px] font-extrabold text-[var(--c-muted)]">
                  {WEEKDAY_NAMES.map((w) => (
                    <div key={w}>{w}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {monthGrid.cells.map((cell, idx) => {
                    if (!cell.date) {
                      return (
                        <div
                          key={`empty-${idx}`}
                          className="min-h-[70px] rounded-[12px] bg-[var(--c-soft)]/40"
                        />
                      );
                    }
                    const date = cell.date;
                    const countTasks = (data?.tasks ?? []).filter(
                      (t) => t.scheduledDate === date && t.status !== 'done'
                    ).length;
                    const dayMarkers = financeMarkers.filter((m) => m.date === date);
                    const dayGoogle = googleEvents
                      .filter((e) => e.date === date)
                      .sort((a, b) => Number(b.allDay) - Number(a.allDay));
                    const dayBlocksInMonth = (data?.monthBlocks ?? data?.weekBlocks ?? [])
                      .filter((b) => b.planDate === date)
                      .sort((a, b) => a.startMinute - b.startMinute);
                    // One list, activities first, so month and week show the same things.
                    const monthItems = [
                      ...dayBlocksInMonth.map((b) => ({
                        key: `b-${b.id}`,
                        title: `${formatMinuteOfDay(b.startMinute)} · ${b.title}`,
                        tooltip: `${formatMinuteOfDay(b.startMinute)}–${formatMinuteOfDay(b.endMinute)} · ${b.title}`,
                        block: b,
                        event: null as (typeof dayGoogle)[number] | null,
                      })),
                      ...dayGoogle.map((e) => ({
                        key: `g-${e.id}`,
                        title: e.title,
                        tooltip: `${e.title} (${e.calendarName ?? 'Google Calendar'})`,
                        block: null,
                        event: e,
                      })),
                    ];
                    const shownItems = monthItems.slice(0, 3);
                    const hiddenCount = monthItems.length - shownItems.length;

                    return (
                      <button
                        key={date}
                        type="button"
                        onClick={() => {
                          onSelectDate(date);
                          onSubTabChange('today');
                        }}
                        className={cn(
                          'min-h-[72px] rounded-[12px] p-2 text-left border transition-colors cursor-pointer flex flex-col justify-between',
                          date === selectedDate
                            ? 'bg-[var(--c-primary-soft)] border-[var(--c-primary-btn)]'
                            : cell.isSunday
                              ? 'bg-[var(--c-primary-soft)]/40 border-[var(--c-border)]'
                              : 'bg-[var(--c-card-pure)] border-[var(--c-border)] hover:bg-[var(--c-soft)]'
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold tabular-numbers text-[var(--c-tertiary)]">
                            {cell.dayNum}
                          </span>
                          {cell.isSunday && (
                            <span className="text-[8px] font-extrabold text-[var(--c-primary-ink)]">
                              Reset
                            </span>
                          )}
                        </div>
                        <div className="space-y-0.5">
                          {countTasks > 0 && (
                            <span className="block text-[12px] font-extrabold text-[var(--c-primary-ink)]">
                              {countTasks} task{countTasks === 1 ? '' : 's'}
                            </span>
                          )}
                          {shownItems.map((item) => (
                            <span
                              key={item.key}
                              title={item.tooltip}
                              className="flex items-center gap-1 text-[12px] font-bold text-[var(--c-tertiary)] min-w-0"
                            >
                              {item.event ? (
                                <GoogleEventMark event={item.event} />
                              ) : (
                                <span
                                  aria-hidden="true"
                                  className="w-0.5 h-3 rounded-full shrink-0"
                                  style={{
                                    backgroundColor: item.block?.color ?? 'var(--c-primary)',
                                  }}
                                />
                              )}
                              <span className="truncate">{item.title}</span>
                            </span>
                          ))}
                          {hiddenCount > 0 && (
                            <span className="block text-[12px] font-extrabold text-[var(--c-muted)]">
                              +{hiddenCount} more
                            </span>
                          )}
                          {dayMarkers.length > 0 && (
                            <span className="block text-[12px] font-extrabold text-[var(--c-secondary-ink)] truncate">
                              ₱ {dayMarkers[0].title}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </StitchCard>
            )}

            {/* Smart Queues (Today / Yesterday / Overdue / Inbox) + 4 Priority Buckets */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Smart Queues */}
              <StitchCard className="lg:col-span-5 space-y-4">
                <h2 className="font-display text-[19px] text-[var(--c-tertiary)]">
                  Smart Task Queues
                </h2>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['today', 'Today'],
                      ['yesterday', 'Yesterday'],
                      ['overdue', 'Overdue'],
                      ['inbox', 'Inbox'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveQueue(key)}
                      className={cn(
                        'px-2.5 py-2 rounded-[10px] text-[12px] font-extrabold border cursor-pointer whitespace-nowrap text-center transition-colors',
                        activeQueue === key
                          ? 'bg-[var(--c-primary-btn)] text-white border-transparent'
                          : 'bg-[var(--c-card-pure)] text-[var(--c-muted)] border-[var(--c-border)] hover:text-[var(--c-tertiary)]'
                      )}
                    >
                      {label} ({data?.queues?.[key]?.length ?? 0})
                    </button>
                  ))}
                </div>

                {queueTasks.length === 0 ? (
                  <p className="text-xs font-semibold text-[var(--c-muted)] py-3 text-center">
                    Nothing waiting in {activeQueue}.
                  </p>
                ) : (
                  <ul className="space-y-2 max-h-64 overflow-y-auto">
                    {queueTasks.map((task) => (
                      <li
                        key={task.id}
                        className="rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => void handleToggleTask(task.id, task.status)}
                          className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                        >
                          <Circle className="w-3.5 h-3.5 text-[var(--c-muted)] shrink-0" />
                          <span className="font-bold text-[var(--c-tertiary)] truncate">
                            {task.title}
                          </span>
                        </button>
                        {activeQueue !== 'today' && (
                          <button
                            type="button"
                            onClick={() =>
                              void updatePlannerTask(task.id, {
                                scheduledDate: selectedDate,
                              }).then(onRefreshPlanner)
                            }
                            className="text-[12px] font-extrabold text-[var(--c-primary-ink)] hover:underline shrink-0 cursor-pointer"
                          >
                            Move to Today
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </StitchCard>

              {/* 4 Color-Coded Priority Levels */}
              <StitchCard className="lg:col-span-7 space-y-4">
                <h2 className="font-display text-[19px] text-[var(--c-tertiary)]">
                  4 Priority Levels
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {PRIORITY_ORDER.map((priority) => {
                    const meta = PRIORITY_META[priority];
                    const items = data?.priorityBuckets?.[priority] ?? [];
                    return (
                      <div
                        key={priority}
                        className="rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className="text-[12px] font-extrabold px-2.5 py-0.5 rounded-full"
                            style={{ backgroundColor: meta.softBg, color: meta.inkColor }}
                          >
                            {meta.label}
                          </span>
                          <span className="text-xs font-extrabold tabular-numbers text-[var(--c-muted)]">
                            {items.length}
                          </span>
                        </div>
                        {items.length === 0 ? (
                          <p className="text-[12px] font-semibold text-[var(--c-muted)]">Clear</p>
                        ) : (
                          <ul className="space-y-1">
                            {items.slice(0, 4).map((t) => (
                              <li
                                key={t.id}
                                className="text-xs font-bold text-[var(--c-tertiary)] truncate"
                              >
                                • {t.title}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              </StitchCard>
            </div>

            {/* Projects: short pushes with tasks and a deadline, each serving a goal (ADR-063) */}
            <StitchCard className="space-y-4">
              <div className="flex items-center gap-2.5">
                <StitchMedallion tone="secondary" size="sm">
                  <FolderKanban className="w-4 h-4" />
                </StitchMedallion>
                <div>
                  <h2 className="font-display text-[19px] text-[var(--c-tertiary)]">
                    Projects
                  </h2>
                  <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                    Short pushes with tasks and a deadline. Pick the goal each one serves.
                  </p>
                </div>
              </div>

              <form onSubmit={handleAddProject} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={projectTitle}
                  onChange={(e) => setProjectTitle(e.target.value)}
                  placeholder="New project name (e.g., Thesis Chapter 2)"
                  aria-label="New project name"
                  className="sm:col-span-4 chest-input px-3.5 py-2 text-xs"
                />
                <select
                  value={projectGoalId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setProjectGoalId(id);
                    const goal = goalOptions.find((g) => g.id === id);
                    if (goal) setProjectArea(goal.lifeArea);
                  }}
                  aria-label="Goal this project serves"
                  className="sm:col-span-3 chest-input px-3 py-2 text-xs"
                >
                  <option value="">No goal</option>
                  {goalOptions.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </select>
                <select
                  value={projectArea}
                  onChange={(e) => setProjectArea(e.target.value as LifeArea)}
                  aria-label="Project life area"
                  className="sm:col-span-1 chest-input px-2 py-2 text-xs"
                >
                  {Object.entries(LIFE_AREA_META).map(([key, meta]) => (
                    <option key={key} value={key}>
                      {meta.label}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={projectTargetDate}
                  onChange={(e) => setProjectTargetDate(e.target.value)}
                  aria-label="Target date"
                  className="sm:col-span-2 chest-input px-2.5 py-2 text-xs"
                />
                <StitchButton
                  type="submit"
                  size="sm"
                  disabled={addingProject || !projectTitle.trim()}
                  className="sm:col-span-2"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Project</span>
                </StitchButton>
              </form>

              {(data?.projects ?? []).length === 0 ? (
                <p className="text-xs font-semibold text-[var(--c-muted)] text-center py-2">
                  No active projects yet. Create one above to group related tasks!
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(data?.projects ?? []).map((proj) => (
                    <div
                      key={proj.id}
                      className="rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span
                            className="inline-block text-[12px] font-extrabold px-2 py-0.5 rounded-full text-white"
                            style={{ backgroundColor: inkSafeFill(proj.color) }}
                          >
                            {LIFE_AREA_META[proj.lifeArea]?.label || proj.lifeArea}
                          </span>
                          <h3 className="text-sm font-extrabold text-[var(--c-tertiary)] mt-1.5">
                            {proj.title}
                          </h3>
                        </div>
                        <ConfirmDeleteButton
                          itemLabel={`project: ${proj.title}`}
                          onConfirm={() => void deletePlannerProject(proj.id).then(onRefreshPlanner)}
                        />
                      </div>

                      <label className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--c-muted)]">
                        <Target className="w-3.5 h-3.5 shrink-0" aria-hidden />
                        <span className="sr-only">Goal for {proj.title}</span>
                        <select
                          value={proj.goalId ?? ''}
                          onChange={(e) =>
                            void setPlannerProjectGoal(proj.id, e.target.value || null)
                              .then(onRefreshPlanner)
                              .catch((err: unknown) =>
                                showToast?.(
                                  err instanceof Error ? err.message : 'Could not link the goal.'
                                )
                              )
                          }
                          className="min-w-0 flex-1 bg-transparent truncate cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)] rounded-[6px]"
                        >
                          <option value="">No goal</option>
                          {goalOptions.map((g) => (
                            <option key={g.id} value={g.id}>
                              For: {g.title}
                            </option>
                          ))}
                        </select>
                      </label>

                      <StitchProgressTrack
                        value={proj.progress.percent}
                        tone="secondary"
                        label={`${proj.title} progress`}
                      />

                      <div className="flex items-center justify-between text-[12px] font-bold text-[var(--c-muted)] tabular-numbers">
                        <span>
                          {proj.progress.doneTasks}/{proj.progress.totalTasks} done
                        </span>
                        <span>
                          {proj.progress.daysLeft != null
                            ? proj.progress.daysLeft >= 0
                              ? `${proj.progress.daysLeft}d left`
                              : `${Math.abs(proj.progress.daysLeft)}d past`
                            : 'Flexible date'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </StitchCard>
          </div>
        )}

        {/* SUB-TAB 3: HABITS (12-Month Grid, Growing Habit Tree, Daily Forest, W/M/Y & Yearly) */}
        {activeSubTab === 'habits' && (
          <HabitsSubView
            year={habitsYear}
            month={habitsMonth}
            treeIconPack={treeIconPack}
            onChangeYearMonth={onChangeHabitsYearMonth}
            monthlyData={habitsData}
            yearlyData={yearlyHabitsData}
            loadingYearly={loadingYearlyHabits}
            onLoadYearly={onLoadYearlyHabits}
            onRefresh={onRefreshHabits}
            showToast={showToast}
          />
        )}

        {/* SUB-TAB 4: GOALS (6 Areas of Life Compass, Goals & Sub-Goals, Word of the Year) */}
        {activeSubTab === 'learning' && <LearningView showToast={showToast} />}

        {activeSubTab === 'meals' && (
          <MealsView
            selectedDate={selectedDate}
            expenses={expenses ?? []}
            discreteMode={discreteMode}
            onLogGroceries={
              onLogGroceries ??
              (async () => {
                showToast?.('Logging groceries is not available here.');
              })
            }
            accounts={accounts ?? []}
            onLogReceipt={onLogReceipt}
            showToast={showToast}
          />
        )}

        {activeSubTab === 'goals' && (
          <GoalsSubView
            year={goalsYear}
            onChangeYear={onChangeGoalsYear}
            data={compassData}
            projects={data?.projects ?? []}
            onRefresh={onRefreshCompass}
            showToast={showToast}
          />
        )}
      </StitchTabPanel>
    </div>
  );
};
