import { describe, expect, it } from 'vitest';
import {
  CRAVINGS_SUBCATEGORY_ID,
  combineCravingsWithExpenses,
  isCravingExpense,
} from '@chestlist/domain/achievementsCravings';
import type { Craving } from '@chestlist/domain/types';

const craving = (over: Partial<Craving>): Craving => ({
  id: 'c1',
  item: 'Milk tea',
  price: 120,
  wantedOn: '2026-12-14',
  status: 'bought',
  decidedOn: '2026-12-15',
  createdAt: '2026-12-14T00:00:00Z',
  ...over,
});

describe('cravings and expenses (ADR-042)', () => {
  it('recognizes Food › Cravings expenses', () => {
    expect(isCravingExpense({ subcategoryId: CRAVINGS_SUBCATEGORY_ID })).toBe(true);
    expect(isCravingExpense({ subcategoryLabel: ' Cravings ' })).toBe(true);
    expect(isCravingExpense({ subcategoryLabel: 'Beverages' })).toBe(false);
    expect(isCravingExpense({})).toBe(false);
  });

  it('counts craving expenses as bought', () => {
    const { totals, expenseOnly } = combineCravingsWithExpenses(
      [],
      [{ id: 'e1', title: 'Fries', amountCentavos: 6500, date: '2026-12-15' }],
      2026
    );
    expect(totals.boughtCount).toBe(1);
    expect(totals.boughtTotal).toBe(65);
    expect(expenseOnly.map((e) => e.id)).toEqual(['e1']);
  });

  it('counts a bought craving and its matching expense once', () => {
    const { totals, expenseOnly } = combineCravingsWithExpenses(
      [craving({})],
      [{ id: 'e1', title: '  milk TEA ', amountCentavos: 12000, date: '2026-12-15' }],
      2026
    );
    expect(totals.boughtCount).toBe(1);
    expect(totals.boughtTotal).toBe(120);
    expect(expenseOnly).toEqual([]);
  });

  it('does not match different amounts, far-apart dates, other years or waiting cravings', () => {
    const expenses = [
      { id: 'e1', title: 'Milk tea', amountCentavos: 9900, date: '2026-12-15' },
      { id: 'e2', title: 'Milk tea', amountCentavos: 12000, date: '2026-11-01' },
      { id: 'e3', title: 'Milk tea', amountCentavos: 12000, date: '2025-12-15' },
    ];
    const { totals, expenseOnly } = combineCravingsWithExpenses(
      [craving({}), craving({ id: 'c2', status: 'waiting', decidedOn: null })],
      expenses,
      2026
    );
    expect(expenseOnly.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(totals.boughtCount).toBe(3);
    expect(totals.boughtTotal).toBe(120 + 99 + 120);
    expect(totals.waitingCount).toBe(1);
  });

  it('matches each expense to one craving only', () => {
    const { totals } = combineCravingsWithExpenses(
      [craving({}), craving({ id: 'c2' })],
      [{ id: 'e1', title: 'Milk tea', amountCentavos: 12000, date: '2026-12-15' }],
      2026
    );
    expect(totals.boughtCount).toBe(2);
    expect(totals.boughtTotal).toBe(240);
  });
});
