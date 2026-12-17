import React, { useMemo, useState } from 'react';
import { formatManilaDateOffset, formatPHP, getCurrentWeekRange } from '../api';
import { Expense } from '@chestlist/domain/types';

interface WeeklyBarChartProps {
  expenses: Expense[];
  weeklyBudgetCentavos?: number;
}

export const WeeklyBarChart: React.FC<WeeklyBarChartProps> = ({
  expenses,
  weeklyBudgetCentavos = 0,
}) => {
  const [hoveredDateStr, setHoveredDateStr] = useState<string | null>(null);
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);

  const todayStr = formatManilaDateOffset(0);
  const weekInfo = useMemo(() => getCurrentWeekRange(), [todayStr]);
  const weekDays = weekInfo.days;

  const { dayTotals, peakSpend, dailyAvgCentavos, dailyTargetCentavos, maxScale } = useMemo(() => {
    const totals: Record<string, number> = {};
    weekDays.forEach((d) => {
      totals[d.dateStr] = 0;
    });

    expenses.forEach((e) => {
      if (totals[e.date] !== undefined) {
        totals[e.date] += e.amountCentavos;
      }
    });

    const values = Object.values(totals);
    const peak = Math.max(...values, 0);
    const activeDaysCount = values.filter((v) => v > 0).length;
    const totalSum = values.reduce((sum, v) => sum + v, 0);
    const dailyAvg = activeDaysCount > 0 ? Math.round(totalSum / activeDaysCount) : 0;
    const dailyTarget =
      weeklyBudgetCentavos > 0 ? Math.round(weeklyBudgetCentavos / 7) : 0;

    // Ensure bars and daily target line fit cleanly inside chart height
    const scale = Math.max(peak, dailyTarget, 100000);
    return {
      dayTotals: totals,
      peakSpend: peak,
      dailyAvgCentavos: dailyAvg,
      dailyTargetCentavos: dailyTarget,
      maxScale: scale,
    };
  }, [expenses, weekDays, weeklyBudgetCentavos]);

  const inspectedDateStr = hoveredDateStr ?? selectedDateStr ?? todayStr;
  const inspectedDay =
    weekDays.find((d) => d.dateStr === inspectedDateStr) || weekDays[0];
  const inspectedAmount = inspectedDay ? dayTotals[inspectedDay.dateStr] || 0 : 0;
  const isInspectingToday = inspectedDay?.dateStr === todayStr;

  const targetLinePercent =
    dailyTargetCentavos > 0
      ? Math.min(96, Math.max(8, Math.round((dailyTargetCentavos / maxScale) * 100)))
      : null;

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-bold text-[var(--color-text)]">
            Daily spending (Mon–Sun)
          </h3>
          <p className="text-[12px] text-[var(--color-muted)]">
            Tap or focus a day to inspect
          </p>
        </div>

        <div
          className="text-right"
          aria-live="polite"
          aria-atomic="true"
        >
          <span className="block text-[12px] text-[var(--color-muted)] font-medium">
            {isInspectingToday ? `Today · ${inspectedDay.formatted}` : inspectedDay.formatted}
          </span>
          <span className="text-sm font-bold text-[var(--c-primary-ink)] tabular-numbers">
            {formatPHP(inspectedAmount)}
          </span>
        </div>
      </div>

      <div className="relative h-44 w-full flex items-end justify-between gap-1.5 sm:gap-2 pt-6 pb-1 px-0.5 border-b border-[var(--color-border)]">
        {/* Optional subtle daily budget pace line */}
        {targetLinePercent !== null && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-[var(--color-primary)]/35 z-0"
            style={{
              bottom: `calc(34px + (100% - 58px) * ${targetLinePercent / 100})`,
            }}
          >
            <span className="absolute right-0 -top-4 text-[12px] font-medium text-[var(--color-muted)] bg-white/90 px-1 rounded">
              ~{formatPHP(dailyTargetCentavos)}/day
            </span>
          </div>
        )}

        {weekDays.map((d) => {
          const amount = dayTotals[d.dateStr] || 0;
          const heightPercent =
            amount > 0 ? Math.max(10, Math.round((amount / maxScale) * 100)) : 6;
          const isHighest = amount > 0 && amount === peakSpend;
          const isToday = d.dateStr === todayStr;
          const isActive = d.dateStr === inspectedDateStr;
          const isSelected = d.dateStr === selectedDateStr;

          return (
            <button
              key={d.dateStr}
              type="button"
              aria-pressed={isSelected}
              aria-label={`${d.shortLabel}${isToday ? ', today' : ''}: ${formatPHP(amount)}`}
              className="relative z-10 flex-1 min-w-0 flex flex-col items-center h-full justify-end group cursor-pointer rounded-[10px] px-0.5 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
              onMouseEnter={() => setHoveredDateStr(d.dateStr)}
              onMouseLeave={() => setHoveredDateStr(null)}
              onFocus={() => setHoveredDateStr(d.dateStr)}
              onBlur={() => setHoveredDateStr(null)}
              onClick={() =>
                setSelectedDateStr((prev) => (prev === d.dateStr ? null : d.dateStr))
              }
            >
              <div className="w-full flex-1 flex items-end">
                <div
                  className={`w-full rounded-t-[8px] transition-[height,background-color,opacity] duration-200 ${
                    isActive ? 'opacity-100 ring-2 ring-[var(--color-primary)]/35' : 'opacity-90 group-hover:opacity-100'
                  }`}
                  style={{
                    height: `${heightPercent}%`,
                    backgroundColor: isHighest
                      ? 'var(--color-primary)'
                      : amount > 0
                      ? 'var(--color-soft-accent)'
                      : 'var(--color-border)',
                  }}
                />
              </div>

              <span
                className={`text-[12px] sm:text-[12px] mt-2 whitespace-nowrap text-center leading-tight ${
                  isToday
                    ? 'font-bold text-[var(--c-primary-ink)]'
                    : amount > 0
                    ? 'font-medium text-[var(--color-text)]'
                    : 'font-medium text-[var(--color-muted)]'
                }`}
              >
                <span className="sm:hidden">{d.dayLabel.slice(0, 3)}</span>
                <span className="hidden sm:inline">{d.shortLabel}</span>
              </span>
              <span
                aria-hidden="true"
                className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                  isToday ? 'bg-[var(--color-primary)]' : 'bg-transparent'
                }`}
              />
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 text-[12px] text-[var(--color-muted)] tabular-numbers">
        <span>
          Active-day avg: <strong className="text-[var(--color-text)] font-semibold">{formatPHP(dailyAvgCentavos)}</strong>
        </span>
        <span>
          Peak day: <strong className="text-[var(--color-text)] font-semibold">{formatPHP(peakSpend)}</strong>
        </span>
      </div>
    </div>
  );
};
