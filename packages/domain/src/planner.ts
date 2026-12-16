/**
 * Pure Planner, Smart Queues, Priority Buckets, Time Blocks, Quiet Finance Markers,
 * and Sunday Reset Unaccomplished Snapshot calculators (R-38, R-39, ADR-014, ADR-022).
 * Zero network, zero storage, zero browser APIs.
 */

import { addCalendarDays, diffCalendarDays, getManilaWeekBounds } from './dates';

export type TaskPriority = 'very_high' | 'high' | 'medium' | 'low';
export type TaskStatus = 'not_started' | 'in_progress' | 'done';
export type LifeArea = 'finances' | 'career' | 'growth' | 'health' | 'relationships' | 'home';
export type UnaccomplishedDisposition = 'moved_next_week' | 'inbox' | 'archived';

export interface DomainTask {
  id: string;
  projectId?: string | null;
  title: string;
  category: string;
  priority: TaskPriority;
  status: TaskStatus;
  wasStartedBefore?: boolean;
  isTopThree: boolean;
  scheduledDate?: string | null; // YYYY-MM-DD or null (Inbox)
  dueDate?: string | null;
  estimatedMinutes?: number | null;
  completedAt?: string | null;
  deferredFromWeek?: string | null;
  sortOrder: number;
}

export interface DomainTimeBlock {
  id: string;
  planDate: string;
  taskId?: string | null;
  title: string;
  lifeArea?: LifeArea | null;
  priority: TaskPriority;
  startMinute: number;
  endMinute: number;
  color: string;
  source: 'manual' | 'ics_import' | 'ai_plan';
  isCompleted: boolean;
}

export interface DomainProject {
  id: string;
  title: string;
  lifeArea: LifeArea;
  color: string;
  targetDate?: string | null;
  status: 'active' | 'completed' | 'archived';
}

export interface UnaccomplishedSnapshotEntry {
  taskId: string;
  title: string;
  priority: TaskPriority;
  scheduledDate?: string | null;
  dueDate?: string | null;
  disposition: UnaccomplishedDisposition;
}

export interface QuietCalendarMarker {
  id: string;
  date: string; // YYYY-MM-DD
  kind: 'debt_due' | 'savings_deadline';
  title: string;
  subtitle: string;
  amountCentavos: number;
  targetSpace: 'finances';
  targetSubTab: 'debt' | 'savings';
}

/**
 * `dotColor` is a fixed hex (it is stored on calendar blocks). `softBg` and `inkColor` are theme
 * tokens so priority chips follow the active Stitch theme and Warm Dark Mode at WCAG AA.
 */
export const PRIORITY_META: Record<
  TaskPriority,
  { label: string; shortLabel: string; dotColor: string; softBg: string; inkColor: string }
> = {
  very_high: {
    label: 'Very High',
    shortLabel: 'Urgent',
    dotColor: '#A93829',
    softBg: 'var(--c-alert-soft)',
    inkColor: 'var(--c-alert)',
  },
  high: {
    label: 'High Priority',
    shortLabel: 'High',
    dotColor: '#B85D43',
    softBg: 'var(--c-primary-soft)',
    inkColor: 'var(--c-primary-ink)',
  },
  medium: {
    label: 'Medium',
    shortLabel: 'Medium',
    dotColor: '#2C5E5A',
    softBg: 'var(--c-secondary-soft)',
    inkColor: 'var(--c-secondary-ink)',
  },
  low: {
    label: 'Low / Anytime',
    shortLabel: 'Low',
    dotColor: '#6C5D57',
    softBg: 'var(--c-soft)',
    inkColor: 'var(--c-muted)',
  },
};

export const LIFE_AREA_META: Record<LifeArea, { label: string; color: string }> = {
  finances: { label: 'Finances', color: '#2C5E5A' },
  career: { label: 'Career & Study', color: '#B85D43' },
  growth: { label: 'Growth', color: '#6D8C54' },
  health: { label: 'Health', color: '#C26D1F' },
  relationships: { label: 'Relationships', color: '#C45B76' },
  home: { label: 'Home & Calm', color: '#4A322D' },
};

