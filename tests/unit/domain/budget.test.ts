import { describe, expect, it } from 'vitest';
import {
  CATEGORY_WARNING_THRESHOLD_PERCENT,
  MAX_WEEKLY_ALLOWANCE_CENTAVOS,
  WEEKLY_ALLOWANCE_PRESETS_CENTAVOS,
  computeCategoryLimitUsage,
  computeWeeklyBudgetSummary,
  expensesInWeek,
  summarizeOtherWeeks,
  isCategoryNearOrOverLimit,
  sanitizeWeeklyAllowanceCentavos,
} from '@chestlist/domain/budget';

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

describe('weekly budget only counts its own Monday to Sunday week', () => {
  const expenses = [
    { date: '2026-12-29', amountCentavos: 12050 },
    { date: '2026-12-27', amountCentavos: 2000 }, // Sunday before
    { date: '2026-12-28', amountCentavos: 5000 }, // Monday
    { date: '2027-01-03', amountCentavos: 700 }, // Sunday, next year
    { date: '2027-01-04', amountCentavos: 900 }, // Monday after
    { date: '2026-12-15', amountCentavos: 30000 },
    { date: '2026-12-21', amountCentavos: 1000 },
  ];

  it('keeps Monday through Sunday, across the new year', () => {
    for (const day of ['2026-12-28', '2026-12-31', '2027-01-01', '2027-01-03']) {
      expect(expensesInWeek(expenses, day).map((e) => e.amountCentavos)).toEqual([12050, 5000, 700]);
    }
  });

  it('starts from zero on Monday', () => {
    expect(expensesInWeek(expenses, '2027-01-11')).toEqual([]);
  });

  it('totals every other week from real expenses, newest first', () => {
    expect(summarizeOtherWeeks(expenses, '2026-12-29')).toEqual([
      { weekStart: '2027-01-04', weekEnd: '2027-01-10', spentCentavos: 900, count: 1 },
      { weekStart: '2026-12-21', weekEnd: '2026-12-27', spentCentavos: 3000, count: 2 },
      { weekStart: '2026-12-14', weekEnd: '2026-12-20', spentCentavos: 30000, count: 1 },
    ]);
    expect(summarizeOtherWeeks([], '2026-12-29')).toEqual([]);
  });
});
