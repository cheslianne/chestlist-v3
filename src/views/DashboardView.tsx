import React, { useState } from 'react';
import {
  AccountWallet,
  ChecklistItem,
  DebtItem,
  Expense,
  ExpenseCategory,
  FinancialHealthOverview,
  LifeNote,
  SavingsGoal,
} from '../types';
import { CountUpNumber } from '../components/CountUpNumber';
import { DonutChart } from '../components/DonutChart';
import {
  AlertTriangle,
  X,
  PlusCircle,
  PiggyBank,
  CreditCard,
  StickyNote,
  Wallet,
  Check,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import {
  DEFAULT_CATEGORIES,
  formatPHP,
  formatPrettyDate,
  computeChecklistProgress,
  resolveExpenseCategory,
} from '../api';
import { ChecklistMascot } from '../components/ChecklistMascot';

interface DashboardViewProps {
  userName?: string;
  financialHealth: FinancialHealthOverview;
  expenses: Expense[];
  categories?: ExpenseCategory[];
  savingsGoals: SavingsGoal[];
  debts: DebtItem[];
  accounts: AccountWallet[];
  checklist: ChecklistItem[];
  notes: LifeNote[];
  onOpenWallet: () => void;
  onQuickAction: (action: 'addExpense' | 'addSavings' | 'logPayment' | 'newNote') => void;
  onToggleChecklist: (id: string) => Promise<void>;
  onNavigateTab: (tab: 'budget' | 'savings' | 'debt' | 'notes') => void;
  onNavigateToChecklist?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  userName,
  financialHealth,
  expenses,
  categories = DEFAULT_CATEGORIES,
  savingsGoals,
  debts,
  accounts,
  checklist,
  notes,
  onOpenWallet,
  onQuickAction,
  onToggleChecklist,
  onNavigateTab,
  onNavigateToChecklist,
}) => {
  const [isWarningDismissed, setIsWarningDismissed] = useState(false);

  // Stagger index for cards
  const staggerStyle = (index: number) => ({
    animationDelay: `${index * 60}ms`,
  });

  // Checklist computed progress & mascot state
  const checklistProgress = computeChecklistProgress(checklist);

  // Nearest savings goal
  const nearestGoal = savingsGoals[0] || null;
  const goalPercent = nearestGoal
    ? (nearestGoal.percentage ??
      (nearestGoal.targetCentavos > 0
        ? Math.min(100, Math.round((nearestGoal.savedCentavos / nearestGoal.targetCentavos) * 100))
        : 0))
    : 0;

  // Donut data summary for mini widget using dynamic categories
  const totalSpentCentavos = financialHealth.budgetSpentCentavos;
  const categoryBuckets = new Map<
    string,
    { label: string; icon: string; color: string; amountCentavos: number }
  >();
  expenses.forEach((e) => {
    const matched =
      categories.find(
        (c) =>
          (e.categoryId && c.id === e.categoryId) ||
          c.label.toLowerCase() === e.category.toLowerCase() ||
          c.key.toLowerCase() === e.category.toLowerCase()
      ) || resolveExpenseCategory(e.category, e.categoryId);

    const existing = categoryBuckets.get(matched.id);
    if (existing) {
      existing.amountCentavos += e.amountCentavos;
    } else {
      categoryBuckets.set(matched.id, {
        label: matched.label,
        icon: matched.icon || '📦',
        color: matched.color || '#D3D3D8',
        amountCentavos: e.amountCentavos,
      });
    }
  });

  const donutSlices = Array.from(categoryBuckets.values()).map((bucket) => ({
    category: bucket.label,
    icon: bucket.icon,
    amountCentavos: bucket.amountCentavos,
    percentage:
      totalSpentCentavos > 0 ? Math.round((bucket.amountCentavos / totalSpentCentavos) * 100) : 0,
    color: bucket.color,
  }));

  const topSpendingSlice = [...donutSlices].sort((a, b) => b.amountCentavos - a.amountCentavos)[0] || null;

  const rawBudgetPercent =
    financialHealth.weeklyBudgetCentavos > 0
      ? Math.round(
          (financialHealth.budgetSpentCentavos / financialHealth.weeklyBudgetCentavos) * 100
        )
      : 0;
  const budgetProgressPercent = Math.min(100, Math.max(0, rawBudgetPercent));
  const isOverBudget =
    financialHealth.weeklyBudgetCentavos > 0 &&
    (financialHealth.budgetLeftCentavos < 0 ||
      financialHealth.budgetSpentCentavos > financialHealth.weeklyBudgetCentavos);
  const isTightBudget = !isOverBudget && rawBudgetPercent >= 80;

  const primaryReminder = (financialHealth.activeReminders && financialHealth.activeReminders.length > 0)
    ? financialHealth.activeReminders[0]
    : (financialHealth.dueSoonDebt
      ? {
          debt: financialHealth.dueSoonDebt,
          type: (financialHealth.dueSoonDebt.daysLeft === 0 ? 'due_today' : 'due_soon') as 'due_today' | 'due_soon',
          message: financialHealth.dueSoonDebt.daysLeft === 0
            ? `Due today: ${financialHealth.dueSoonDebt.title}.`
            : `Reminder: ${financialHealth.dueSoonDebt.title} (${formatPHP(financialHealth.dueSoonDebt.remainingCentavos)}) is due in ${financialHealth.dueSoonDebt.daysLeft} days.`,
        }
      : null);

  const firstName = userName?.trim() ? userName.trim().split(' ')[0] : 'there';

  const manilaHour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      hour: 'numeric',
      hour12: false,
    }).format(new Date())
  );
  const greetingPrefix =
    manilaHour < 12 ? 'Good morning' : manilaHour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="space-y-6 pb-20 md:pb-12 animate-in fade-in duration-300">
      {/* 1. Header greeting & week range */}
      <div
        className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 animate-in fade-up duration-300"
        style={staggerStyle(0)}
      >
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--color-text)] tracking-tight font-['Plus_Jakarta_Sans']">
            {greetingPrefix}, {firstName}.
          </h1>
          <p className="text-xs sm:text-sm text-[var(--color-muted)] mt-0.5">
            Week of <span className="font-semibold text-[var(--color-text)]">{financialHealth.weekRangeLabel}</span>
          </p>
        </div>
      </div>

      {/* 2. Dismissible warning / due banner */}
      {!isWarningDismissed && primaryReminder && (
        <div
          className={`p-4 rounded-[18px] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-in fade-up duration-300 ${
            primaryReminder.type === 'due_today'
              ? 'bg-rose-50/90 border border-rose-200 text-rose-950'
              : 'bg-amber-50/85 border border-amber-200 text-amber-950'
          }`}
          style={staggerStyle(1)}
          role="region"
          aria-label="Debt reminder banner"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                primaryReminder.type === 'due_today'
                  ? 'bg-rose-100 text-[var(--color-danger)]'
                  : 'bg-amber-100 text-[var(--color-warning)]'
              }`}
              aria-hidden="true"
            >
              <AlertTriangle className="w-4 h-4" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold">
                {primaryReminder.message}
              </p>
              <p className="text-xs opacity-85 hidden sm:block">
                {primaryReminder.type === 'due_today'
                  ? 'Due today — log your payment to keep your balance on track.'
                  : 'Log early to stay ahead of your due date.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => onQuickAction('logPayment')}
              className={`px-3.5 py-2 min-h-[38px] rounded-[10px] text-white text-xs font-semibold transition-colors cursor-pointer ${
                primaryReminder.type === 'due_today'
                  ? 'bg-[var(--color-danger)] hover:bg-[var(--color-danger-hover)]'
                  : 'bg-[var(--color-warning)] hover:opacity-90'
              }`}
            >
              Log payment
            </button>
            <button
              type="button"
              onClick={() => setIsWarningDismissed(true)}
              className="w-9 h-9 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-black/5 transition-colors cursor-pointer"
              aria-label="Dismiss reminder banner"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* 3. Large Financial Health Card */}
      <section
        aria-labelledby="financial-overview-heading"
        className="chest-card p-5 sm:p-7 animate-in fade-up duration-300 relative overflow-hidden"
        style={staggerStyle(2)}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5 pb-3 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--color-primary)] shadow-xs" aria-hidden="true" />
            <h2
              id="financial-overview-heading"
              className="text-base sm:text-lg font-bold text-[var(--color-text)]"
            >
              Financial overview
            </h2>
          </div>
          <span className="text-xs text-[var(--color-muted)] font-medium">
            This week
          </span>
        </div>

        {/* 3 Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Stat 1: Weekly budget left */}
          <div
            className={`p-4 rounded-[16px] border flex flex-col justify-between ${
              isOverBudget
                ? 'bg-rose-50/60 border-rose-200'
                : isTightBudget
                ? 'bg-amber-50/50 border-amber-200'
                : 'bg-[var(--color-surface)] border-[var(--color-border)]'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--color-muted)]">
                  {isOverBudget ? 'Over weekly budget' : 'Budget left'}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('budget')}
                  className="text-xs font-semibold text-[var(--color-primary)] hover:underline cursor-pointer"
                >
                  Open
                </button>
              </div>
              <div
                className={`text-2xl sm:text-3xl font-extrabold mt-1 tracking-tight tabular-numbers ${
                  isOverBudget ? 'text-[var(--color-danger)]' : 'text-[var(--color-text)]'
                }`}
              >
                {isOverBudget ? (
                  <>+{formatPHP(Math.max(0, financialHealth.budgetSpentCentavos - financialHealth.weeklyBudgetCentavos))}</>
                ) : (
                  <CountUpNumber centavos={financialHealth.budgetLeftCentavos} />
                )}
              </div>
              <p className="text-xs text-[var(--color-muted)] mt-0.5">
                of{' '}
                <span className="font-semibold text-[var(--color-text)] tabular-numbers">
                  {formatPHP(financialHealth.weeklyBudgetCentavos)}
                </span>{' '}
                weekly allowance
              </p>
            </div>

            <div className="mt-4">
              <div
                role="progressbar"
                aria-label="Weekly budget usage"
                aria-valuenow={budgetProgressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="w-full bg-slate-200/80 rounded-full h-2 overflow-hidden"
              >
                <div
                  className={`h-full rounded-full transition-[width,background-color] duration-500 ${
                    isOverBudget
                      ? 'bg-[var(--color-danger)]'
                      : isTightBudget
                      ? 'bg-[var(--color-warning)]'
                      : 'bg-[var(--color-primary)]'
                  }`}
                  style={{ width: `${budgetProgressPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--color-muted)] mt-1.5 tabular-numbers">
                <span>{formatPHP(financialHealth.budgetSpentCentavos)} spent</span>
                <span className={isOverBudget ? 'font-semibold text-[var(--color-danger)]' : ''}>
                  {rawBudgetPercent}% used
                </span>
              </div>
            </div>
          </div>

          {/* Stat 2: Total saved */}
          <div className="p-4 rounded-[16px] bg-[var(--color-surface)] border border-[var(--color-border)] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--color-muted)]">
                  Total saved
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('savings')}
                  className="text-xs font-semibold text-[var(--color-primary)] hover:underline cursor-pointer"
                >
                  Goals
                </button>
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-[var(--color-success)] mt-1 tracking-tight tabular-numbers">
                <CountUpNumber centavos={financialHealth.totalSavedCentavos} />
              </div>
              <p className="text-xs text-[var(--color-muted)] mt-0.5">
                across{' '}
                <span className="font-semibold text-[var(--color-text)]">
                  {financialHealth.savingsGoalsCount}{' '}
                  {financialHealth.savingsGoalsCount === 1 ? 'goal' : 'goals'}
                </span>
              </p>
            </div>

            <div className="mt-4 pt-2 border-t border-[var(--color-border)]/60 flex items-center justify-between gap-2 text-xs">
              <span className="text-[var(--color-muted)]">Nearest goal</span>
              <span className="font-semibold text-[var(--color-text)] truncate">
                {nearestGoal ? `${nearestGoal.emoji || '✨'} ${goalPercent}% ready` : 'No goals yet'}
              </span>
            </div>
          </div>

          {/* Stat 3: Total debt remaining */}
          <div className="p-4 rounded-[16px] bg-[var(--color-surface)] border border-[var(--color-border)] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--color-muted)]">
                  Debt remaining
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('debt')}
                  className="text-xs font-semibold text-[var(--color-primary)] hover:underline cursor-pointer"
                >
                  Details
                </button>
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-[var(--color-danger)] mt-1 tracking-tight tabular-numbers">
                <CountUpNumber centavos={financialHealth.totalDebtCentavos} />
              </div>
              <p className="text-xs text-[var(--color-muted)] mt-0.5">
                <span className="font-semibold text-[var(--color-text)]">
                  {financialHealth.activeDebtsCount} active{' '}
                  {financialHealth.activeDebtsCount === 1 ? 'debt' : 'debts'}
                </span>
              </p>
            </div>

            <div className="mt-4 pt-2 border-t border-[var(--color-border)]/60 flex items-center justify-between gap-2 text-xs">
              <span className="text-[var(--color-muted)]">Upcoming due</span>
              <span
                className={`font-semibold tabular-numbers truncate ${
                  financialHealth.dueSoonDebt
                    ? 'text-[var(--color-warning)]'
                    : 'text-[var(--color-success)]'
                }`}
              >
                {financialHealth.dueSoonDebt
                  ? `In ${financialHealth.dueSoonDebt.daysLeft}d (${formatPHP(financialHealth.dueSoonDebt.remainingCentavos)})`
                  : 'All settled'}
              </span>
            </div>
          </div>
        </div>

        {/* Footer with "All accounts" and "Open wallet" button */}
        <div className="mt-6 pt-4 border-t border-[var(--color-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-full bg-[var(--color-container)] flex items-center justify-center text-[var(--color-primary)] shrink-0"
              aria-hidden="true"
            >
              <Wallet className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs text-[var(--color-muted)] block">All accounts balance</span>
              <span className="text-base font-bold text-[var(--color-text)] tabular-numbers">
                <CountUpNumber centavos={financialHealth.allAccountsTotalCentavos} />
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenWallet}
            className="chest-button-secondary px-4 py-2 min-h-[40px] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer self-start sm:self-auto"
          >
            <Wallet className="w-4 h-4 text-[var(--color-primary)]" strokeWidth={1.75} aria-hidden="true" />
            <span>Open wallet</span>
          </button>
        </div>
      </section>

      {/* 4. Quick Actions */}
      <section aria-labelledby="quick-actions-heading" className="space-y-2.5 animate-in fade-up duration-300" style={staggerStyle(3)}>
        <h2
          id="quick-actions-heading"
          className="text-sm font-bold text-[var(--color-text)]"
        >
          Quick actions
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Add expense */}
          <button
            type="button"
            onClick={() => onQuickAction('addExpense')}
            className="chest-card p-4 text-left hover:border-[var(--color-primary)] hover:-translate-y-0.5 transition-[border-color,transform,box-shadow] cursor-pointer group flex flex-col justify-between min-h-[110px]"
          >
            <div
              className="w-9 h-9 rounded-[12px] bg-[var(--color-container)] text-[var(--color-primary)] flex items-center justify-center"
              aria-hidden="true"
            >
              <PlusCircle className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div>
              <p className="text-sm font-bold text-[var(--color-text)]">Add expense</p>
              <p className="text-xs text-[var(--color-muted)]">Log snack, fare, or load</p>
            </div>
          </button>

          {/* Add savings */}
          <button
            type="button"
            onClick={() => onQuickAction('addSavings')}
            className="chest-card p-4 text-left hover:border-[var(--color-success)] hover:-translate-y-0.5 transition-[border-color,transform,box-shadow] cursor-pointer group flex flex-col justify-between min-h-[110px]"
          >
            <div
              className="w-9 h-9 rounded-[12px] bg-emerald-50 text-[var(--color-success)] flex items-center justify-center"
              aria-hidden="true"
            >
              <PiggyBank className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div>
              <p className="text-sm font-bold text-[var(--color-text)]">Add savings</p>
              <p className="text-xs text-[var(--color-muted)]">Deposit to a fund goal</p>
            </div>
          </button>

          {/* Log payment */}
          <button
            type="button"
            onClick={() => onQuickAction('logPayment')}
            className="chest-card p-4 text-left hover:border-[#2156DA] hover:-translate-y-0.5 transition-[border-color,transform,box-shadow] cursor-pointer group flex flex-col justify-between min-h-[110px]"
          >
            <div
              className="w-9 h-9 rounded-[12px] bg-sky-50 text-[#2156DA] flex items-center justify-center"
              aria-hidden="true"
            >
              <CreditCard className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div>
              <p className="text-sm font-bold text-[var(--color-text)]">Log payment</p>
              <p className="text-xs text-[var(--color-muted)]">Settle a due balance</p>
            </div>
          </button>

          {/* New note */}
          <button
            type="button"
            onClick={() => onQuickAction('newNote')}
            className="chest-card p-4 text-left hover:border-[#7C3AED] hover:-translate-y-0.5 transition-[border-color,transform,box-shadow] cursor-pointer group flex flex-col justify-between min-h-[110px]"
          >
            <div
              className="w-9 h-9 rounded-[12px] bg-purple-50 text-[#7C3AED] flex items-center justify-center"
              aria-hidden="true"
            >
              <StickyNote className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div>
              <p className="text-sm font-bold text-[var(--color-text)]">New note</p>
              <p className="text-xs text-[var(--color-muted)]">Reflection or quick tip</p>
            </div>
          </button>
        </div>
      </section>

      {/* 5. Mini Widgets Grid: Spending donut, Nearest savings goal, Today's checklist progress */}
      <div
        className="grid grid-cols-1 md:grid-cols-3 gap-6 animate-in fade-up duration-300"
        style={staggerStyle(4)}
      >
        {/* Widget 1: Spending Donut mini preview */}
        <section
          aria-labelledby="dashboard-spending-heading"
          className="chest-card p-5 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-border)]">
            <h2
              id="dashboard-spending-heading"
              className="text-sm font-bold text-[var(--color-text)]"
            >
              Spending breakdown
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('budget')}
              className="text-xs text-[var(--color-primary)] font-semibold hover:underline inline-flex items-center cursor-pointer py-1"
            >
              <span>Budget view</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="py-3 flex items-center justify-center">
            <DonutChart slices={donutSlices} totalCentavos={totalSpentCentavos} />
          </div>

          <div className="pt-2.5 border-t border-[var(--color-border)]/60 text-xs text-center text-[var(--color-muted)]">
            {topSpendingSlice ? (
              <>
                Top category:{' '}
                <span className="font-semibold text-[var(--color-text)] tabular-numbers">
                  {topSpendingSlice.category} ({formatPHP(topSpendingSlice.amountCentavos)})
                </span>
              </>
            ) : (
              <span>No expenses logged this week</span>
            )}
          </div>
        </section>

        {/* Widget 2: Nearest Savings Goal */}
        <section
          aria-labelledby="dashboard-goal-heading"
          className="chest-card p-5 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-border)]">
            <h2
              id="dashboard-goal-heading"
              className="text-sm font-bold text-[var(--color-text)]"
            >
              Nearest savings goal
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('savings')}
              className="text-xs text-[var(--color-primary)] font-semibold hover:underline inline-flex items-center cursor-pointer py-1"
            >
              <span>All goals</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {nearestGoal ? (
            <>
              <div className="py-4 space-y-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="text-3xl p-2 rounded-[14px] bg-[var(--color-container)]/40 shrink-0"
                    aria-hidden="true"
                  >
                    {nearestGoal.emoji || '✨'}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[var(--color-text)] truncate">
                      {nearestGoal.title}
                    </h3>
                    <p className="text-xs text-[var(--color-muted)]">
                      Deadline: {nearestGoal.deadline ? formatPrettyDate(nearestGoal.deadline) : 'Not set'}
                    </p>
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline justify-between text-xs mb-1.5">
                    <span className="font-bold text-[var(--color-success)] tabular-numbers">
                      {formatPHP(nearestGoal.savedCentavos)}
                    </span>
                    <span className="text-[var(--color-muted)] tabular-numbers">
                      of {formatPHP(nearestGoal.targetCentavos)}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`${nearestGoal.title} savings progress`}
                    aria-valuenow={goalPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden"
                  >
                    <div
                      className="h-full rounded-full bg-[var(--color-success)] transition-[width] duration-500"
                      style={{ width: `${goalPercent}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-[var(--color-muted)] mt-1.5 text-right font-medium tabular-numbers">
                    {goalPercent}% saved
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onQuickAction('addSavings')}
                className="chest-button-secondary w-full py-2.5 px-3 min-h-[40px] text-xs font-semibold cursor-pointer text-center"
              >
                Deposit to this goal
              </button>
            </>
          ) : (
            <div className="py-6 text-center space-y-3 my-auto">
              <div
                className="w-12 h-12 rounded-2xl bg-[var(--color-container)]/50 text-[var(--color-primary)] flex items-center justify-center mx-auto"
                aria-hidden="true"
              >
                <PiggyBank className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-bold text-[var(--color-text)]">No savings goals yet</p>
                <p className="text-xs text-[var(--color-muted)] mt-0.5">
                  Start an Alkansya or target fund to track your pace.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('savings')}
                className="chest-button-secondary w-full py-2.5 px-3 min-h-[40px] text-xs font-semibold cursor-pointer text-center"
              >
                Create a savings goal
              </button>
            </div>
          )}
        </section>

        {/* Widget 3: Today's Checklist Progress & Mascot */}
        <section
          aria-labelledby="dashboard-checklist-heading"
          className="chest-card p-5 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-border)]">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--color-primary)]" aria-hidden="true" />
                <h2
                  id="dashboard-checklist-heading"
                  className="text-sm font-bold text-[var(--color-text)]"
                >
                  Today&apos;s checklist
                </h2>
              </div>
              <span className="text-xs font-semibold text-[var(--color-primary)] tabular-numbers">
                {checklistProgress.label}
              </span>
            </div>

            {/* Mini Mascot Preview with state mapping & caption */}
            <div className="py-3 px-2.5 bg-[var(--color-surface)] rounded-[14px] mt-3 flex items-center gap-3 border border-[var(--color-border)]/70">
              <div className="shrink-0 pointer-events-none" aria-hidden="true">
                <ChecklistMascot
                  progress={checklistProgress}
                  size="sm"
                  showProgressBar={false}
                />
              </div>
              <div className="flex-1 min-w-0 pr-1">
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="text-xs font-bold text-[var(--color-text)] font-['Plus_Jakarta_Sans']">
                    Chest mascot
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--color-muted)] tabular-numbers">
                    Stage {checklistProgress.mascotState}/5
                  </span>
                </div>
                <p className="text-[11px] font-medium text-[var(--color-muted)] line-clamp-2 leading-snug">
                  &ldquo;{checklistProgress.mascotCaption}&rdquo;
                </p>
                {/* Mini progress bar */}
                <div
                  role="progressbar"
                  aria-label="Checklist completion progress"
                  aria-valuenow={checklistProgress.percentage}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden mt-1.5"
                >
                  <div
                    className="h-full bg-[var(--color-primary)] rounded-full transition-[width] duration-300"
                    style={{ width: `${checklistProgress.percentage}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Preview of top items (semantic buttons — no nested interactive containers) */}
            {checklist.length === 0 ? (
              <p className="py-4 text-xs text-[var(--color-muted)] text-center">
                No tasks on your checklist yet.
              </p>
            ) : (
              <ul className="py-2.5 space-y-1">
                {checklist.slice(0, 3).map((item) => {
                  const isDone = item.status === 'Done' || !!item.completed;
                  const label = item.title || item.text || 'Untitled task';
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isDone}
                        onClick={() => void onToggleChecklist(item.id)}
                        className="w-full text-left flex items-center gap-2.5 px-2 py-2 min-h-[38px] rounded-[10px] hover:bg-[var(--color-surface)] transition-colors cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className={`w-4 h-4 rounded-full border flex items-center justify-center transition-colors shrink-0 ${
                            isDone
                              ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-white'
                              : 'border-[var(--color-muted)] bg-white'
                          }`}
                        >
                          {isDone && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                        <span
                          className={`text-xs truncate flex-1 ${
                            isDone
                              ? 'line-through text-[var(--color-muted)]'
                              : 'text-[var(--color-text)] font-medium'
                          }`}
                        >
                          {label}
                        </span>
                        <span
                          className="text-[10px] px-2 py-0.5 rounded-full shrink-0 font-semibold"
                          style={{
                            backgroundColor:
                              item.category === 'School Activity' ? '#C9B8EA' : '#EFECE6',
                            color: '#2B1C20',
                          }}
                        >
                          {item.category === 'School Activity' ? 'School' : 'General'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (onNavigateToChecklist) onNavigateToChecklist();
              else onNavigateTab('notes');
            }}
            className="pt-2.5 mt-1 border-t border-[var(--color-border)]/60 w-full flex items-center justify-between text-xs text-[var(--color-primary)] font-semibold hover:underline cursor-pointer min-h-[36px]"
          >
            <span>Open checklist in Notes</span>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </section>
      </div>
    </div>
  );
};
