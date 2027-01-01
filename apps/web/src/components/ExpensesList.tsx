import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_CATEGORIES,
  formatManilaDateOffset,
  formatPHP,
  getUserSafeErrorMessage,
  resolveExpenseCategory,
} from '../api';
import { AccountWallet, Expense, ExpenseCategory } from '@chestlist/domain/types';
import { EditExpenseModal } from './EditExpenseModal';
import { Pencil, Trash2, Calendar, Coffee, AlertCircle, Search, X } from 'lucide-react';

interface ExpensesListProps {
  expenses: Expense[];
  /** Which week the list shows, for the empty and search text. */
  weekLabel?: 'this week' | 'that week';
  categories?: ExpenseCategory[];
  useSubcategories?: boolean;
  accounts?: AccountWallet[];
  activeCategoryFilter?: { id: string; label: string; icon?: string } | null;
  onClearCategoryFilter?: () => void;
  onUpdateExpense: (id: string, updates: Partial<Expense>) => Promise<void>;
  onDeleteExpense: (id: string) => Promise<void>;
  onSubcategoryCreated?: () => Promise<void>;
}

export const ExpensesList: React.FC<ExpensesListProps> = ({
  expenses,
  weekLabel = 'this week',
  categories = DEFAULT_CATEGORIES,
  useSubcategories = true,
  accounts = [],
  activeCategoryFilter = null,
  onClearCategoryFilter,
  onUpdateExpense,
  onDeleteExpense,
  onSubcategoryCreated,
}) => {
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [deletingExpense, setDeletingExpense] = useState<Expense | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const cancelDeleteBtnRef = useRef<HTMLButtonElement>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  // Accessible Escape-key handling + focus management for delete dialog
  useEffect(() => {
    if (!deletingExpense) return;
    cancelDeleteBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeleting) {
        setDeletingExpense(null);
        lastTriggerRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deletingExpense, isDeleting]);

  const closeDeleteModal = () => {
    if (isDeleting) return;
    setDeletingExpense(null);
    lastTriggerRef.current?.focus();
  };

  const performDelete = async (id: string) => {
    try {
      setIsDeleting(true);
      setDeleteError(null);
      await onDeleteExpense(id);
      setDeletingExpense(null);
    } catch (err) {
      console.error('[Chestlist][ExpensesList][deleteExpense]', err);
      setDeletingExpense(null);
      setDeleteError({
        id,
        message: getUserSafeErrorMessage(err),
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const resolveMatchedCategory = (item: Expense) =>
    categories.find(
      (c) =>
        (item.categoryId && c.id === item.categoryId) ||
        c.label.toLowerCase() === item.category.toLowerCase() ||
        c.key.toLowerCase() === item.category.toLowerCase()
    ) || resolveExpenseCategory(item.category, item.categoryId);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredExpenses = useMemo(() => {
    return expenses.filter((item) => {
      const matchedCat = resolveMatchedCategory(item);
      if (activeCategoryFilter && matchedCat.id !== activeCategoryFilter.id) {
        return false;
      }
      if (!normalizedQuery) return true;
      const haystack = [
        item.title,
        matchedCat.label,
        item.subcategoryLabel || '',
        item.account || '',
        item.note || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [expenses, categories, activeCategoryFilter, normalizedQuery]);

  // Group expenses by local Asia/Manila day (fixes UTC midnight–8am drift)
  const todayStr = formatManilaDateOffset(0);
  const yesterdayStr = formatManilaDateOffset(-1);

  const groups = useMemo(() => {
    const result: { label: string; date: string; items: Expense[] }[] = [];

    filteredExpenses.forEach((item) => {
      let groupLabel = item.date;
      if (item.date === todayStr) {
        groupLabel = 'Today';
      } else if (item.date === yesterdayStr) {
        groupLabel = 'Yesterday';
      } else {
        try {
          const [y, m, d] = item.date.split('-').map(Number);
          const dt = new Date(y, m - 1, d);
          groupLabel = dt.toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'short',
            day: 'numeric',
          });
        } catch {
          groupLabel = item.date;
        }
      }

      const existingGroup = result.find((g) => g.date === item.date);
      if (existingGroup) {
        existingGroup.items.push(item);
      } else {
        result.push({ label: groupLabel, date: item.date, items: [item] });
      }
    });

    // The list arrives in the order it was typed in, so a backdated expense must move to its own day.
    return result.sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredExpenses, todayStr, yesterdayStr]);

  const hasActiveFilters = Boolean(normalizedQuery || activeCategoryFilter);

  if (expenses.length === 0) {
    return (
      <div className="chest-card p-8 sm:p-10 flex flex-col items-center justify-center text-center">
        <div
          className="w-12 h-12 rounded-full bg-[var(--color-container)] flex items-center justify-center text-[var(--c-primary-ink)] mb-3"
          aria-hidden="true"
        >
          <Coffee className="w-5 h-5" strokeWidth={1.75} />
        </div>
        <h3 className="text-base font-bold text-[var(--color-text)]">
          No expenses logged {weekLabel}
        </h3>
        <p className="text-xs text-[var(--color-muted)] max-w-sm mt-1">
          Add your first purchase, meal, or commute in the form above to see your daily breakdown here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Search + Active Category Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <label htmlFor="expenses-search" className="sr-only">
            Search expenses from {weekLabel}
          </label>
          <Search
            className="w-4 h-4 text-[var(--color-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="expenses-search"
            type="text"
            role="searchbox"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search items, categories, accounts, or notes..."
            className="chest-input w-full pl-9 pr-9 py-2 min-h-[40px] text-xs sm:text-sm"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear expense search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-black/5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {activeCategoryFilter && (
          <div className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-1.5 min-h-[38px] rounded-full bg-[var(--color-container)] border border-[var(--color-primary)]/35 text-xs font-semibold text-[var(--color-text)]">
            <span>
              Category: {activeCategoryFilter.icon ? `${activeCategoryFilter.icon} ` : ''}
              {activeCategoryFilter.label}
            </span>
            {onClearCategoryFilter && (
              <button
                type="button"
                onClick={onClearCategoryFilter}
                aria-label={`Clear ${activeCategoryFilter.label} filter`}
                className="p-0.5 rounded-full hover:bg-black/10 text-[var(--c-primary-ink)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {deleteError && (
        <div
          role="alert"
          className="p-3 rounded-[14px] bg-rose-50 border border-rose-200 text-[var(--color-danger)] text-xs flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="font-semibold">{deleteError.message}</span>
          </div>
          <button
            type="button"
            onClick={() => performDelete(deleteError.id)}
            className="px-3 py-1.5 min-h-[34px] rounded-[8px] bg-[var(--color-danger)] text-white font-semibold hover:bg-[var(--color-danger-hover)] transition-colors cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {groups.length === 0 && hasActiveFilters ? (
        <div className="chest-card p-7 text-center space-y-2.5" role="status" aria-live="polite">
          <p className="text-sm font-semibold text-[var(--color-text)]">
            No matching expenses found
          </p>
          <p className="text-xs text-[var(--color-muted)]">
            {normalizedQuery && activeCategoryFilter
              ? `Nothing in ${activeCategoryFilter.label} matches "${searchQuery.trim()}".`
              : normalizedQuery
              ? `No expenses match "${searchQuery.trim()}".`
              : `No expenses logged under ${activeCategoryFilter?.label} ${weekLabel}.`}
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              onClearCategoryFilter?.();
            }}
            className="chest-button-secondary px-3.5 py-2 text-xs font-semibold cursor-pointer"
          >
            Clear filters
          </button>
        </div>
      ) : (
        groups.map((group) => {
          const dayTotal = group.items.reduce((sum, item) => sum + item.amountCentavos, 0);

          return (
            <section
              key={group.date}
              aria-label={`${group.label} expenses`}
              className="chest-card p-4 sm:p-5"
            >
              {/* Day Header with subtotal */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--color-border)] mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Calendar
                    className="w-4 h-4 text-[var(--color-muted)] shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <h3 className="text-sm font-bold text-[var(--color-text)]">
                    {group.label}
                  </h3>
                  <span className="text-xs text-[var(--color-muted)]">
                    ({group.items.length} {group.items.length === 1 ? 'item' : 'items'})
                  </span>
                </div>
                <span className="text-xs font-semibold text-[var(--color-text)] tabular-numbers">
                  Day total: {formatPHP(dayTotal)}
                </span>
              </div>

              {/* Expense rows */}
              <ul className="divide-y divide-[var(--color-border)]/60">
                {group.items.map((item) => {
                  const matchedCat = resolveMatchedCategory(item);
                  const subLabel =
                    useSubcategories !== false ? item.subcategoryLabel || null : null;

                  return (
                    <li
                      key={item.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 hover:bg-black/[0.015] transition-colors rounded-[10px] px-1.5"
                    >
                      {/* Top row on mobile / Left group on desktop */}
                      <div className="flex items-start sm:items-center justify-between gap-2.5 min-w-0 flex-1">
                        <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                          {/* Desktop category pill on left */}
                          <span
                            className="hidden sm:inline-flex px-2.5 py-1 rounded-full text-xs font-semibold shadow-xs border border-black/10 shrink-0 items-center gap-1"
                            style={{
                              backgroundColor: matchedCat.color,
                              color: '#2B1C20',
                            }}
                          >
                            <span aria-hidden="true">{matchedCat.icon}</span>
                            <span>{matchedCat.label}</span>
                          </span>

                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-[var(--color-text)] break-words sm:truncate">
                              {item.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--color-muted)] mt-1 sm:mt-0.5">
                              {/* Mobile category pill inline under title so title never gets squished */}
                              <span
                                className="sm:hidden inline-flex px-2 py-0.5 rounded-full text-[12px] font-semibold border border-black/10 items-center gap-1"
                                style={{
                                  backgroundColor: matchedCat.color,
                                  color: '#2B1C20',
                                }}
                              >
                                <span aria-hidden="true">{matchedCat.icon}</span>
                                <span>{matchedCat.label}</span>
                              </span>

                              {subLabel && (
                                <span className="font-medium text-[var(--color-text)]/80">
                                  {subLabel}
                                </span>
                              )}
                              {item.account && <span>{item.account}</span>}
                              {item.note && (
                                <span className="truncate max-w-[200px] sm:max-w-xs">
                                  {item.note}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Mobile amount aligned right on line 1 */}
                        <span className="sm:hidden text-sm font-bold text-[var(--color-danger)] tabular-numbers shrink-0">
                          -{formatPHP(item.amountCentavos)}
                        </span>
                      </div>

                      {/* Desktop amount + Edit/Delete controls */}
                      <div className="flex items-center justify-end gap-2.5 sm:gap-3 shrink-0">
                        <span className="hidden sm:inline text-sm font-bold text-[var(--color-danger)] tabular-numbers">
                          -{formatPHP(item.amountCentavos)}
                        </span>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingExpense(item)}
                            className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-[10px] bg-[var(--color-container)]/45 hover:bg-[var(--color-container)]/80 text-[var(--color-text)] transition-colors cursor-pointer"
                            aria-label={`Edit ${item.title}`}
                            title={`Edit ${item.title}`}
                          >
                            <Pencil className="w-3.5 h-3.5" strokeWidth={1.9} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              lastTriggerRef.current = e.currentTarget;
                              setDeletingExpense(item);
                            }}
                            className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-[10px] bg-rose-50 hover:bg-rose-100 text-[var(--color-danger)] transition-colors cursor-pointer"
                            aria-label={`Delete ${item.title}`}
                            title={`Delete ${item.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.9} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}

      {/* Edit Modal */}
      {editingExpense && (
        <EditExpenseModal
          expense={editingExpense}
          categories={categories}
          useSubcategories={useSubcategories}
          accounts={accounts}
          isOpen={true}
          onClose={() => setEditingExpense(null)}
          onSave={onUpdateExpense}
          onDelete={onDeleteExpense}
          onSubcategoryCreated={onSubcategoryCreated}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deletingExpense && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDeleteModal();
          }}
        >
          <div
            className="bg-white rounded-[24px] max-w-sm w-full p-6 shadow-2xl border border-[var(--color-border)] animate-in zoom-in-95 duration-150"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-expense-confirm-title"
            aria-describedby="delete-expense-confirm-desc"
          >
            <h3
              id="delete-expense-confirm-title"
              className="text-base font-bold text-[var(--color-text)]"
            >
              Delete this expense?
            </h3>
            <p
              id="delete-expense-confirm-desc"
              className="text-xs text-[var(--color-muted)] mt-1.5 leading-relaxed"
            >
              &ldquo;{deletingExpense.title}&rdquo; ({formatPHP(deletingExpense.amountCentavos)}) will be removed from your budget and your account balance will be updated.
            </p>
            <div className="flex items-center justify-end gap-2 mt-5">
              <button
                ref={cancelDeleteBtnRef}
                type="button"
                onClick={closeDeleteModal}
                disabled={isDeleting}
                className="chest-button-secondary px-4 py-2 min-h-[40px] text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => performDelete(deletingExpense.id)}
                disabled={isDeleting}
                className="px-4 py-2 min-h-[40px] rounded-[12px] bg-[var(--color-danger)] hover:bg-[var(--color-danger-hover)] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Delete expense'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
