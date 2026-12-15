/**
 * One answer, many places (ADR-034). Rules that keep the daily check-in in step with the
 * Overview energy picker, the Planner Top 3 and the Planner End-of-Day win. Zero I/O.
 */

import type { CheckinPriority, EnergyLevel, PlannerTask } from './types.ts';

// -----------------------------------------------------------------------------
// Energy: check-in 1–5 <-> Overview Rest / 30% / 50% / 100%
// -----------------------------------------------------------------------------

export function energyNumberToLevel(n: number): EnergyLevel {
  if (n <= 1) return 'rest';
  if (n === 2) return '30';
  if (n === 3) return '50';
  return '100';
}

const LEVEL_TO_NUMBER: Record<EnergyLevel, number> = { rest: 1, '30': 2, '50': 3, '100': 4 };

/**
 * The check-in energy to show. Every check-in save also writes the Overview level, so the
 * Overview level is always the newest answer; the 1–5 value is kept when it agrees with it.
 */
export function resolveCheckinEnergy(
  checkinEnergy: number | null,
  overviewLevel: EnergyLevel | null | undefined
): number | null {
  if (!overviewLevel) return checkinEnergy;
  if (checkinEnergy != null && energyNumberToLevel(checkinEnergy) === overviewLevel) {
    return checkinEnergy;
  }
  return LEVEL_TO_NUMBER[overviewLevel];
}

// -----------------------------------------------------------------------------
// Top 3: check-in priorities <-> Planner tasks starred Top 3 for that day
// -----------------------------------------------------------------------------

export interface Top3Item {
  id: string;
  title: string;
  done: boolean;
}

const MAX_TOP3 = 3;
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** The day's Planner Top 3: starred tasks scheduled for that date, in Planner order. */
export function top3ForDate(tasks: readonly PlannerTask[], date: string): Top3Item[] {
  return tasks
    .filter((t) => t.isTopThree && t.scheduledDate === date)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
    .slice(0, MAX_TOP3)
    .map((t) => ({ id: t.id, title: t.title, done: t.status === 'done' }));
}

/** What the check-in shows: the Planner Top 3 when there is one, else what was typed. */
export function resolvePriorities(
  saved: readonly CheckinPriority[],
  top3: readonly Top3Item[]
): CheckinPriority[] {
  if (top3.length === 0) return saved.map((p) => ({ ...p }));
  return top3.map((t) => ({ text: t.title, done: t.done }));
}

export interface Top3SyncPlan {
  create: Array<{ title: string; done: boolean }>;
  update: Array<{ id: string; done: boolean }>;
  /** Tasks that were Top 3 but are no longer in the check-in list. Unstarred, never deleted. */
  unstar: string[];
}

/** How to change Planner tasks so the day's Top 3 matches the check-in priorities. */
export function planTop3Sync(
  priorities: readonly CheckinPriority[],
  top3: readonly Top3Item[]
): Top3SyncPlan {
  const plan: Top3SyncPlan = { create: [], update: [], unstar: [] };
  const remaining = [...top3];
  for (const p of priorities.slice(0, MAX_TOP3)) {
    const title = p.text.trim();
    if (!title) continue;
    const idx = remaining.findIndex((t) => norm(t.title) === norm(title));
    if (idx === -1) {
      plan.create.push({ title, done: p.done });
      continue;
    }
    const [match] = remaining.splice(idx, 1);
    if (match.done !== p.done) plan.update.push({ id: match.id, done: p.done });
  }
  plan.unstar = remaining.map((t) => t.id);
  return plan;
}

// -----------------------------------------------------------------------------
// Evening: check-in "One good thing" <-> Planner End-of-Day win
// -----------------------------------------------------------------------------

/**
 * Copy the check-in's good thing into the End-of-Day win unless the win holds something
 * else the user wrote in Planner (anything other than the previous good thing).
 */
export function shouldCopyPositiveToWin(
  nextPositive: string,
  previousPositive: string,
  currentWin: string
): boolean {
  const next = nextPositive.trim();
  if (!next) return false;
  const win = currentWin.trim();
  return win === '' || win === previousPositive.trim();
}

/** The good thing to show: what was saved, or the Planner win when nothing was typed yet. */
export function resolvePositive(savedPositive: string, eodWin: string): string {
  return savedPositive.trim() ? savedPositive : eodWin.trim();
}
