import { diffCalendarDays } from './dates.ts';

/**
 * Pure Alkansya savings pace & progress math (R-12 to R-16).
 * Pace is always dynamically computed — never hardcoded.
 */

export interface SavingsProgressMetrics {
  savedCentavos: number;
  remainingCentavos: number;
  percentage: number;
  daysLeft: number;
  totalDays: number;
  daysElapsed: number;
  requiredPerDayCentavos: number;
  requiredPerWeekCentavos: number;
  isOffPace: boolean;
  isDeadlinePassed: boolean;
  isReached: boolean;
}

export function computeSavingsProgress(params: {
  targetCentavos: number;
  savedCentavos: number;
  startDate: string;
  deadline: string;
  todayDate: string;
}): SavingsProgressMetrics {
  const target = Math.max(1, Math.trunc(params.targetCentavos));
  const saved = Math.max(0, Math.trunc(params.savedCentavos));
  const remaining = Math.max(0, target - saved);

  const totalDays = Math.max(1, diffCalendarDays(params.startDate, params.deadline));
  const daysElapsed = Math.max(0, diffCalendarDays(params.startDate, params.todayDate));
  const rawDaysLeft = diffCalendarDays(params.todayDate, params.deadline);
  const daysLeft = Math.max(0, rawDaysLeft);

  const percentage = Math.min(100, Math.round((saved / target) * 100));
  const isReached = saved >= target;
  const isDeadlinePassed = rawDaysLeft < 0 && !isReached;

  const effectiveDays = Math.max(1, daysLeft);
  const requiredPerDayCentavos = isReached ? 0 : Math.ceil(remaining / effectiveDays);
  const requiredPerWeekCentavos = isReached ? 0 : Math.min(remaining, requiredPerDayCentavos * 7);

  // R-13: Off-pace when elapsed ratio exceeds saved ratio by >= 10% before reaching goal
  const elapsedRatio = Math.min(1, daysElapsed / totalDays);
  const savedRatio = Math.min(1, saved / target);
  const isOffPace = !isReached && daysElapsed > 0 && elapsedRatio - savedRatio >= 0.1;

  return {
    savedCentavos: saved,
    remainingCentavos: remaining,
    percentage,
    daysLeft,
    totalDays,
    daysElapsed,
    requiredPerDayCentavos,
    requiredPerWeekCentavos,
    isOffPace,
    isDeadlinePassed,
    isReached,
  };
}
