/**
 * Shared activity categories (ADR-048). One list for tasks, habits and time blocks, so Wrapped
 * can say "Skincare done 234 times". Rows store the category by name; Life areas stay separate
 * (they feed the Life Balance wheel). Zero I/O.
 */
import type { LifeArea } from './types.ts';

/** Theme-token colour pairs (soft background + ink) so chips follow all themes and dark mode. */
export const CATEGORY_COLORS = {
  clay: { bg: 'var(--c-primary-soft)', ink: 'var(--c-primary-ink)' },
  sage: { bg: 'var(--c-secondary-soft)', ink: 'var(--c-secondary-ink)' },
  sky: { bg: 'var(--c-water-soft)', ink: 'var(--c-water-btn)' },
  butter: { bg: 'var(--c-sticky-bg)', ink: 'var(--c-sticky-ink)' },
  stone: { bg: 'var(--c-soft)', ink: 'var(--c-tertiary)' },
} as const;
export type CategoryColor = keyof typeof CATEGORY_COLORS;

export interface ActivityCategory {
  id: string;
  name: string;
  color: CategoryColor;
  lifeArea: LifeArea | null;
  sortOrder: number;
  isArchived: boolean;
}

export const DEFAULT_ACTIVITY_CATEGORIES: ReadonlyArray<{
  name: string;
  color: CategoryColor;
  lifeArea: LifeArea | null;
}> = [
  { name: 'General', color: 'stone', lifeArea: null },
  { name: 'School Activity', color: 'clay', lifeArea: 'career' },
  { name: 'Study', color: 'clay', lifeArea: 'growth' },
  { name: 'Work', color: 'stone', lifeArea: 'career' },
  { name: 'Skincare', color: 'butter', lifeArea: 'health' },
  { name: 'Walk', color: 'sage', lifeArea: 'health' },
  { name: 'Workout', color: 'sage', lifeArea: 'health' },
  { name: 'Reading', color: 'sky', lifeArea: 'growth' },
  { name: 'Church', color: 'butter', lifeArea: 'growth' },
  { name: 'Chores', color: 'stone', lifeArea: 'home' },
  { name: 'Errands', color: 'stone', lifeArea: 'home' },
  { name: 'Self-care', color: 'butter', lifeArea: 'health' },
  { name: 'Family & friends', color: 'sky', lifeArea: 'relationships' },
  { name: 'Money', color: 'sage', lifeArea: 'finances' },
];

export const CATEGORY_NAME_MAX = 40;

/** Trims, collapses spaces, caps length; empty → null. */
export function normalizeCategoryName(raw: string | null | undefined): string | null {
  const s = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, CATEGORY_NAME_MAX);
  return s ? s : null;
}

export function isCategoryColor(v: unknown): v is CategoryColor {
  return typeof v === 'string' && v in CATEGORY_COLORS;
}

export function categoryColorFor(
  name: string | null | undefined,
  categories: ReadonlyArray<Pick<ActivityCategory, 'name' | 'color'>>
): (typeof CATEGORY_COLORS)[CategoryColor] {
  const key = (name ?? '').toLowerCase();
  const found = categories.find((c) => c.name.toLowerCase() === key);
  return CATEGORY_COLORS[found?.color ?? 'stone'];
}

export interface CategoryCountInput {
  tasks: ReadonlyArray<{
    id: string;
    category: string | null;
    status: string;
    completedAt?: string | null;
    scheduledDate?: string | null;
  }>;
  habits: ReadonlyArray<{ id: string; category?: string | null }>;
  habitLogs: ReadonlyArray<{ habitId: string; logDate: string; completed: boolean }>;
  timeBlocks: ReadonlyArray<{
    planDate: string;
    category?: string | null;
    taskId?: string | null;
    isCompleted: boolean;
  }>;
}

/**
 * Completions per category in a date range (inclusive, YYYY-MM-DD). A done time block that is
 * linked to a task counts once (the task); uncategorized items are skipped. Case-insensitive,
 * keyed by the first spelling seen.
 */
export function countCompletionsByCategory(
  input: CategoryCountInput,
  fromDate: string,
  toDate: string
): Array<{ category: string; count: number }> {
  const counts = new Map<string, { category: string; count: number }>();
  const add = (name: string | null | undefined) => {
    const n = normalizeCategoryName(name);
    if (!n) return;
    const key = n.toLowerCase();
    const row = counts.get(key) ?? { category: n, count: 0 };
    row.count += 1;
    counts.set(key, row);
  };
  const inRange = (d: string | null | undefined) => !!d && d >= fromDate && d <= toDate;

  const doneTaskIds = new Set<string>();
  for (const t of input.tasks) {
    if (t.status !== 'done') continue;
    const doneMs = t.completedAt ? Date.parse(t.completedAt) : Number.NaN;
    const day = Number.isFinite(doneMs)
      ? new Date(doneMs + 8 * 60 * 60 * 1000).toISOString().slice(0, 10) // Manila day
      : t.scheduledDate;
    if (!inRange(day)) continue;
    doneTaskIds.add(t.id);
    add(t.category);
  }
  const habitCategory = new Map(input.habits.map((h) => [h.id, h.category ?? null]));
  for (const log of input.habitLogs) {
    if (log.completed && inRange(log.logDate)) add(habitCategory.get(log.habitId));
  }
  for (const b of input.timeBlocks) {
    if (!b.isCompleted || !inRange(b.planDate)) continue;
    if (b.taskId && doneTaskIds.has(b.taskId)) continue;
    add(b.category);
  }
  return [...counts.values()].sort(
    (a, b) => b.count - a.count || a.category.localeCompare(b.category)
  );
}
