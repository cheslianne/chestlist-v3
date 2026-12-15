import React, { useMemo, useState } from 'react';
import {
  AccountWallet,
  CategoryConfig,
  CategoryName,
  Expense,
  ExpenseCategory,
  FinancialHealthOverview,
} from '@chestlist/domain/types';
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
import { WEEKLY_ALLOWANCE_PRESETS_CENTAVOS } from '@chestlist/domain/budget';
import { parsePesoToCentavos } from '@chestlist/domain/money';
import {
  AlertOctagon,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  History,
  Pencil,
  Sparkles,
  X,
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
  onSetWeeklyBudget?: (amountCentavos: number) => Promise<void>;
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
  onSetWeeklyBudget,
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
  const [isEditingAllowance, setIsEditingAllowance] = useState(false);
  const [allowanceInput, setAllowanceInput] = useState('');
  const [allowanceError, setAllowanceError] = useState<string | null>(null);
  const [isSavingAllowance, setIsSavingAllowance] = useState(false);

  const openAllowanceEditor = () => {
    const currentPesos = financialHealth.weeklyBudgetCentavos / 100;
    setAllowanceInput(
      currentPesos > 0
        ? Number.isInteger(currentPesos)
          ? String(currentPesos)
          : currentPesos.toFixed(2)
        : ''
    );
    setAllowanceError(null);
    setIsEditingAllowance(true);
  };

  const handleSaveAllowance = async (overrideCentavos?: number) => {
    if (!onSetWeeklyBudget) return;
    let nextCentavos: number;
    if (typeof overrideCentavos === 'number') {
      nextCentavos = overrideCentavos;
    } else {
      const cleaned = allowanceInput.replace(/[₱,\s]/g, '').trim();
      if (!cleaned) {
        setAllowanceError('Enter your weekly allowance amount (for example, 1500).');
        return;
      }
      if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
        setAllowanceError('Use numbers only (for example, 1500 or 1500.50).');
        return;
      }
      nextCentavos = parsePesoToCentavos(cleaned);
      if (nextCentavos <= 0) {
        setAllowanceError('Allowance must be greater than ₱0, or choose "Remove cap".');
        return;
      }
    }

    setIsSavingAllowance(true);
    setAllowanceError(null);
    try {
      await onSetWeeklyBudget(nextCentavos);
      setIsEditingAllowance(false);
    } catch {
      setAllowanceError('Could not save your allowance right now. Please try again.');
    } finally {
      setIsSavingAllowance(false);
    }
  };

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

  const previewAllowanceCentavos = useMemo(() => {
    const cleaned = allowanceInput.replace(/[₱,\s]/g, '').trim();
    if (!cleaned || !/^\d+(\.\d{1,2})?$/.test(cleaned)) return 0;
    return parsePesoToCentavos(cleaned);
  }, [allowanceInput]);

  return (
    <div className="space-y-7 pb-20 md:pb-12 animate-in fade-in duration-300">
      {/* 1. Header with Week Range, Editable Weekly Allowance & "Past weeks" button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--color-border)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--color-text)] tracking-tight font-['Plus_Jakarta_Sans']">
              Weekly budget
            </h1>
            {onSetWeeklyBudget ? (
              <button
                type="button"
                onClick={openAllowanceEditor}
                title="Click to change your weekly allowance"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[var(--color-container)] text-[var(--color-primary)] hover:opacity-90 transition-opacity tabular-numbers cursor-pointer"
              >
                <span>
                  {hasWeeklyBudget
                    ? `${formatPHP(financialHealth.weeklyBudgetCentavos)} allowance`
                    : 'Set weekly allowance'}
                </span>
                <Pencil className="w-3 h-3 shrink-0" aria-hidden="true" />
              </button>
            ) : (
              hasWeeklyBudget && (
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--color-container)] text-[var(--color-primary)] tabular-numbers">
                  {formatPHP(financialHealth.weeklyBudgetCentavos)} allowance
                </span>
              )
            )}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-[var(--color-muted)] mt-1">
            <Calendar className="w-3.5 h-3.5 text-[var(--color-muted)] shrink-0" aria-hidden="true" />
            <span>{financialHealth.weekRangeLabel}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onSetWeeklyBudget && (
            <button
              type="button"
              onClick={() => (isEditingAllowance ? setIsEditingAllowance(false) : openAllowanceEditor())}
              className="chest-button-secondary px-3.5 py-2 min-h-[40px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 text-[var(--color-primary)]" strokeWidth={1.9} aria-hidden="true" />
              <span>{hasWeeklyBudget ? 'Edit allowance' : 'Set allowance'}</span>
            </button>
          )}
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
        {isEditingAllowance && onSetWeeklyBudget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveAllowance();
            }}
            className="mb-5 pb-5 border-b border-[var(--color-border)] space-y-3 animate-in fade-in duration-150"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-[var(--color-text)]">
                  Set your weekly allowance
                </h2>
                <p className="text-xs text-[var(--color-muted)]">
                  Enter your real weekly baon or budget (resets every Monday).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditingAllowance(false)}
                aria-label="Close allowance editor"
                className="p-1.5 rounded-lg text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-container)]/50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1 max-w-xs">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[var(--color-muted)]">
                  ₱
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  autoFocus
                  value={allowanceInput}
                  onChange={(e) => {
                    setAllowanceInput(e.target.value);
                    if (allowanceError) setAllowanceError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setIsEditingAllowance(false);
                    }
                  }}
                  placeholder="1500"
                  aria-label="Weekly allowance in Philippine pesos"
                  className="w-full pl-8 pr-3.5 py-2.5 rounded-[12px] border border-[var(--color-border)] bg-[var(--c-card-pure,white)] text-sm font-bold text-[var(--color-text)] tabular-numbers focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:border-[var(--color-primary)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={isSavingAllowance}
                  className="chest-button-primary px-4 py-2.5 min-h-[40px] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isSavingAllowance ? 'Saving...' : 'Save allowance'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingAllowance(false)}
                  disabled={isSavingAllowance}
                  className="chest-button-secondary px-3.5 py-2.5 min-h-[40px] text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                {hasWeeklyBudget && (
                  <button
                    type="button"
                    onClick={() => void handleSaveAllowance(0)}
                    disabled={isSavingAllowance}
                    className="px-2.5 py-2 text-xs font-semibold text-[var(--color-muted)] hover:text-[var(--color-danger)] underline underline-offset-2 cursor-pointer"
                  >
                    Remove cap
                  </button>
                )}
              </div>
            </div>

            {/* Quick student presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[var(--color-muted)] mr-1">
                Quick pick:
              </span>
              {WEEKLY_ALLOWANCE_PRESETS_CENTAVOS.map((presetCentavos) => {
                const presetPesos = String(presetCentavos / 100);
                const isSelected = previewAllowanceCentavos === presetCentavos;
                return (
                  <button
                    key={presetCentavos}
                    type="button"
                    onClick={() => {
                      setAllowanceInput(presetPesos);
                      setAllowanceError(null);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold tabular-numbers border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]'
                        : 'bg-[var(--color-container)]/50 text-[var(--color-text)] border-[var(--color-border)] hover:border-[var(--color-primary)]'
                    }`}
                  >
                    {formatPHP(presetCentavos)}
                  </button>
                );
              })}
            </div>

            {previewAllowanceCentavos > 0 && (
              <p className="text-[11px] font-medium text-[var(--color-muted)] tabular-numbers">
                Daily average:{' '}
                <strong className="font-bold text-[var(--color-text)]">
                  ~{formatPHP(Math.round(previewAllowanceCentavos / 7))}/day
                </strong>
                {' · '}
                {previewAllowanceCentavos >= financialHealth.budgetSpentCentavos ? (
                  <>
                    Remaining this week:{' '}
                    <strong className="font-bold text-[var(--color-text)]">
                      {formatPHP(previewAllowanceCentavos - financialHealth.budgetSpentCentavos)}
                    </strong>
                  </>
                ) : (
                  <span className="text-[var(--color-danger)] font-semibold">
                    Already {formatPHP(financialHealth.budgetSpentCentavos - previewAllowanceCentavos)} over this cap
                  </span>
                )}
              </p>
            )}

            {allowanceError && (
              <p className="text-xs font-semibold text-[var(--color-danger)]" role="alert">
                {allowanceError}
              </p>
            )}
          </form>
        )}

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
            <p className="text-[11px] text-[var(--color-muted)] md:text-right text-balance">
              Resets every Monday · leftover allowance does not carry over.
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
