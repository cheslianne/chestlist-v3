/**
 * Pure weekly budget and unified 80%/100% category alert calculators (ADR-003, R-6 to R-11).
 */

export const CATEGORY_WARNING_THRESHOLD_PERCENT = 80;
export const CATEGORY_OVER_THRESHOLD_PERCENT = 100;
export const MAX_WEEKLY_ALLOWANCE_CENTAVOS = 10_000_000_000; // ₱100,000,000 safety ceiling

export const WEEKLY_ALLOWANCE_PRESETS_CENTAVOS = [
  50000,   // ₱500
  100000,  // ₱1,000
  150000,  // ₱1,500
  200000,  // ₱2,000
  300000,  // ₱3,000
  500000,  // ₱5,000
] as const;

export function sanitizeWeeklyAllowanceCentavos(amountCentavos: number): number {
  if (!Number.isFinite(amountCentavos) || amountCentavos <= 0) {
    return 0;
  }
  return Math.min(MAX_WEEKLY_ALLOWANCE_CENTAVOS, Math.round(amountCentavos));
}

export type CategoryAlertStatus = 'none' | 'normal' | 'near' | 'over';

export function computeCategoryLimitUsage(
  spentCentavos: number,
  limitCentavos: number
): {
  percent: number;
  status: CategoryAlertStatus;
  badgeLabel: string | null;
} {
  const spent = Math.max(0, Math.trunc(spentCentavos));
  const limit = Math.max(0, Math.trunc(limitCentavos));

  if (limit <= 0) {
    return { percent: 0, status: 'none', badgeLabel: null };
  }

  const percent = Math.round((spent / limit) * 100);
  if (percent >= CATEGORY_OVER_THRESHOLD_PERCENT) {
    return { percent, status: 'over', badgeLabel: 'Lampas na' };
  }
  if (percent >= CATEGORY_WARNING_THRESHOLD_PERCENT) {
    return { percent, status: 'near', badgeLabel: 'Malapit na' };
  }
  return { percent, status: 'normal', badgeLabel: null };
}

export function isCategoryNearOrOverLimit(spentCentavos: number, limitCentavos: number): boolean {
  const { status } = computeCategoryLimitUsage(spentCentavos, limitCentavos);
  return status === 'near' || status === 'over';
}

export function computeWeeklyBudgetSummary(
  weeklyBudgetCentavos: number,
  spentCentavos: number
): {
  weeklyBudgetCentavos: number;
  spentCentavos: number;
  leftCentavos: number;
  percentUsed: number;
  isOverBudget: boolean;
} {
  const budget = Math.max(0, Math.trunc(weeklyBudgetCentavos));
  const spent = Math.max(0, Math.trunc(spentCentavos));
  const leftCentavos = budget - spent;
  const percentUsed = budget > 0 ? Math.round((spent / budget) * 100) : 0;

  return {
    weeklyBudgetCentavos: budget,
    spentCentavos: spent,
    leftCentavos,
    percentUsed,
    isOverBudget: leftCentavos < 0,
  };
}
