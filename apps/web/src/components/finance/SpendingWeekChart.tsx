import React, { useMemo, useState } from 'react';
import { AnimatedBarChart, Icon3D, type BarDatum, type LegendItem } from '../ui';
import { addCalendarDays, getManilaDateString, getManilaWeekBounds } from '@chestlist/domain/dates';
import { formatPHP } from '@chestlist/domain/money';
import type { Expense, ExpenseCategory } from '@chestlist/domain/types';

const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const FALLBACK = 'var(--c-border-strong)';

/**
 * Mon–Sun spending (ADR-052): bars grow in, the dashed average slides up, the safe daily
 * amount shows as a band, and the picked day splits into its categories with totals below.
 */
export const SpendingWeekChart: React.FC<{
  expenses: Expense[];
  categories: ExpenseCategory[];
  weeklyBudgetCentavos: number;
}> = ({ expenses, categories, weeklyBudgetCentavos }) => {
  const today = getManilaDateString();
  const { weekStart } = getManilaWeekBounds(today);
  // Null = the whole week (every bar in colour); tapping a bar picks that day, tapping again unpicks.
  const [selected, setSelected] = useState<number | null>(null);

  const colorFor = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c.color]));
    const byKey = new Map(
      categories.flatMap((c) => [
        [c.key.toLowerCase(), c.color],
        [c.label.toLowerCase(), c.color],
      ])
    );
    return (e: Expense) =>
      (e.categoryId && byId.get(e.categoryId)) || byKey.get(e.category.toLowerCase()) || FALLBACK;
  }, [categories]);

  const labelFor = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c.label]));
    const byKey = new Map(categories.map((c) => [c.key.toLowerCase(), c.label]));
    return (e: Expense) =>
      (e.categoryId && byId.get(e.categoryId)) || byKey.get(e.category.toLowerCase()) || e.category;
  }, [categories]);

  const { data, perDay } = useMemo(() => {
    const perDay = DAY.map((_, i) => {
      const date = addCalendarDays(weekStart, i);
      const byCat = new Map<string, { label: string; value: number; color: string }>();
      for (const e of expenses) {
        if (e.date !== date) continue;
        const key = e.categoryId ?? e.category;
        const prev = byCat.get(key);
        byCat.set(key, {
          label: labelFor(e),
          value: (prev?.value ?? 0) + e.amountCentavos,
          color: prev?.color ?? colorFor(e),
        });
      }
      return { date, cats: [...byCat.entries()].sort((a, b) => b[1].value - a[1].value) };
    });
    const data: BarDatum[] = perDay.map((d, i) => ({
      label: DAY[i].slice(0, i === 3 || i >= 5 ? 2 : 1),
      longLabel: new Date(`${d.date}T00:00:00`).toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      }),
      empty: d.date > today,
      segments: d.cats.map(([key, c]) => ({ key, value: c.value, color: c.color })),
    }));
    return { data, perDay };
  }, [expenses, weekStart, today, colorFor, labelFor]);

  const dailyTarget = weeklyBudgetCentavos > 0 ? Math.round(weeklyBudgetCentavos / 7) : 0;
  const peak = Math.max(
    dailyTarget,
    ...perDay.map((d) => d.cats.reduce((s, [, c]) => s + c.value, 0)),
    10000
  );
  // Round the axis up to a friendly peso amount.
  const step = peak > 100000 ? 50000 : 10000;
  const max = Math.ceil(peak / step) * step;

  const cats =
    selected === null
      ? [
          ...perDay
            .flatMap((d) => d.cats)
            .reduce((m, [key, c]) => {
              const prev = m.get(key);
              m.set(key, { ...c, value: (prev?.value ?? 0) + c.value });
              return m;
            }, new Map<string, { label: string; value: number; color: string }>())
            .entries(),
        ].sort((a, b) => b[1].value - a[1].value)
      : perDay[selected].cats;
  const shownTotal = cats.reduce((s, [, c]) => s + c.value, 0);
  const legend: LegendItem[] = cats.slice(0, 3).map(([key, c]) => ({
    key,
    label: c.label,
    color: 'var(--c-tertiary)',
    total: formatPHP(c.value),
  }));

  return (
    <section
      aria-labelledby="week-chart-heading"
      className="sk-card rounded-[24px] border bg-[var(--c-card)] p-5"
    >
      <header className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2
            id="week-chart-heading"
            className="text-[15px] font-extrabold text-[var(--c-tertiary)]"
          >
            Daily spending
          </h2>
          <p className="text-[13px] font-semibold text-[var(--c-muted)]">
            {selected === null ? 'This week · tap a day' : data[selected].longLabel}
          </p>
          <p className="mt-0.5 text-[26px] font-extrabold leading-none text-[var(--c-tertiary)] tabular">
            {formatPHP(shownTotal)}
          </p>
        </div>
        <Icon3D name="receipt" size={40} />
      </header>
      <AnimatedBarChart
        label="Spending this week, Monday to Sunday"
        data={data}
        format={(v) => formatPHP(v)}
        maxLabel={formatPHP(max).replace('.00', '')}
        max={max}
        selectedIndex={selected}
        onSelect={(i) => setSelected((cur) => (cur === i ? null : i))}
        target={
          dailyTarget > 0
            ? { from: 0, to: dailyTarget, label: `safe daily amount ${formatPHP(dailyTarget)}` }
            : undefined
        }
        legend={legend}
        height={180}
        depth3d
      />
      {dailyTarget > 0 && (
        <p className="mt-3 flex items-center gap-2 text-[12px] font-semibold text-[var(--c-muted)]">
          <span className="h-3 w-5 rounded-[3px] bg-[var(--c-secondary-soft)]" aria-hidden="true" />
          Safe daily amount: {formatPHP(dailyTarget)}
        </p>
      )}
    </section>
  );
};