/** Formats minutes since midnight (`0..1440`) as `"9:00 AM"` or `"2:30 PM"`. */
export function formatMinuteOfDay(minute: number): string {
  const safe = Math.max(0, Math.min(1440, Math.round(minute)));
  if (safe === 1440) return '12:00 AM';
  const h24 = Math.floor(safe / 60);
  const m = safe % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function sortTimeBlocks<T extends Pick<DomainTimeBlock, 'startMinute' | 'endMinute'>>(
  blocks: readonly T[]
): T[] {
  return [...blocks].sort((a, b) => {
    if (a.startMinute !== b.startMinute) return a.startMinute - b.startMinute;
    return a.endMinute - b.endMinute;
  });
}

export function bucketTasksByPriority<T extends Pick<DomainTask, 'priority' | 'status'>>(
  tasks: readonly T[]
): Record<TaskPriority, T[]> {
  const buckets: Record<TaskPriority, T[]> = {
    very_high: [],
    high: [],
    medium: [],
    low: [],
  };
  for (const task of tasks) {
    if (task.status === 'done') continue;
    buckets[task.priority].push(task);
  }
  return buckets;
}

export function categorizeSmartQueues<T extends DomainTask>(
  tasks: readonly T[],
  todayStr: string
): {
  today: T[];
  yesterday: T[];
  overdue: T[];
  inbox: T[];
  upcoming: T[];
  completed: T[];
} {
  const yesterdayStr = addCalendarDays(todayStr, -1);
  const today: T[] = [];
  const yesterday: T[] = [];
  const overdue: T[] = [];
  const inbox: T[] = [];
  const upcoming: T[] = [];
  const completed: T[] = [];

  for (const task of tasks) {
    if (task.status === 'done') {
      completed.push(task);
      continue;
    }

    const effectiveDate = task.scheduledDate || task.dueDate || null;
    if (!effectiveDate) {
      inbox.push(task);
    } else if (effectiveDate === todayStr) {
      today.push(task);
    } else if (effectiveDate === yesterdayStr) {
      yesterday.push(task);
      overdue.push(task);
    } else if (effectiveDate < todayStr) {
      overdue.push(task);
    } else {
      upcoming.push(task);
    }
  }

  return { today, yesterday, overdue, inbox, upcoming, completed };
}

/**
 * Returns tasks scheduled or due in the Monday–Sunday week that are still unaccomplished (R-39).
 * Also includes any older overdue tasks carried into this week so nothing silently vanishes.
 */
export function detectUnaccomplishedWeekTasks<T extends DomainTask>(
  tasks: readonly T[],
  weekStart: string,
  weekEnd: string
): {
  completedInWeek: T[];
  unaccomplishedInWeek: T[];
} {
  const completedInWeek: T[] = [];
  const unaccomplishedInWeek: T[] = [];

  for (const task of tasks) {
    const anchor = task.scheduledDate || task.dueDate;
    const completedDate = task.completedAt ? task.completedAt.slice(0, 10) : null;

    if (task.status === 'done') {
      const doneInWeek =
        (completedDate && completedDate >= weekStart && completedDate <= weekEnd) ||
        (anchor && anchor >= weekStart && anchor <= weekEnd);
      if (doneInWeek) completedInWeek.push(task);
      continue;
    }

    if (anchor && anchor <= weekEnd) {
      unaccomplishedInWeek.push(task);
    }
  }

  return { completedInWeek, unaccomplishedInWeek };
}

/**
 * Builds the immutable Sunday Reset snapshot payload (R-38, R-39, ADR-014).
 * Ensures every unaccomplished item carries an explicit disposition so weekly history stays intact.
 */
export function buildWeeklyReviewSnapshot(input: {
  referenceDate: string;
  completedCount: number;
  unaccomplishedTasks: readonly DomainTask[];
  dispositions: Record<string, UnaccomplishedDisposition>;
  defaultDisposition?: UnaccomplishedDisposition;
}): {
  weekStart: string;
  resetDate: string;
  nextWeekStart: string;
  tasksCompletedCount: number;
  tasksUnaccomplishedCount: number;
  unaccomplishedItems: UnaccomplishedSnapshotEntry[];
} {
  const { weekStart, weekEnd } = getManilaWeekBounds(input.referenceDate);
  const nextWeekStart = addCalendarDays(weekEnd, 1);
  const fallback = input.defaultDisposition ?? 'moved_next_week';

  const unaccomplishedItems: UnaccomplishedSnapshotEntry[] = input.unaccomplishedTasks.map(
    (task) => ({
      taskId: task.id,
      title: task.title,
      priority: task.priority,
      scheduledDate: task.scheduledDate ?? null,
      dueDate: task.dueDate ?? null,
      disposition: input.dispositions[task.id] ?? fallback,
    })
  );

  return {
    weekStart,
    resetDate: weekEnd,
    nextWeekStart,
    tasksCompletedCount: Math.max(0, Math.trunc(input.completedCount)),
    tasksUnaccomplishedCount: unaccomplishedItems.length,
    unaccomplishedItems,
  };
}

export function computeProjectProgress(
  project: DomainProject,
  tasks: readonly DomainTask[],
  todayStr: string
): {
  totalTasks: number;
  doneTasks: number;
  remainingTasks: number;
  percent: number;
  daysLeft: number | null;
} {
  const linked = tasks.filter((t) => t.projectId === project.id);
  const totalTasks = linked.length;
  const doneTasks = linked.filter((t) => t.status === 'done').length;
  const remainingTasks = totalTasks - doneTasks;
  const percent = totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100);
  const daysLeft = project.targetDate ? diffCalendarDays(todayStr, project.targetDate) : null;

  return { totalTasks, doneTasks, remainingTasks, percent, daysLeft };
}

