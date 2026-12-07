import React, { useMemo, useState } from 'react';
import {
  AccountWallet,
  CategoryConfig,
  CategoryName,
  Expense,
  ExpenseCategory,
  FinancialHealthOverview,
} from '../types';
import { AddExpenseForm } from '../components/AddExpenseForm';
import { CategoryLimitsGrid } from '../components/CategoryLimitsGrid';
import { ExpensesList } from '../components/ExpensesList';
import { DonutChart, DonutSlice } from '../components/DonutChart';
import { WeeklyBarChart } from '../components/WeeklyBarChart';
import { WeeklyRecapModal } from '../components/WeeklyRecapModal';
import {
  CATEGORY_PASTEL_SWATCHES,
  DEFAULT_CATEGORIES,
  formatManilaDateOffset,
  formatPHP,
  getCurrentWeekRange,
  resolveExpenseCategory,
} from '../api';
import {
  AlertOctagon,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  History,
  Sparkles,
} from 'lucide-react';

interface CategoryWithUsage extends CategoryConfig {
  spentCentavos: number;
  percent: number;
}

interface BudgetViewProps {
  financialHealth: FinancialHealthOverview;
  expenses: Expense[];
  categories?: ExpenseCategory[];
  useSubcategories?: boolean;
  categoryLimits: CategoryWithUsage[];
  accounts?: AccountWallet[];
  onAddExpense: (expense: {
    title: string;
    amountCentavos: number;
    category: CategoryName;
    categoryId?: string;
    subcategoryId?: string | null;
    subcategoryLabel?: string | null;
    categoryConfidence?: number | null;
    subcategoryConfidence?: number | null;
    categoryUserConfirmed?: boolean;
    date: string;
    account?: string;
  }) => Promise<void>;
  onUpdateExpense: (id: string, updates: Partial<Expense>) => Promise<void>;
  onDeleteExpense: (id: string) => Promise<void>;
  onSetCategoryLimit?: (categoryIdOrKey: string, limitCentavos: number) => Promise<void>;
  onRemoveCategoryLimit?: (categoryIdOrKey: string) => Promise<void>;
  onSubcategoryCreated?: () => Promise<void>;
  onOpenManageCategories?: () => void;
  showToast?: (message: string) => void;
}

