/**
 * Pure fitness streak math (🔥 walking streak on Overview & Energy & Cycle).
 * A day counts when steps reach the daily goal OR any workout (walk, run, hike, ride) was recorded.
 * Today never breaks the streak while it is still in progress: the streak stays alive until the
 * Manila day ends, and simply grows by one once today qualifies.
 */

import type { FitnessStreakSummary, FitnessWeekDay } from '../types';

import { addCalendarDays } from './dates';

export const DEFAULT_DAILY_STEP_GOAL = 5000;
export const MIN_DAILY_STEP_GOAL = 1000;
export const MAX_DAILY_STEP_GOAL = 50000;
export const FITNESS_HISTORY_DAYS = 400;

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
  while (qualifies(cursor)) {
    currentStreak += 1;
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
    lastActiveDate: qualifyingDates.length > 0 ? qualifyingDates[qualifyingDates.length - 1] : null,
    last7Days,
  };
}
