import React from 'react';
import { motion } from 'motion/react';
import { AlertOctagon, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Icon3D, TactileReceipt } from '../ui';
import { formatPHP } from '@chestlist/domain/money';
import type { Expense } from '@chestlist/domain/types';
import { useCountUp } from '../../hooks/useCountUp';
import { springSoft } from '../../lib/motion';
import { cn } from '../../lib/cn';

export interface BudgetHeroProps {
  weekRangeLabel: string;
  weeklyBudgetCentavos: number;
  spentCentavos: number;
  leftCentavos: number;
  isOver: boolean;
  isTight: boolean;
  overCentavos: number;
  spentPercent: number;
  barPercent: number;
  safePerDayCentavos: number;
  daysLeft: number;
  expenses: Expense[];
}

const shortDay = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short' });

/**
 * Budget hero (ADR-052): the allowance summary beside a receipt that prints out of a slot,
 * listing this week's latest expenses with a total.
 */
export const BudgetHero: React.FC<BudgetHeroProps> = ({
  weekRangeLabel,
  weeklyBudgetCentavos,
  spentCentavos,
  leftCentavos,
  isOver,
  isTight,
  overCentavos,
  spentPercent,
  barPercent,
  safePerDayCentavos,
  daysLeft,
  expenses,
}) => {
  const hasBudget = weeklyBudgetCentavos > 0;
  const headline = isOver ? overCentavos : hasBudget ? leftCentavos : spentCentavos;
  const shown = useCountUp(headline);
  const latest = [...expenses].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  const barColor = isOver
    ? 'var(--c-alert)'
    : isTight
      ? 'var(--c-sticky-border)'
      : 'var(--c-secondary)';

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section
        aria-label="Weekly budget summary"
        className="sk-card relative flex flex-col justify-between overflow-hidden rounded-[24px] border bg-[var(--c-card)] p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-extrabold text-[var(--c-muted)]">
                {isOver
                  ? 'Over weekly allowance'
                  : hasBudget
                    ? 'Left this week'
                    : 'Spent this week'}
              </span>
              {hasBudget && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-extrabold',
                    isOver
                      ? 'bg-[var(--c-alert-soft)] text-[var(--c-alert)]'
                      : isTight
                        ? 'bg-[var(--c-warning-soft)] text-[var(--c-sticky-muted)]'
                        : 'bg-[var(--c-secondary-soft)] text-[var(--c-secondary-ink)]'
                  )}
                >
                  {isOver ? (
                    <AlertOctagon className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : isTight ? (
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {isOver ? 'Over budget' : isTight ? 'Getting tight' : 'On pace'}
                </span>
              )}
            </div>
            <p
              className={cn(
                'mt-1 text-[44px] font-extrabold leading-none tracking-tight tabular',
                isOver ? 'text-[var(--c-alert)]' : 'text-[var(--c-tertiary)]'
              )}
            >
              {isOver ? '+' : ''}
              {formatPHP(Math.round(shown))}
            </p>
            {hasBudget && (
              <p className="mt-1.5 text-[14px] font-semibold text-[var(--c-muted)] tabular">
                {isOver ? 'over' : 'left of'} your {formatPHP(weeklyBudgetCentavos)} allowance
              </p>
            )}
          </div>
          <motion.span
            initial={{ rotate: -8, scale: 0.8, opacity: 0 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.15 }}
          >
            <Icon3D name="purse" size={72} />
          </motion.span>
        </div>

        <div className="mt-6">
          <div className="mb-1.5 flex justify-between text-[13px] font-semibold text-[var(--c-muted)] tabular">
            <span>
              Spent {formatPHP(spentCentavos)}
              {hasBudget ? ` · ${spentPercent}%` : ''}
            </span>
            {hasBudget && <span>of {formatPHP(weeklyBudgetCentavos)}</span>}
          </div>
          <div
            role="progressbar"
            aria-label="Weekly budget used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={barPercent}
            className="h-4 w-full overflow-hidden rounded-full sk-well"
          >
            <motion.div
              className="h-full rounded-full"
              style={{ backgroundColor: barColor, boxShadow: 'inset 0 1px 0 var(--sk-highlight)' }}
              initial={{ width: '0%' }}
              animate={{ width: `${barPercent}%` }}
              transition={{ duration: 1, ease: [0.16, 1, 0.3, 1], delay: 0.2 }}
            />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-[16px] sk-well px-4 py-3">
              <p className="text-[12px] font-semibold text-[var(--c-muted)]">Safe to spend a day</p>
              <p className="text-[18px] font-extrabold text-[var(--c-tertiary)] tabular">
                {hasBudget && !isOver ? formatPHP(safePerDayCentavos) : '—'}
              </p>
            </div>
            <div className="rounded-[16px] sk-well px-4 py-3">
              <p className="text-[12px] font-semibold text-[var(--c-muted)]">Days left</p>
              <p className="text-[18px] font-extrabold text-[var(--c-tertiary)] tabular">
                {daysLeft} {daysLeft === 1 ? 'day' : 'days'}
              </p>
            </div>
          </div>
          <p className="mt-3 text-[12px] font-semibold text-[var(--c-muted)]">
            Resets every Monday. Leftover allowance doesn&rsquo;t carry over.
          </p>
        </div>
      </section>

      {/* Receipt printing out of a slot */}
      <section aria-labelledby="receipt-heading" className="relative">
        <div
          aria-hidden="true"
          className="relative z-10 mx-auto h-5 w-[92%] rounded-full bg-[var(--c-tertiary)]"
          style={{ boxShadow: 'var(--sk-btn-shadow)' }}
        >
          <span className="absolute inset-x-6 top-1/2 h-1 -translate-y-1/2 rounded-full bg-[var(--c-canvas)]/30" />
        </div>
        <div className="-mt-2.5 overflow-hidden px-[6%]">
          <motion.div
            initial={{ y: '-100%' }}
            animate={{ y: 0 }}
            transition={{ ...springSoft, stiffness: 90, damping: 20, delay: 0.25 }}
          >
            <TactileReceipt className="pt-6 font-mono text-[12px] text-[var(--c-tertiary)]">
              <h2
                id="receipt-heading"
                className="text-center text-[13px] font-extrabold tracking-[0.12em]"
              >
                THIS WEEK
              </h2>
              <p className="text-center text-[11px] text-[var(--c-muted)]">{weekRangeLabel}</p>
              <div className="my-3 border-t border-dashed border-[var(--c-border-strong)]" />
              {latest.length === 0 ? (
                <p className="py-4 text-center text-[var(--c-muted)]">
                  No expenses yet. Nice and calm.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {latest.map((e, i) => (
                    <motion.li
                      key={e.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: 0.6 + i * 0.08 }}
                      className="flex items-baseline justify-between gap-3"
                    >
                      <span className="min-w-0 truncate">
                        <span className="text-[var(--c-muted)]">{shortDay(e.date)} </span>
                        {e.title}
                      </span>
                      <span className="shrink-0 tabular">{formatPHP(e.amountCentavos)}</span>
                    </motion.li>
                  ))}
                </ul>
              )}
              {expenses.length > latest.length && (
                <p className="mt-1.5 text-[var(--c-muted)]">
                  + {expenses.length - latest.length} more
                </p>
              )}
              <div className="my-3 border-t border-dashed border-[var(--c-border-strong)]" />
              <p className="flex justify-between text-[14px] font-extrabold">
                <span>TOTAL</span>
                <span className="tabular">{formatPHP(spentCentavos)}</span>
              </p>
              {hasBudget && (
                <p className="flex justify-between text-[var(--c-muted)]">
                  <span>{isOver ? 'OVER' : 'LEFT'}</span>
                  <span className="tabular">{formatPHP(isOver ? overCentavos : leftCentavos)}</span>
                </p>
              )}
            </TactileReceipt>
          </motion.div>
        </div>
      </section>
    </div>
  );
};
