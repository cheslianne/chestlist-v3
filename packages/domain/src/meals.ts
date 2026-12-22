import { addCalendarDays } from './dates';
import type { Expense, MealSlot, PlannedMeal } from './types';

export const MEAL_SLOTS: readonly MealSlot[] = [
  'breakfast',
  'lunch',
  'merienda',
  'dinner',
  'midnight_snack',
];
export const MEAL_SLOT_LABEL: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  merienda: 'Merienda',
  dinner: 'Dinner',
  midnight_snack: 'Midnight snack',
};

/**
 * A Food expense logged under Breakfast, Lunch, Merienda, Dinner or Midnight snack belongs to
 * that meal slot. Spaces, dashes and underscores in the subcategory name don't matter.
 */
export function mealSlotFromExpense(e: Pick<Expense, 'subcategoryLabel'>): MealSlot | null {
  const key = (e.subcategoryLabel ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return (MEAL_SLOTS as readonly string[]).includes(key) ? (key as MealSlot) : null;
}

export interface MealCell {
  date: string;
  slot: MealSlot;
  /** What she planned to eat, if anything. */
  planned: PlannedMeal | null;
  /** What she logged as an expense for this slot, newest first. */
  eaten: Array<{ title: string; amountCentavos: number }>;
}

/**
 * Meals week (ADR-063): 7 days × 5 slots. Planned meals come from the meal plan; eaten meals
 * come straight from her Food › meal-named expenses, so nothing is typed twice.
 */
export function buildMealWeek(
  weekStart: string,
  planned: readonly PlannedMeal[],
  expenses: readonly Expense[]
): MealCell[][] {
  return Array.from({ length: 7 }, (_, d) => {
    const date = addCalendarDays(weekStart, d);
    return MEAL_SLOTS.map((slot) => ({
      date,
      slot,
      planned: planned.find((m) => m.date === date && m.slot === slot) ?? null,
      eaten: expenses
        .filter((e) => e.date === date && mealSlotFromExpense(e) === slot)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((e) => ({ title: e.title, amountCentavos: e.amountCentavos })),
    }));
  });
}

/** Total food spent across the week's meal slots. */
export function mealWeekSpent(week: MealCell[][]): number {
  return week.flat().reduce((s, c) => s + c.eaten.reduce((t, e) => t + e.amountCentavos, 0), 0);
}
