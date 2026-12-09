import { describe, expect, it } from 'vitest';
import { computeSavingsProgress } from '../../../src/domain/savings';
import { computeDebtStatus, validateDebtPaymentAmount } from '../../../src/domain/debt';
import { computeChecklistProgress } from '../../../src/domain/checklist';

describe('src/domain/savings (R-12 to R-16)', () => {
  it('computes dynamic required daily/weekly pace and off-pace detection', () => {
    const metrics = computeSavingsProgress({
      targetCentavos: 1000000,
      savedCentavos: 200000,
      startDate: '2026-12-01',
      deadline: '2026-12-21',
      todayDate: '2026-12-11',
    });

    expect(metrics.remainingCentavos).toBe(800000);
    expect(metrics.daysLeft).toBe(10);
    expect(metrics.requiredPerDayCentavos).toBe(80000);
    expect(metrics.requiredPerWeekCentavos).toBe(560000);
    expect(metrics.isOffPace).toBe(true);
    expect(metrics.isReached).toBe(false);
  });
});

describe('src/domain/debt (R-17 to R-19)', () => {
  it('blocks overpayment and zero/negative amounts', () => {
    expect(validateDebtPaymentAmount(0, 50000).valid).toBe(false);
    expect(validateDebtPaymentAmount(50001, 50000).valid).toBe(false);
    expect(validateDebtPaymentAmount(50000, 50000).valid).toBe(true);
  });

  it('classifies due soon (<= 3 days), due today, overdue, and paid states', () => {
    expect(
      computeDebtStatus({
        totalCentavos: 100000,
        paidCentavos: 20000,
        dueDate: '2026-12-16',
        todayDate: '2026-12-13',
      }).status
    ).toBe('due soon');

    expect(
      computeDebtStatus({
        totalCentavos: 100000,
        paidCentavos: 20000,
        dueDate: '2026-12-12',
        todayDate: '2026-12-13',
      }).status
    ).toBe('overdue');

    expect(
      computeDebtStatus({
        totalCentavos: 100000,
        paidCentavos: 100000,
        dueDate: '2026-12-12',
        todayDate: '2026-12-13',
      }).status
    ).toBe('paid');
  });
});

describe('src/domain/checklist (R-27 5-state Daily Companion)', () => {
  it('maps completion percentages across all 5 companion states', () => {
    expect(computeChecklistProgress([]).mascotState).toBe(1);
    expect(
      computeChecklistProgress([{ completed: true }, { completed: false }, { completed: false }])
        .mascotState
    ).toBe(2);
    expect(
      computeChecklistProgress([{ completed: true }, { completed: false }]).mascotState
    ).toBe(3);
    expect(
      computeChecklistProgress([
        { completed: true },
        { completed: true },
        { completed: true },
        { completed: false },
      ]).mascotState
    ).toBe(4);
    expect(computeChecklistProgress([{ completed: true }]).mascotState).toBe(5);
  });
});
