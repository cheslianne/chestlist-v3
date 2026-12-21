import React from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, ChevronRight, Clock, Plus, Wallet } from 'lucide-react';
import type { AccountWallet, SavingsGoal } from '@chestlist/domain/types';
import { formatPHP } from '@chestlist/domain/money';
import { AnimatedLineChart, Icon3D, StitchButton, TactileShelf } from '../components/ui';
import { savingsGrowth } from '@chestlist/domain/savings';
import { getManilaDateString } from '@chestlist/domain/dates';
import { AlkansyaJar } from '../components/finance/AlkansyaJar';
import { useCountUp } from '../hooks/useCountUp';
import { springSoft, stagger } from '../lib/motion';

interface SavingsOverviewProps {
  goals: SavingsGoal[];
  accounts: AccountWallet[];
  totalSavedCentavos: number;
  onSelectGoal: (goalId: string) => void;
  onOpenCreateModal: () => void;
  onOpenDepositModal: (goalId: string) => void;
  onOpenWallet: () => void;
}

const formatDeadline = (dateStr: string) => {
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) return dateStr;
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
};

/**
 * Savings (ADR-052): each goal is an alkansya standing on a wooden shelf, filling with coins.
 */
export const SavingsOverview: React.FC<SavingsOverviewProps> = ({
  goals,
  totalSavedCentavos,
  onSelectGoal,
  onOpenCreateModal,
  onOpenDepositModal,
  onOpenWallet,
}) => {
  const total = useCountUp(totalSavedCentavos);
  const growth = React.useMemo(() => savingsGrowth(goals, getManilaDateString(), 12), [goals]);
  const shortDate = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const lastWeekAdded =
    growth.length > 1
      ? growth[growth.length - 1].savedCentavos - growth[growth.length - 2].savedCentavos
      : 0;
  const ahead = growth.length
    ? growth[growth.length - 1].savedCentavos - growth[growth.length - 1].paceCentavos
    : 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-4">
          <Icon3D name="coin" size={56} />
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--c-tertiary)]">
              Savings
            </h1>
            <p className="text-[14px] font-semibold text-[var(--c-muted)]">
              Saved across goals:{' '}
              <span className="text-[18px] font-extrabold text-[var(--c-secondary-ink)] tabular">
                {formatPHP(Math.round(total))}
              </span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <StitchButton variant="outlined" size="sm" onClick={onOpenWallet}>
            <Wallet className="w-4 h-4" aria-hidden="true" />
            <span>Wallet</span>
          </StitchButton>
          <StitchButton size="sm" onClick={onOpenCreateModal}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>New goal</span>
          </StitchButton>
        </div>
      </header>

      {goals.length > 0 && (
        <motion.section
          aria-labelledby="savings-growth-heading"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={springSoft}
          className="sk-card grid gap-5 rounded-[24px] border bg-[var(--c-card)] p-5 lg:grid-cols-[minmax(0,1fr)_220px]"
        >
          <div className="min-w-0">
            <h2
              id="savings-growth-heading"
              className="text-[15px] font-extrabold text-[var(--c-tertiary)]"
            >
              Savings growth
            </h2>
            <AnimatedLineChart
              label="Total saved across goals, last 12 weeks"
              points={growth.map((g) => ({ label: shortDate(g.date), value: g.savedCentavos }))}
              pace={growth.map((g) => ({ label: shortDate(g.date), value: g.paceCentavos }))}
              format={(v) => formatPHP(v)}
              height={200}
            />
            <p className="mt-1 flex items-center gap-4 text-[12px] font-semibold text-[var(--c-muted)]">
              <span className="flex items-center gap-1.5">
                <span className="h-1 w-5 rounded-full bg-[var(--c-secondary)]" aria-hidden="true" />{' '}
                Saved
              </span>
              <span className="flex items-center gap-1.5">
                <span
                  className="w-5 border-t-2 border-dashed border-[var(--c-muted)]"
                  aria-hidden="true"
                />{' '}
                Even pace to your deadlines
              </span>
            </p>
          </div>
          <div className="grid content-start gap-3">
            <div className="rounded-[16px] sk-well px-4 py-3">
              <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                Added in the last 7 days
              </p>
              <p className="text-[20px] font-extrabold text-[var(--c-secondary-ink)] tabular">
                {lastWeekAdded >= 0 ? '+' : '−'}
                {formatPHP(Math.abs(lastWeekAdded))}
              </p>
            </div>
            <div className="rounded-[16px] sk-well px-4 py-3">
              <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                {ahead >= 0 ? 'Ahead of pace' : 'Behind pace'}
              </p>
              <p className="text-[20px] font-extrabold text-[var(--c-tertiary)] tabular">
                {formatPHP(Math.abs(ahead))}
              </p>
            </div>
          </div>
        </motion.section>
      )}

      {goals.length === 0 ? (
        <section className="sk-card flex flex-col items-center gap-3 rounded-[24px] border bg-[var(--c-card)] p-10 text-center">
          <AlkansyaJar skin="bamboo" percentage={0} size={110} />
          <TactileShelf className="w-56" />
          <h2 className="mt-2 text-[17px] font-extrabold text-[var(--c-tertiary)]">
            Start your first alkansya
          </h2>
          <p className="max-w-sm text-[13px] font-semibold text-[var(--c-muted)]">
            Save for a trip, a gadget or an emergency buffer. Each deposit drops coins in.
          </p>
          <StitchButton onClick={onOpenCreateModal}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Create a goal</span>
          </StitchButton>
        </section>
      ) : (
        <ul className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {goals.map((goal, i) => {
            const pct = Math.min(100, goal.percentage);
            return (
              <motion.li
                key={goal.id}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...springSoft, delay: stagger(i, 0.07) }}
                className="sk-card flex flex-col overflow-hidden rounded-[24px] border bg-[var(--c-card)]"
              >
                {/* Shelf scene */}
                <div className="relative flex flex-col items-center bg-[var(--c-soft)] px-6 pt-5">
                  <button
                    type="button"
                    onClick={() => onSelectGoal(goal.id)}
                    aria-label={`Open ${goal.title}`}
                    className="cursor-pointer rounded-[16px] outline-none transition-transform hover:-translate-y-1 focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
                  >
                    <AlkansyaJar skin={goal.containerSkin} percentage={pct} size={118} />
                  </button>
                  <TactileShelf className="-mt-2 w-full" />
                  <span className="absolute right-4 top-4 rounded-full bg-[var(--c-card-pure)] px-2.5 py-1 text-[13px] font-extrabold text-[var(--c-tertiary)] sk-elevated tabular">
                    {goal.percentage}%
                  </span>
                </div>

                <div className="flex flex-1 flex-col gap-3 p-5">
                  <div>
                    <h2 className="text-[16px] font-extrabold leading-snug text-[var(--c-tertiary)] [overflow-wrap:anywhere]">
                      {goal.title}
                    </h2>
                    <p className="text-[14px] font-bold text-[var(--c-tertiary)] tabular">
                      {formatPHP(goal.savedCentavos)}{' '}
                      <span className="font-semibold text-[var(--c-muted)]">
                        of {formatPHP(goal.targetCentavos)}
                      </span>
                    </p>
                  </div>

                  <div
                    className="h-3 w-full overflow-hidden rounded-full sk-well"
                    aria-hidden="true"
                  >
                    <motion.div
                      className="h-full rounded-full bg-[var(--c-secondary)]"
                      style={{ boxShadow: 'inset 0 1px 0 var(--sk-highlight)' }}
                      initial={{ width: '0%' }}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 1, ease: [0.16, 1, 0.3, 1], delay: 0.2 + i * 0.07 }}
                    />
                  </div>

                  <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--c-muted)]">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    {formatDeadline(goal.deadline)} · {goal.daysLeft}{' '}
                    {goal.daysLeft === 1 ? 'day' : 'days'} left · {goal.backingAccount}
                  </p>

                  {goal.isCompleted ? (
                    <p className="flex items-center gap-2 rounded-[12px] bg-[var(--c-secondary-soft)] px-3 py-2 text-[13px] font-bold text-[var(--c-secondary-ink)]">
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Goal reached
                    </p>
                  ) : goal.isDeadlinePassed ? (
                    <p className="flex items-center gap-2 rounded-[12px] bg-[var(--c-alert-soft)] px-3 py-2 text-[13px] font-bold text-[var(--c-alert)]">
                      <AlertTriangle className="w-4 h-4" aria-hidden="true" /> The deadline has
                      passed
                    </p>
                  ) : goal.isOffPace ? (
                    <p className="rounded-[12px] bg-[var(--c-warning-soft)] px-3 py-2 text-[13px] font-semibold text-[var(--c-tertiary)]">
                      A bit behind: about{' '}
                      <strong className="tabular">{formatPHP(goal.requiredPerDayCentavos)}</strong>{' '}
                      a day gets you there.
                    </p>
                  ) : null}

                  <div className="mt-auto flex items-center gap-2 pt-1">
                    <StitchButton
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenDepositModal(goal.id)}
                      aria-label={`Deposit to ${goal.title}`}
                      className="flex-1"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      <span>Deposit</span>
                    </StitchButton>
                    <StitchButton
                      variant="outlined"
                      size="sm"
                      onClick={() => onSelectGoal(goal.id)}
                      aria-label={`Details for ${goal.title}`}
                    >
                      <span>Details</span>
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </StitchButton>
                  </div>
                </div>
              </motion.li>
            );
          })}

          <li>
            <button
              type="button"
              onClick={onOpenCreateModal}
              className="sk-press flex h-full min-h-[260px] w-full flex-col items-center justify-center gap-2 rounded-[24px] border-2 border-dashed border-[var(--c-border-strong)] bg-[var(--c-card-pure)]/50 p-8 text-center cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full sk-raised">
                <Plus className="w-6 h-6 text-[var(--c-primary-ink)]" aria-hidden="true" />
              </span>
              <span className="text-[15px] font-extrabold text-[var(--c-tertiary)]">New goal</span>
              <span className="text-[12px] font-semibold text-[var(--c-muted)]">
                Start another alkansya
              </span>
            </button>
          </li>
        </ul>
      )}
    </div>
  );
};
