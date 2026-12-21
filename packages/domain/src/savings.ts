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

// =============================================================================
// Savings growth line (ADR-053)
// =============================================================================

export interface SavingsGrowthGoal {
  targetCentavos: number;
  startDate: string; // YYYY-MM-DD
  deadline: string; // YYYY-MM-DD
  deposits: ReadonlyArray<{ amountCentavos: number; date: string }>;
}

export interface SavingsGrowthPoint {
  /** Last day of the week (YYYY-MM-DD, capped at today). */
  date: string;
  /** Total saved across goals by the end of that week (integer centavos). */
  savedCentavos: number;
  /** Where she'd be by then saving evenly from each goal's start to its deadline. */
  paceCentavos: number;
}

const dayNum = (d: string) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
const fromDayNum = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

/**
 * Weekly running total of savings deposits across all goals for the last `weeks` weeks
 * ending today, plus an even-pace line. Pure; amounts stay integer centavos (R-1).
 * Withdrawals (negative deposits) lower the total.
 */
export function savingsGrowth(
  goals: ReadonlyArray<SavingsGrowthGoal>,
  today: string,
  weeks = 12
): SavingsGrowthPoint[] {
  const end = dayNum(today);
  const out: SavingsGrowthPoint[] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const day = end - w * 7;
    let saved = 0;
    let pace = 0;
    for (const g of goals) {
      for (const d of g.deposits) if (dayNum(d.date) <= day) saved += d.amountCentavos;
      const s = dayNum(g.startDate);
      const e = dayNum(g.deadline);
      if (day >= s && g.targetCentavos > 0) {
        const frac = e > s ? Math.min(1, (day - s) / (e - s)) : 1;
        pace += Math.round(g.targetCentavos * frac);
      }
    }
    out.push({ date: fromDayNum(day), savedCentavos: Math.max(0, saved), paceCentavos: pace });
  }
  return out;
}

/** A row in a goal's history is a deposit (money in) or a withdrawal (money out). */
export type GoalMovementKind = 'deposit' | 'withdrawal';

/**
 * Signed amount of one goal history row: withdrawals count as negative, so a plain
 * sum of a goal's rows is what is saved now. Stored amounts are always positive.
 */
export function signedGoalMovementCentavos(amountCentavos: number, kind?: string | null): number {
  const amount = Math.abs(Math.trunc(amountCentavos));
  return kind === 'withdrawal' ? -amount : amount;
}

/** Why a withdrawal can't go ahead, or null when it can. */
export function validateGoalWithdrawal(params: {
  savedCentavos: number;
  amountCentavos: number;
}): 'INVALID_AMOUNT' | 'INSUFFICIENT_SAVINGS' | null {
  const amount = Math.trunc(params.amountCentavos);
  if (!Number.isFinite(amount) || amount <= 0) return 'INVALID_AMOUNT';
  if (amount > Math.max(0, Math.trunc(params.savedCentavos))) return 'INSUFFICIENT_SAVINGS';
  return null;
}
