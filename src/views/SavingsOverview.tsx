import React from 'react';
import { AccountWallet, SavingsGoal } from '../types';
import { formatPHP } from '../api';
import { ContainerIllustration } from '../components/ContainerIllustration';
import { ChestIcon } from '../components/Navbar';
import { Plus, Wallet, AlertTriangle, Clock, ChevronRight, CheckCircle2 } from 'lucide-react';

interface SavingsOverviewProps {
  goals: SavingsGoal[];
  accounts: AccountWallet[];
  totalSavedCentavos: number;
  onSelectGoal: (goalId: string) => void;
  onOpenCreateModal: () => void;
  onOpenDepositModal: (goalId: string) => void;
  onOpenWallet: () => void;
}

export const SavingsOverview: React.FC<SavingsOverviewProps> = ({
  goals,
  totalSavedCentavos,
  onSelectGoal,
  onOpenCreateModal,
  onOpenDepositModal,
  onOpenWallet,
}) => {
  const formatDeadline = (dateStr: string) => {
    try {
      const [year, month, day] = dateStr.split('-').map(Number);
      const d = new Date(year, month - 1, day);
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  const formatDaysLeft = (daysLeft: number, isCompleted?: boolean) => {
    if (isCompleted) return 'Completed';
    if (daysLeft < 0) return 'Deadline passed';
    if (daysLeft === 0) return 'Due today';
    return `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`;
  };

  return (
    <div className="space-y-6 pb-20 md:pb-12 animate-in fade-in duration-300">
      {/* Header: "Savings", a "View wallet" link, and the total saved across goals */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--color-border)]">
        <div>
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--color-text)] tracking-tight font-['Plus_Jakarta_Sans']">
              Savings
            </h1>
            <button
              type="button"
              onClick={onOpenWallet}
              className="text-xs font-semibold text-[var(--color-primary)] hover:underline flex items-center gap-1.5 cursor-pointer bg-[var(--color-container)]/50 px-3 py-1.5 rounded-full border border-[var(--color-border)] transition-colors"
            >
              <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>View wallet</span>
            </button>
          </div>
          <p className="text-xs sm:text-sm text-[var(--color-muted)] mt-1">
            Total saved across goals:{' '}
            <span className="font-extrabold text-[var(--color-success)] tabular-numbers">
              {formatPHP(totalSavedCentavos)}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenCreateModal}
          className="chest-button-primary px-4 py-2.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto min-h-[40px]"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New savings goal</span>
        </button>
      </div>

      {/* Empty State */}
      {goals.length === 0 ? (
        <div className="chest-card p-10 sm:p-12 flex flex-col items-center justify-center text-center bg-white">
          <div className="w-16 h-16 rounded-[20px] bg-[var(--color-container)] flex items-center justify-center text-[var(--color-primary)] mb-3 border border-[var(--color-border)]">
            <ChestIcon className="w-8 h-8 text-[var(--color-primary)]" />
          </div>
          <h2 className="text-base font-bold text-[var(--color-text)]">
            No savings goals yet. Let's start your first one.
          </h2>
          <p className="text-xs text-[var(--color-muted)] max-w-sm mt-1">
            Create an earmarked goal for trips, gadgets, or an emergency savings buffer.
          </p>
          <button
            type="button"
            onClick={onOpenCreateModal}
            className="chest-button-primary mt-4 px-5 py-2.5 text-xs font-semibold flex items-center gap-2 cursor-pointer min-h-[40px]"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Create your first goal</span>
          </button>
        </div>
      ) : (
        /* Goals Grid: 3 columns desktop, 2 tablet, 1 mobile */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {goals.map((goal) => {
            const clampedPct = Math.min(100, Math.max(0, goal.percentage));

            return (
              <article
                key={goal.id}
                className="chest-card flex flex-col justify-between hover:border-[var(--color-primary)]/60 hover:shadow-md transition-[border-color,box-shadow] duration-200 group bg-white overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => onSelectGoal(goal.id)}
                  className="text-left w-full p-5 sm:p-6 pb-4 flex-1 flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)] rounded-t-[20px]"
                >
                  {/* Top: Jar illustration + Title & Target */}
                  <div className="flex items-center gap-4 w-full">
                    <div className="w-[104px] h-[104px] sm:w-[116px] sm:h-[116px] shrink-0 flex items-center justify-center bg-[var(--color-surface)] rounded-[18px] border border-[var(--color-border)] p-1 group-hover:scale-[1.03] transition-transform duration-200">
                      <ContainerIllustration
                        skin={goal.containerSkin}
                        percentage={goal.percentage}
                        size="small"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-lg shrink-0" aria-hidden="true">
                          {goal.emoji || '✨'}
                        </span>
                        <h2 className="text-base font-bold text-[var(--color-text)] truncate">
                          {goal.title}
                        </h2>
                      </div>

                      {/* "₱3,200 of ₱5,000" */}
                      <p className="text-sm font-bold text-[var(--color-text)] tabular-numbers mt-1">
                        {formatPHP(goal.savedCentavos)}{' '}
                        <span className="text-xs font-normal text-[var(--color-muted)]">
                          of {formatPHP(goal.targetCentavos)}
                        </span>
                      </p>

                      {/* Backing Account */}
                      <p className="text-xs text-[var(--color-muted)] mt-1 flex items-center gap-1 truncate">
                        <Wallet className="w-3 h-3 text-[var(--color-muted)] shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          Backed in: <strong className="text-[var(--color-text)]">{goal.backingAccount}</strong>
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Progress bar with percentage */}
                  <div className="mt-4 space-y-1.5 w-full">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--color-muted)]">Progress</span>
                      <span className="font-bold text-[var(--color-text)] tabular-numbers">
                        {goal.percentage}%
                      </span>
                    </div>

                    <div
                      role="progressbar"
                      aria-valuenow={clampedPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${goal.title} savings progress`}
                      className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden"
                    >
                      <div
                        className="h-full rounded-full transition-[width] duration-700"
                        style={{
                          width: `${clampedPct}%`,
                          backgroundColor: goal.isCompleted
                            ? 'var(--color-success)'
                            : 'var(--color-primary)',
                        }}
                      />
                    </div>
                  </div>

                  {/* Deadline & days left info */}
                  <div className="mt-3 flex items-center justify-between text-xs text-[var(--color-muted)] w-full">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Clock className="w-3.5 h-3.5 text-[var(--color-muted)] shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        Deadline: {formatDeadline(goal.deadline)} · {formatDaysLeft(goal.daysLeft, goal.isCompleted)}
                      </span>
                    </div>
                  </div>

                  {/* Off-pace Warning Chip */}
                  {goal.isOffPace && !goal.isCompleted && !goal.isDeadlinePassed && (
                    <div className="mt-3 w-full p-2.5 rounded-[12px] bg-amber-50 border border-amber-300/80 text-amber-950 text-xs flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-[var(--color-warning)] shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-semibold text-[var(--color-warning)]">A little behind pace</p>
                        <p className="text-[11px] text-amber-950 mt-0.5">
                          Aim for about{' '}
                          <strong className="tabular-numbers">{formatPHP(goal.requiredPerDayCentavos)}</strong> per day.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Deadline Passed Chip */}
                  {goal.isDeadlinePassed && !goal.isCompleted && (
                    <div className="mt-3 w-full p-2.5 rounded-[12px] bg-rose-50 border border-rose-200 text-[var(--color-danger)] text-xs flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="font-semibold">Deadline has passed</span>
                    </div>
                  )}

                  {/* Completed Chip */}
                  {goal.isCompleted && (
                    <div className="mt-3 w-full p-2.5 rounded-[12px] bg-emerald-50 border border-emerald-200 text-[var(--color-success)] text-xs flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="font-semibold">Goal target reached!</span>
                    </div>
                  )}
                </button>

                {/* Bottom Row: View details + always-discoverable Deposit button */}
                <div className="px-5 sm:px-6 py-3 border-t border-[var(--color-border)]/70 bg-[var(--color-surface)]/40 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectGoal(goal.id)}
                    className="text-xs text-[var(--color-primary)] font-semibold flex items-center gap-1 hover:underline cursor-pointer py-1"
                  >
                    <span>View details</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenDepositModal(goal.id)}
                    className="px-3 py-1.5 min-h-[36px] rounded-[10px] bg-[var(--color-container)] hover:bg-[var(--color-primary)] hover:text-white text-[var(--color-text)] text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1 border border-[var(--color-border)]"
                    aria-label={`Deposit to ${goal.title}`}
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Deposit</span>
                  </button>
                </div>
              </article>
            );
          })}

          {/* Final Dashed Card: "Add savings" */}
          <button
            type="button"
            onClick={onOpenCreateModal}
            className="border-2 border-dashed border-[var(--color-border)] hover:border-[var(--color-primary)] rounded-[20px] p-8 flex flex-col items-center justify-center text-center group cursor-pointer transition-[border-color,background-color] duration-200 bg-white/60 hover:bg-white min-h-[220px]"
          >
            <div className="w-12 h-12 rounded-full bg-[var(--color-container)]/60 group-hover:bg-[var(--color-container)] text-[var(--color-primary)] flex items-center justify-center transition-colors mb-2">
              <Plus className="w-6 h-6" strokeWidth={2} aria-hidden="true" />
            </div>
            <h2 className="text-base font-bold text-[var(--color-text)] group-hover:text-[var(--color-primary)] transition-colors">
              Add savings
            </h2>
            <p className="text-xs text-[var(--color-muted)] mt-1 max-w-[200px]">
              Start a new savings goal
            </p>
          </button>
        </div>
      )}
    </div>
  );
};

