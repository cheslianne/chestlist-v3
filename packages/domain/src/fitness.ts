/**
 * Pure fitness streak math (🔥 walking streak on Overview & Energy & Cycle).
 * A day counts when steps reach the daily goal OR any workout (walk, run, hike, ride) was recorded.
 * Today never breaks the streak while it is still in progress: the streak stays alive until the
 * Manila day ends, and simply grows by one once today qualifies.
 */

import type { FitnessStreakSummary, FitnessWeekDay, WalkStreakMilestone } from './types.ts';

import { addCalendarDays } from './dates';

export const DEFAULT_DAILY_STEP_GOAL = 5000;
export const MIN_DAILY_STEP_GOAL = 1000;
export const MAX_DAILY_STEP_GOAL = 50000;
export const FITNESS_HISTORY_DAYS = 400;

/**
 * Chesty Stars for walking streaks (scaled to the existing ledger: check-in 5, habit bloom 10,
 * Sunday Reset 15). Each streak run earns each milestone once; a new run can earn them again.
 */
export const WALK_STREAK_MILESTONES: readonly WalkStreakMilestone[] = [
  { days: 7, stars: 20 },
  { days: 30, stars: 60 },
  { days: 100, stars: 150 },
];

export interface WalkStreakRewardDue extends WalkStreakMilestone {
  dedupeKey: string;
  label: string;
}

/** Milestones the current streak has reached, keyed to the run's start date for idempotency. */
export function dueWalkStreakRewards(streak: FitnessStreakSummary): WalkStreakRewardDue[] {
  if (!streak.currentStreakStartDate) return [];
  return WALK_STREAK_MILESTONES.filter((m) => streak.currentStreak >= m.days).map((m) => ({
    ...m,
    dedupeKey: `walk_streak:${m.days}:${streak.currentStreakStartDate}`,
    label: `${m.days}-day walking streak`,
  }));
}

export function nextWalkStreakMilestone(currentStreak: number): WalkStreakMilestone | null {
  return WALK_STREAK_MILESTONES.find((m) => m.days > currentStreak) ?? null;
}

export interface FitnessDayInput {
  date: string; // YYYY-MM-DD
  steps: number | null;
}

/** `streakAtRisk`: the streak is still alive but today has not qualified yet. */
export type FitnessStreakResult = FitnessStreakSummary;

export function clampDailyStepGoal(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_DAILY_STEP_GOAL;
  const rounded = Math.round(n / 100) * 100;
  return Math.min(MAX_DAILY_STEP_GOAL, Math.max(MIN_DAILY_STEP_GOAL, rounded));
}

export function computeFitnessStreak(input: {
  today: string;
  goalSteps: number;
  days: FitnessDayInput[];
  activityDates: string[];
}): FitnessStreakResult {
  const goalSteps = clampDailyStepGoal(input.goalSteps);

  const stepsByDate = new Map<string, number>();
  for (const day of input.days) {
    if (day.steps == null || day.date > input.today) continue;
    stepsByDate.set(day.date, Math.max(stepsByDate.get(day.date) ?? 0, day.steps));
  }

  const activityCounts = new Map<string, number>();
  for (const date of input.activityDates) {
    if (date > input.today) continue;
    activityCounts.set(date, (activityCounts.get(date) ?? 0) + 1);
  }

  const qualifies = (date: string): boolean =>
    (stepsByDate.get(date) ?? 0) >= goalSteps || (activityCounts.get(date) ?? 0) > 0;

  const todayDone = qualifies(input.today);

  let currentStreak = 0;
  let cursor = todayDone ? input.today : addCalendarDays(input.today, -1);
  let currentStreakStartDate: string | null = null;
  while (qualifies(cursor)) {
    currentStreak += 1;
    currentStreakStartDate = cursor;
    cursor = addCalendarDays(cursor, -1);
  }

  const qualifyingDates = [...new Set([...stepsByDate.keys(), ...activityCounts.keys()])]
    .filter(qualifies)
    .sort();

  let bestStreak = 0;
  let run = 0;
  let previous: string | null = null;
  for (const date of qualifyingDates) {
    run = previous && addCalendarDays(previous, 1) === date ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    previous = date;
  }

  const last7Days: FitnessWeekDay[] = Array.from({ length: 7 }, (_, idx) => {
    const date = addCalendarDays(input.today, idx - 6);
    return {
      date,
      steps: stepsByDate.get(date) ?? null,
      activityCount: activityCounts.get(date) ?? 0,
      done: qualifies(date),
    };
  });

  return {
    goalSteps,
    currentStreak,
    bestStreak: Math.max(bestStreak, currentStreak),
    todaySteps: stepsByDate.get(input.today) ?? null,
    todayDone,
    streakAtRisk: currentStreak > 0 && !todayDone,
    currentStreakStartDate,
    lastActiveDate: qualifyingDates.length > 0 ? qualifyingDates[qualifyingDates.length - 1] : null,
    last7Days,
  };
}
