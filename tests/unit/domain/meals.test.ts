import { describe, expect, it } from 'vitest';
import { buildMealWeek, mealSlotFromExpense, mealWeekSpent } from '@chestlist/domain/meals';
import type { Expense } from '@chestlist/domain/types';

const exp = (p: Partial<Expense>): Expense => ({
  id: Math.random().toString(),
  title: 'x',
  amountCentavos: 0,
  category: 'Food',
  date: '2026-12-22',
  createdAt: 1,
  ...p,
});

describe('meals', () => {
  it('reads the meal slot from the expense subcategory', () => {
    expect(mealSlotFromExpense({ subcategoryLabel: 'Lunch' })).toBe('lunch');
    expect(mealSlotFromExpense({ subcategoryLabel: ' breakfast ' })).toBe('breakfast');
    expect(mealSlotFromExpense({ subcategoryLabel: 'Merienda' })).toBe('merienda');
    expect(mealSlotFromExpense({ subcategoryLabel: 'Midnight snack' })).toBe('midnight_snack');
    expect(mealSlotFromExpense({ subcategoryLabel: 'Groceries' })).toBeNull();
    expect(mealSlotFromExpense({ subcategoryLabel: null })).toBeNull();
  });

  it('fills the week from planned meals and Food expenses', () => {
    const week = buildMealWeek(
      '2026-12-21',
      [{ id: 'm1', date: '2026-12-21', slot: 'dinner', title: 'Tinola' }],
      [
        exp({ title: 'Kare-kare', amountCentavos: 18000, subcategoryLabel: 'Lunch' }),
        exp({ title: 'Milk tea', amountCentavos: 12000, subcategoryLabel: 'Cravings' }),
        exp({
          title: 'Tapsilog',
          amountCentavos: 9000,
          subcategoryLabel: 'Breakfast',
          date: '2026-12-28',
        }),
      ]
    );
    expect(week).toHaveLength(7);
    expect(week[0][3].planned?.title).toBe('Tinola');
    expect(week[1][1].eaten).toEqual([{ title: 'Kare-kare', amountCentavos: 18000 }]);
    expect(week[1][0].eaten).toEqual([]);
    expect(mealWeekSpent(week)).toBe(18000);
  });
});