export const BudgetView: React.FC<BudgetViewProps> = ({
  financialHealth,
  expenses,
  categories = DEFAULT_CATEGORIES,
  useSubcategories = true,
  categoryLimits,
  accounts = [],
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
  onSetCategoryLimit,
  onRemoveCategoryLimit,
  onSubcategoryCreated,
  onOpenManageCategories,
  showToast,
}) => {
  const [isRecapOpen, setIsRecapOpen] = useState(false);
  const [chartViewMode, setChartViewMode] = useState<'category' | 'subcategory'>('category');
  const [selectedBreakdownCatId, setSelectedBreakdownCatId] = useState<string>('');
  const [selectedCategoryFilterId, setSelectedCategoryFilterId] = useState<string | null>(null);

  const activeCategories = useMemo(
    () => categories.filter((c) => !c.isArchived),
    [categories]
  );

  const totalSpentCentavos = financialHealth.budgetSpentCentavos;

  // Group expenses by primary category using dynamic categories + fallback resolution
  const primaryCategoryTotals = useMemo(() => {
    const map = new Map<
      string,
      { cat: { id: string; label: string; icon: string; color: string }; amountCentavos: number }
    >();

    for (const e of expenses) {
      const matched =
        categories.find(
          (c) =>
            (e.categoryId && c.id === e.categoryId) ||
            c.label.toLowerCase() === e.category.toLowerCase() ||
            c.key.toLowerCase() === e.category.toLowerCase()
        ) || resolveExpenseCategory(e.category, e.categoryId);

      const key = matched.id;
      const existing = map.get(key);
      if (existing) {
        existing.amountCentavos += e.amountCentavos;
      } else {
        map.set(key, {
          cat: {
            id: matched.id,
            label: matched.label,
            icon: matched.icon || '📦',
            color: matched.color || '#D3D3D8',
          },
          amountCentavos: e.amountCentavos,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.amountCentavos - a.amountCentavos);
  }, [expenses, categories]);

  const effectiveBreakdownCatId = useMemo(() => {
    if (
      selectedBreakdownCatId &&
      activeCategories.some((c) => c.id === selectedBreakdownCatId)
    ) {
      return selectedBreakdownCatId;
    }
    if (primaryCategoryTotals.length > 0) {
      return primaryCategoryTotals[0].cat.id;
    }
    return activeCategories[0]?.id || '';
  }, [selectedBreakdownCatId, activeCategories, primaryCategoryTotals]);

  const effectiveChartMode = useSubcategories ? chartViewMode : 'category';

  const { donutSlices, chartTotalCentavos } = useMemo<{
    donutSlices: DonutSlice[];
    chartTotalCentavos: number;
  }>(() => {
    if (effectiveChartMode === 'category') {
      const slices: DonutSlice[] = primaryCategoryTotals.map(({ cat, amountCentavos }) => ({
        category: cat.label,
        categoryId: cat.id,
        icon: cat.icon,
        amountCentavos,
        percentage:
          totalSpentCentavos > 0 ? Math.round((amountCentavos / totalSpentCentavos) * 100) : 0,
        color: cat.color,
      }));
      return { donutSlices: slices, chartTotalCentavos: totalSpentCentavos };
    }

    // Subcategory breakdown for selected primary category
    const chosenCat =
      categories.find((c) => c.id === effectiveBreakdownCatId) ||
      activeCategories[0] ||
      DEFAULT_CATEGORIES[0];

    const matchingExpenses = expenses.filter((e) => {
      const matched =
        categories.find(
          (c) =>
            (e.categoryId && c.id === e.categoryId) ||
            c.label.toLowerCase() === e.category.toLowerCase() ||
            c.key.toLowerCase() === e.category.toLowerCase()
        ) || resolveExpenseCategory(e.category, e.categoryId);
      return matched.id === chosenCat.id;
    });

    const catTotal = matchingExpenses.reduce((sum, e) => sum + e.amountCentavos, 0);
    const subTotals = new Map<string, number>();
    for (const e of matchingExpenses) {
      const subName = e.subcategoryLabel?.trim() || 'No subcategory';
      subTotals.set(subName, (subTotals.get(subName) || 0) + e.amountCentavos);
    }

    const slices: DonutSlice[] = Array.from(subTotals.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([subName, amountCentavos], idx) => ({
        category: subName,
        amountCentavos,
        percentage: catTotal > 0 ? Math.round((amountCentavos / catTotal) * 100) : 0,
        color:
          idx === 0
            ? chosenCat.color
            : CATEGORY_PASTEL_SWATCHES[(idx + 2) % CATEGORY_PASTEL_SWATCHES.length],
      }));

    return { donutSlices: slices, chartTotalCentavos: catTotal };
  }, [
    effectiveChartMode,
    primaryCategoryTotals,
    totalSpentCentavos,
    categories,
    activeCategories,
    effectiveBreakdownCatId,
    expenses,
  ]);

  const breakdownCategories = useMemo(() => {
    const withSpending = primaryCategoryTotals.map((p) => ({
      id: p.cat.id,
      label: p.cat.label,
      icon: p.cat.icon,
    }));
    const withSpendingIds = new Set(withSpending.map((c) => c.id));
    const remaining = activeCategories
      .filter((c) => !withSpendingIds.has(c.id))
      .map((c) => ({ id: c.id, label: c.label, icon: c.icon }));
    return [...withSpending, ...remaining];
  }, [primaryCategoryTotals, activeCategories]);

  const activeCategoryFilter = useMemo(() => {
    if (!selectedCategoryFilterId) return null;
    const fromTotals = primaryCategoryTotals.find(
      (p) => p.cat.id === selectedCategoryFilterId
    );
    if (fromTotals) {
      return {
        id: fromTotals.cat.id,
        label: fromTotals.cat.label,
        icon: fromTotals.cat.icon,
      };
    }
    const fromAll = categories.find((c) => c.id === selectedCategoryFilterId);
    if (fromAll) {
      return { id: fromAll.id, label: fromAll.label, icon: fromAll.icon };
    }
    return null;
  }, [selectedCategoryFilterId, primaryCategoryTotals, categories]);

  const {
    hasWeeklyBudget,
    rawSpentPercent,
    barWidthPercent,
    isOverBudget,
    isTightBudget,
    overAmountCentavos,
    daysLeftInWeek,
    dailySafeSpendCentavos,
  } = useMemo(() => {
    const budget = financialHealth.weeklyBudgetCentavos;
    const spent = financialHealth.budgetSpentCentavos;
    const left = financialHealth.budgetLeftCentavos;
    const hasBudget = budget > 0;
    const rawPct = hasBudget ? Math.round((spent / budget) * 100) : 0;
    const clampedPct = Math.min(100, Math.max(0, rawPct));
    const over = hasBudget && (left < 0 || spent > budget);
    const tight = hasBudget && !over && rawPct >= 80;
    const overAmt = over ? Math.max(0, spent - budget) : 0;

    // Days left in the current Mon–Sun week (inclusive of today)
    const todayStr = formatManilaDateOffset(0);
    const weekDays = getCurrentWeekRange().days;
    const todayIdx = weekDays.findIndex((d) => d.dateStr === todayStr);
    const daysLeft = todayIdx >= 0 ? Math.max(1, 7 - todayIdx) : 1;
    const safePerDay = hasBudget && left > 0 ? Math.floor(left / daysLeft) : 0;

    return {
      hasWeeklyBudget: hasBudget,
      rawSpentPercent: rawPct,
      barWidthPercent: clampedPct,
      isOverBudget: over,
      isTightBudget: tight,
      overAmountCentavos: overAmt,
      daysLeftInWeek: daysLeft,
      dailySafeSpendCentavos: safePerDay,
    };
  }, [
    financialHealth.weeklyBudgetCentavos,
    financialHealth.budgetSpentCentavos,
    financialHealth.budgetLeftCentavos,
  ]);

  return (
    <div className="space-y-7 pb-20 md:pb-12 animate-in fade-in duration-300">
      {/* 1. Header with Week Range and "Past weeks" button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--color-border)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--color-text)] tracking-tight font-['Plus_Jakarta_Sans']">
              Weekly budget
            </h1>
            {hasWeeklyBudget && (
              <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--color-container)] text-[var(--color-primary)] tabular-numbers">
                {formatPHP(financialHealth.weeklyBudgetCentavos)} allowance
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-[var(--color-muted)] mt-1">
            <Calendar className="w-3.5 h-3.5 text-[var(--color-muted)] shrink-0" aria-hidden="true" />
            <span>{financialHealth.weekRangeLabel}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsRecapOpen(true)}
            className="chest-button-secondary px-3.5 py-2 min-h-[40px] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <History className="w-4 h-4 text-[var(--color-primary)]" strokeWidth={1.75} aria-hidden="true" />
            <span>Past weeks</span>
          </button>
        </div>
      </div>

      {/* 2. Weekly Budget Card */}
      <section
        aria-label="Weekly budget summary"
        className={`chest-card p-5 sm:p-7 relative overflow-hidden ${
          isOverBudget
            ? 'bg-rose-50/55 border-rose-300'
            : isTightBudget
            ? 'bg-amber-50/45 border-amber-300'
            : 'bg-white'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--color-muted)]">
                {isOverBudget
                  ? 'Over weekly allowance'
                  : hasWeeklyBudget
                  ? 'Remaining allowance'
                  : 'Spent this week'}
              </span>

              {hasWeeklyBudget && (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    isOverBudget
                      ? 'bg-rose-100 text-[var(--color-danger)]'
                      : isTightBudget
                      ? 'bg-amber-100 text-[var(--color-warning)]'
                      : 'bg-emerald-100/80 text-[var(--color-success)]'
                  }`}
                >
                  {isOverBudget ? (
                    <>
                      <AlertOctagon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Over budget</span>
                    </>
                  ) : isTightBudget ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Getting tight</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>On pace</span>
                    </>
                  )}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <span
                className={`text-3xl sm:text-4xl font-extrabold tabular-numbers tracking-tight ${
                  isOverBudget ? 'text-[var(--color-danger)]' : 'text-[var(--color-text)]'
                }`}
              >
                {isOverBudget
                  ? `+${formatPHP(overAmountCentavos)}`
                  : hasWeeklyBudget
                  ? formatPHP(financialHealth.budgetLeftCentavos)
                  : formatPHP(financialHealth.budgetSpentCentavos)}
              </span>
              {hasWeeklyBudget && (
                <span className="text-sm text-[var(--color-muted)]">
                  {isOverBudget
                    ? `over your ${formatPHP(financialHealth.weeklyBudgetCentavos)} allowance`
                    : `left of ${formatPHP(financialHealth.weeklyBudgetCentavos)}`}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--color-muted)] pt-0.5">
              <span>
                Spent so far:{' '}
                <strong className="font-semibold text-[var(--color-danger)] tabular-numbers">
                  {formatPHP(financialHealth.budgetSpentCentavos)}
                </strong>
                {hasWeeklyBudget ? ` (${rawSpentPercent}%)` : ''}
              </span>

              {hasWeeklyBudget && !isOverBudget && (
                <span>
                  Safe daily pace:{' '}
                  <strong className="font-semibold text-[var(--color-text)] tabular-numbers">
                    {formatPHP(dailySafeSpendCentavos)}/day
                  </strong>{' '}
                  ({daysLeftInWeek} {daysLeftInWeek === 1 ? 'day' : 'days'} left)
                </span>
              )}
            </div>
          </div>

          <div className="md:w-80 w-full space-y-2 shrink-0">
            <div className="flex justify-between text-xs text-[var(--color-muted)]">
              <span>Weekly usage</span>
              <span
                className={`font-semibold tabular-numbers ${
                  isOverBudget
                    ? 'text-[var(--color-danger)]'
                    : isTightBudget
                    ? 'text-[var(--color-warning)]'
                    : 'text-[var(--color-text)]'
                }`}
              >
                {hasWeeklyBudget ? `${rawSpentPercent}%` : 'No cap set'}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Weekly budget usage"
              aria-valuenow={barWidthPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="w-full bg-slate-100 rounded-full h-3 overflow-hidden"
            >
              <div
                className={`h-full rounded-full transition-[width,background-color] duration-500 ${
                  isOverBudget
                    ? 'bg-[var(--color-danger)]'
                    : isTightBudget
                    ? 'bg-[var(--color-warning)]'
                    : 'bg-[var(--color-primary)]'
                }`}
                style={{ width: `${barWidthPercent}%` }}
              />
            </div>
            <p className="text-[11px] text-[var(--color-muted)] md:text-right">
              Resets every Monday. Leftover allowance does not carry over.
            </p>
          </div>
        </div>
      </section>

      {/* 3. Main Split View: Left (Form + Recent expenses) & Right (Donut chart + 7-bar chart) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7">
        {/* Left Side (7 Cols on desktop): Add expense form + Recent expenses */}
        <div className="lg:col-span-7 space-y-7 min-w-0">
          <AddExpenseForm
            categories={categories}
            useSubcategories={useSubcategories}
            accounts={accounts}
            onExpenseAdded={onAddExpense}
            onSubcategoryCreated={onSubcategoryCreated}
            onCategoriesChanged={onSubcategoryCreated}
            onOpenManageCategories={onOpenManageCategories}
            showToast={showToast}
          />

          <section aria-labelledby="recent-expenses-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2
                  id="recent-expenses-heading"
                  className="text-base font-bold text-[var(--color-text)]"
                >
                  Recent expenses
                </h2>
                <p className="text-xs text-[var(--color-muted)]">
                  Grouped by day with search, category filter, and quick edit
                </p>
              </div>
              <span className="text-xs text-[var(--color-muted)] font-medium tabular-numbers">
                {expenses.length} {expenses.length === 1 ? 'record' : 'records'} this week
              </span>
            </div>

            <ExpensesList
              expenses={expenses}
              categories={categories}
              useSubcategories={useSubcategories}
              accounts={accounts}
              activeCategoryFilter={activeCategoryFilter}
              onClearCategoryFilter={() => setSelectedCategoryFilterId(null)}
              onUpdateExpense={onUpdateExpense}
              onDeleteExpense={onDeleteExpense}
              onSubcategoryCreated={onSubcategoryCreated}
            />
          </section>
        </div>

        {/* Right Side (5 Cols on desktop): Donut chart + 7-bar Mon-Sun chart */}
        <div className="lg:col-span-5 space-y-6 min-w-0">
          <section
            aria-labelledby="spending-breakdown-heading"
            className="chest-card p-5 sm:p-6 flex flex-col items-center"
          >
            <div className="w-full flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--color-border)] mb-3">
              <div className="flex items-center gap-1.5">
                <Sparkles
                  className="w-4 h-4 text-[var(--color-primary)] shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <h2
                  id="spending-breakdown-heading"
                  className="text-sm font-bold text-[var(--color-text)]"
                >
                  {effectiveChartMode === 'subcategory'
                    ? 'Spending by subcategory'
                    : 'Spending by category'}
                </h2>
              </div>
              <span className="text-xs text-[var(--color-muted)]">
                {effectiveChartMode === 'subcategory' ? 'Subcategory share' : 'Tap slice to filter'}
              </span>
            </div>

            <DonutChart
              slices={donutSlices}
              totalCentavos={chartTotalCentavos}
              viewMode={useSubcategories ? effectiveChartMode : undefined}
              onViewModeChange={useSubcategories ? setChartViewMode : undefined}
              breakdownCategories={breakdownCategories}
              selectedBreakdownCategoryId={effectiveBreakdownCatId}
              onSelectBreakdownCategory={setSelectedBreakdownCatId}
              selectedCategoryId={selectedCategoryFilterId}
              onSelectCategory={setSelectedCategoryFilterId}
              emptyText={
                effectiveChartMode === 'subcategory'
                  ? 'No expenses in this category yet this week.'
                  : 'No expenses logged this week.'
              }
            />
          </section>

          <section aria-label="Daily spending chart" className="chest-card p-5 sm:p-6">
            <WeeklyBarChart
              expenses={expenses}
              weeklyBudgetCentavos={financialHealth.weeklyBudgetCentavos}
            />
          </section>
        </div>
      </div>

      {/* 4. Category Limits Grid */}
      <div className="pt-2">
        <CategoryLimitsGrid
          categories={categoryLimits}
          onSetLimit={onSetCategoryLimit}
          onRemoveLimit={onRemoveCategoryLimit}
        />
      </div>

      {/* Weekly Recap Modal */}
      <WeeklyRecapModal
        isOpen={isRecapOpen}
        onClose={() => setIsRecapOpen(false)}
        totalSpentCentavos={financialHealth.budgetSpentCentavos}
        allAccountsTotalCentavos={financialHealth.allAccountsTotalCentavos}
        weeklyBudgetCentavos={financialHealth.weeklyBudgetCentavos}
        weekRangeLabel={financialHealth.weekRangeLabel}
      />
    </div>
  );
};
