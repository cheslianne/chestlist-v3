import { describe, expect, it } from 'vitest';
import {
  CATEGORY_WARNING_THRESHOLD_PERCENT,
  MAX_WEEKLY_ALLOWANCE_CENTAVOS,
  WEEKLY_ALLOWANCE_PRESETS_CENTAVOS,
  computeCategoryLimitUsage,
  computeWeeklyBudgetSummary,
  isCategoryNearOrOverLimit,
  sanitizeWeeklyAllowanceCentavos,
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

  it('calculates custom weekly allowance remaining (e.g. ₱1,500) and over-budget flag accurately', () => {
    expect(computeWeeklyBudgetSummary(150000, 45000)).toEqual({
      weeklyBudgetCentavos: 150000,
      spentCentavos: 45000,
      leftCentavos: 105000,
      percentUsed: 30,
      isOverBudget: false,
    });

    expect(computeWeeklyBudgetSummary(150000, 175000)).toEqual({
      weeklyBudgetCentavos: 150000,
      spentCentavos: 175000,
      leftCentavos: -25000,
      percentUsed: 117,
      isOverBudget: true,
    });
  });

  it('sanitizes weekly allowance amounts safely and exposes ₱1,500 student preset', () => {
    expect(WEEKLY_ALLOWANCE_PRESETS_CENTAVOS).toContain(150000);
    expect(sanitizeWeeklyAllowanceCentavos(150000)).toBe(150000);
    expect(sanitizeWeeklyAllowanceCentavos(150049.6)).toBe(150050);
    expect(sanitizeWeeklyAllowanceCentavos(-5000)).toBe(0);
    expect(sanitizeWeeklyAllowanceCentavos(Number.NaN)).toBe(0);
    expect(sanitizeWeeklyAllowanceCentavos(MAX_WEEKLY_ALLOWANCE_CENTAVOS + 99999)).toBe(
      MAX_WEEKLY_ALLOWANCE_CENTAVOS
    );
  });
});
