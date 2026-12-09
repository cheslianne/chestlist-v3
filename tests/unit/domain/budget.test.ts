import { describe, expect, it } from 'vitest';
import {
  CATEGORY_WARNING_THRESHOLD_PERCENT,
  computeCategoryLimitUsage,
  computeWeeklyBudgetSummary,
  isCategoryNearOrOverLimit,
} from '../../../src/domain/budget';

describe('src/domain/budget (ADR-003 unified 80%/100% limits)', () => {
  it('uses unified 80% near-limit and 100% over-limit thresholds', () => {
    expect(CATEGORY_WARNING_THRESHOLD_PERCENT).toBe(80);

    expect(computeCategoryLimitUsage(79000, 100000)).toEqual({
      percent: 79,
      status: 'normal',
      badgeLabel: null,
    });

    expect(computeCategoryLimitUsage(80000, 100000)).toEqual({
      percent: 80,
      status: 'near',
      badgeLabel: 'Malapit na',
    });

    expect(computeCategoryLimitUsage(100000, 100000)).toEqual({
      percent: 100,
      status: 'over',
      badgeLabel: 'Lampas na',
    });

    expect(isCategoryNearOrOverLimit(79000, 100000)).toBe(false);
    expect(isCategoryNearOrOverLimit(80000, 100000)).toBe(true);
    expect(isCategoryNearOrOverLimit(120000, 100000)).toBe(true);
  });

  it('calculates weekly budget remaining and over-budget flag accurately', () => {
    expect(computeWeeklyBudgetSummary(350000, 265000)).toEqual({
      weeklyBudgetCentavos: 350000,
      spentCentavos: 265000,
      leftCentavos: 85000,
      percentUsed: 76,
      isOverBudget: false,
    });

    expect(computeWeeklyBudgetSummary(350000, 400000).isOverBudget).toBe(true);
  });
});