/**
 * Quiet Cross-Space Calendar Markers (ADR-022):
 * Read-only Debt due dates and Savings goal deadlines rendered softly inside Planner -> Calendar
 * when the user enables `show_finance_on_calendar` (no money mutation inside Planner).
 */
export function buildQuietFinanceMarkers(input: {
  debts: ReadonlyArray<{
    id: string;
    title: string;
    dueDate: string;
    remainingCentavos: number;
    status: string;
    isArchived?: boolean;
  }>;
  savingsGoals: ReadonlyArray<{
    id: string;
    title: string;
    deadline: string;
    remainingCentavos: number;
    isCompleted?: boolean;
  }>;
}): QuietCalendarMarker[] {
  const markers: QuietCalendarMarker[] = [];

  for (const debt of input.debts) {
    if (debt.isArchived || debt.status === 'paid' || debt.remainingCentavos <= 0) continue;
    if (!debt.dueDate) continue;
    markers.push({
      id: `debt-${debt.id}`,
      date: debt.dueDate,
      kind: 'debt_due',
      title: `${debt.title} due`,
      subtitle: 'Debt reminder',
      amountCentavos: debt.remainingCentavos,
      targetSpace: 'finances',
      targetSubTab: 'debt',
    });
  }

  for (const goal of input.savingsGoals) {
    if (goal.isCompleted || goal.remainingCentavos <= 0) continue;
    if (!goal.deadline) continue;
    markers.push({
      id: `goal-${goal.id}`,
      date: goal.deadline,
      kind: 'savings_deadline',
      title: `${goal.title} target`,
      subtitle: 'Alkansya deadline',
      amountCentavos: goal.remainingCentavos,
      targetSpace: 'finances',
      targetSubTab: 'savings',
    });
  }

  return markers.sort((a, b) => a.date.localeCompare(b.date));
}
