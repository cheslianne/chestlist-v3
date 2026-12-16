/**
 * One task list (ADR-046). Top 3 and the checklist are the same `tasks` rows:
 * starred tasks are the day's Top 3, the rest follow, and unfinished tasks from
 * earlier days sit in their own Overdue list. Chesty counts the day's list only. Zero I/O.
 */
import { computeChecklistProgress, type CompanionProgress } from './checklist.ts';
import { diffCalendarDays } from './dates.ts';
import type { PlannerTask, TaskPriority } from './types.ts';

export const TOP_THREE_LIMIT = 3;
export const TASK_CATEGORIES = ['General', 'School Activity'] as const;

type TaskLike = Pick<
  PlannerTask,
  | 'id'
  | 'status'
  | 'isTopThree'
  | 'scheduledDate'
  | 'dueDate'
  | 'priority'
  | 'sortOrder'
  | 'createdAt'
>;

const PRIORITY_RANK: Record<TaskPriority, number> = { very_high: 0, high: 1, medium: 2, low: 3 };

/** The day a task belongs to: its scheduled day, else its due date, else none (Inbox). */
export function taskDay(task: Pick<PlannerTask, 'scheduledDate' | 'dueDate'>): string | null {
  return task.scheduledDate ?? task.dueDate ?? null;
}

function byListOrder<T extends TaskLike>(a: T, b: T): number {
  if (a.isTopThree !== b.isTopThree) return a.isTopThree ? -1 : 1;
  const doneA = a.status === 'done';
  const doneB = b.status === 'done';
  if (doneA !== doneB) return doneA ? 1 : -1;
  const p = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (p !== 0) return p;
  return a.createdAt.localeCompare(b.createdAt);
}

export interface SplitTaskList<T> {
  /** Tasks for the chosen day: starred first, then open, then done. */
  day: T[];
  /** Unfinished tasks from days before `today`, newest day first. */
  overdue: T[];
}

/**
 * Splits tasks into the chosen day's list and the Overdue list.
 * `today` is the real current date (Manila); overdue never depends on the day being viewed.
 */
export function splitTaskList<T extends TaskLike>(
  tasks: readonly T[],
  selectedDate: string,
  today: string
): SplitTaskList<T> {
  const day = tasks.filter((t) => taskDay(t) === selectedDate).sort(byListOrder);
  const dayIds = new Set(day.map((t) => t.id));
  const overdue = tasks
    .filter((t) => {
      const d = taskDay(t);
      return !dayIds.has(t.id) && t.status !== 'done' && d !== null && d < today;
    })
    .sort((a, b) => {
      const byDay = (taskDay(b) ?? '').localeCompare(taskDay(a) ?? '');
      return byDay !== 0 ? byDay : byListOrder(a, b);
    });
  return { day, overdue };
}

/** Chesty's progress for the day's list. */
export function dayTaskProgress(
  dayTasks: readonly Pick<PlannerTask, 'status'>[]
): CompanionProgress {
  return computeChecklistProgress(dayTasks.map((t) => ({ completed: t.status === 'done' })));
}

/** Whether a task can be starred: at most 3 stars on the same day. Unstarring is always allowed. */
export function canStarTask(
  tasks: readonly TaskLike[],
  task: Pick<PlannerTask, 'id' | 'isTopThree' | 'scheduledDate' | 'dueDate'>
): boolean {
  if (task.isTopThree) return true;
  const day = taskDay(task);
  const starred = tasks.filter(
    (t) => t.id !== task.id && t.isTopThree && taskDay(t) === day
  ).length;
  return starred < TOP_THREE_LIMIT;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Dec 15 · 1 day ago" for the Overdue list. */
export function overdueLabel(day: string, today: string): string {
  const [, m, d] = day.split('-').map(Number);
  const ago = diffCalendarDays(day, today);
  return `${MONTHS[(m || 1) - 1]} ${d} · ${ago} day${ago === 1 ? '' : 's'} ago`;
}
