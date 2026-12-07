import React, { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_CATEGORIES,
  centavosToPesos,
  createSubcategory,
  fromDbAccountType,
  getUserSafeErrorMessage,
  pesosToCentavos,
  resolveExpenseCategory,
  saveLearnedRule,
} from '../api';
import { AccountWallet, Expense, ExpenseCategory } from '../types';
import { X, Check, Trash2, AlertCircle, Plus } from 'lucide-react';

interface EditExpenseModalProps {
  expense: Expense;
  categories?: ExpenseCategory[];
  useSubcategories?: boolean;
  accounts?: AccountWallet[];
  isOpen: boolean;
  onClose: () => void;
  onSave: (id: string, updates: Partial<Expense>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onSubcategoryCreated?: () => Promise<void>;
}

export const EditExpenseModal: React.FC<EditExpenseModalProps> = ({
  expense,
  categories = DEFAULT_CATEGORIES,
  useSubcategories = true,
  accounts = [],
  isOpen,
  onClose,
  onSave,
  onDelete,
  onSubcategoryCreated,
}) => {
  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const activeCategories = categories.filter((c) => !c.isArchived);

  const initialCat = (() => {
    const directAll = categories.find(
      (c) =>
        (expense.categoryId && c.id === expense.categoryId) ||
        c.label.toLowerCase() === expense.category.toLowerCase() ||
        c.key.toLowerCase() === expense.category.toLowerCase()
    );
    if (directAll) return directAll;
    const resolved = resolveExpenseCategory(expense.category, expense.categoryId);
    return (
      categories.find((c) => c.key === resolved.key || c.id === resolved.id) ||
      activeCategories[0] ||
      DEFAULT_CATEGORIES[0]
    );
  })();

  const [title, setTitle] = useState(expense.title);
  const [amountStr, setAmountStr] = useState(centavosToPesos(expense.amountCentavos).toString());
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(initialCat.id);
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState<string | null>(
    expense.subcategoryId ?? null
  );
  const [date, setDate] = useState(expense.date);
  const [account, setAccount] = useState(expense.account || activeAccounts[0]?.name || 'GCash');
  const [note, setNote] = useState(expense.note || '');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastFailedAction, setLastFailedAction] = useState<'save' | 'delete' | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isAddingSub, setIsAddingSub] = useState(false);
  const [newSubLabel, setNewSubLabel] = useState('');
  const [isCreatingSub, setIsCreatingSub] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting && !isCreatingSub) {
        if (isConfirmingDelete) {
          setIsConfirmingDelete(false);
        } else {
          onCloseRef.current();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, isCreatingSub, isConfirmingDelete]);

  if (!isOpen) return null;

  const currentCategory =
    activeCategories.find((c) => c.id === selectedCategoryId) || initialCat;
  const activeSubs = currentCategory.subcategories.filter((s) => !s.isArchived);
  const currentSubcategory =
    useSubcategories && selectedSubcategoryId
      ? activeSubs.find((s) => s.id === selectedSubcategoryId) || null
      : null;

  const handleCreateSub = async () => {
    const cleaned = newSubLabel.trim().replace(/\s+/g, ' ').slice(0, 24).trim();
    if (!cleaned) return;
    try {
      setIsCreatingSub(true);
      const created = await createSubcategory(currentCategory.id, cleaned);
      setSelectedSubcategoryId(created.id);
      setNewSubLabel('');
      setIsAddingSub(false);
      await onSubcategoryCreated?.();
    } catch (err) {
      setSubmitError(getUserSafeErrorMessage(err));
    } finally {
      setIsCreatingSub(false);
    }
  };

  const performSave = async () => {
    const numericAmount = parseFloat(amountStr);
    if (!amountStr.trim() || isNaN(numericAmount) || numericAmount <= 0) {
      setAmountError('Enter an amount greater than ₱0.');
      return;
    }

    try {
      setIsSubmitting(true);
      setSubmitError(null);
      setLastFailedAction(null);

      const categoryChanged =
        currentCategory.id !== initialCat.id ||
        (currentSubcategory?.id || null) !== (expense.subcategoryId ?? null);

      await onSave(expense.id, {
        title: title.trim(),
        amountCentavos: pesosToCentavos(numericAmount),
        category: currentCategory.label,
        categoryId: currentCategory.id,
        subcategoryId: useSubcategories ? currentSubcategory?.id || null : null,
        subcategoryLabel: useSubcategories ? currentSubcategory?.label || null : null,
        categoryUserConfirmed: categoryChanged ? true : expense.categoryUserConfirmed,
        date,
        account,
        note: note.trim(),
      });

      if (categoryChanged && title.trim().length >= 2) {
        await saveLearnedRule(
          title.trim(),
          currentCategory.id,
          useSubcategories ? currentSubcategory?.id || null : null
        );
      }

      onClose();
    } catch (err) {
      console.error('[Chestlist][EditExpenseModal][save]', err);
      setLastFailedAction('save');
      setSubmitError(getUserSafeErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performSave();
  };

  const performDelete = async () => {
    setIsSubmitting(true);
    setSubmitError(null);
    setLastFailedAction(null);
    try {
      await onDelete(expense.id);
      onClose();
    } catch (err) {
      console.error('[Chestlist][EditExpenseModal][delete]', err);
      setLastFailedAction('delete');
      setSubmitError(getUserSafeErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting && !isCreatingSub) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-expense-modal-title"
        className="bg-white rounded-[24px] max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-[var(--color-border)] animate-in zoom-in-95 duration-200"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--color-border)]">
          <h2
            id="edit-expense-modal-title"
            className="text-lg font-bold text-[var(--color-text)] font-['Plus_Jakarta_Sans']"
          >
            Edit Expense
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting || isCreatingSub}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Close edit expense modal"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="edit-expense-title"
              className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
            >
              Title
            </label>
            <input
              id="edit-expense-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="chest-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-expense-amount"
                className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
              >
                Amount (PHP)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--color-muted)]" aria-hidden="true">
                  ₱
                </span>
                <input
                  id="edit-expense-amount"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="1"
                  value={amountStr}
                  aria-invalid={amountError ? 'true' : 'false'}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAmountStr(val);
                    const num = parseFloat(val);
                    if (!isNaN(num) && num > 0) {
                      setAmountError(null);
                    }
                  }}
                  className={`chest-input w-full pl-7 pr-3 py-2 text-sm tabular-numbers font-medium ${
                    amountError ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)]' : ''
                  }`}
                />
              </div>
              {amountError && (
                <p className="mt-1 text-xs text-[var(--color-danger)] flex items-center gap-1 font-medium animate-in fade-in" role="alert">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{amountError}</span>
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="edit-expense-date"
                className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
              >
                Date
              </label>
              <input
                id="edit-expense-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="chest-input w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Primary Categories */}
          <div>
            <span
              id="edit-expense-category-label"
              className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
            >
              Category
            </span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="edit-expense-category-label">
              {activeCategories.map((cat) => {
                const isSelected = currentCategory.id === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      if (cat.id !== selectedCategoryId) {
                        setSelectedCategoryId(cat.id);
                        setSelectedSubcategoryId(null);
                        setIsAddingSub(false);
                      }
                    }}
                    className={`min-h-[30px] px-2.5 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1 border ${
                      isSelected
                        ? 'ring-2 ring-[var(--color-primary)] shadow-xs scale-105 border-black/15'
                        : 'opacity-80 hover:opacity-100 border-black/5'
                    }`}
                    style={{
                      backgroundColor: cat.color,
                      color: '#3A2E33',
                    }}
                  >
                    <span aria-hidden="true">{cat.icon}</span>
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Subcategories */}
          {useSubcategories && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span
                  id="edit-expense-subcategory-label"
                  className="block text-xs font-semibold text-[var(--color-text)]"
                >
                  Subcategory ({currentCategory.label})
                </span>
                {selectedSubcategoryId && (
                  <button
                    type="button"
                    onClick={() => setSelectedSubcategoryId(null)}
                    className="text-[11px] font-medium text-[var(--color-muted)] hover:text-[var(--color-text)] hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="edit-expense-subcategory-label">
                {activeSubs.map((sub) => {
                  const isSelected = selectedSubcategoryId === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() =>
                        setSelectedSubcategoryId(isSelected ? null : sub.id)
                      }
                      className={`min-h-[30px] px-2.5 py-1 rounded-full text-xs font-medium transition-all cursor-pointer border ${
                        isSelected
                          ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)] shadow-xs'
                          : 'bg-white text-[var(--color-text)] border-[var(--color-border)] hover:border-[var(--color-primary)]/60'
                      }`}
                    >
                      {sub.label}
                    </button>
                  );
                })}
                {!isAddingSub && (
                  <button
                    type="button"
                    onClick={() => setIsAddingSub(true)}
                    className="min-h-[30px] px-2.5 py-1 rounded-full text-xs font-semibold border border-dashed border-[var(--color-primary)] text-[var(--color-primary)] hover:bg-[var(--color-container)]/30 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    <span>Add subcategory</span>
                  </button>
                )}
              </div>

              {isAddingSub && (
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 mt-2">
                  <label htmlFor="edit-expense-new-sub" className="sr-only">
                    New subcategory name
                  </label>
                  <input
                    id="edit-expense-new-sub"
                    type="text"
                    value={newSubLabel}
                    onChange={(e) => setNewSubLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCreateSub();
                      }
                    }}
                    maxLength={24}
                    placeholder="New subcategory (max 24 chars)..."
                    className="chest-input flex-1 min-w-[160px] px-2.5 py-1.5 text-xs"
                    autoFocus
                  />
                  <button
                    type="button"
                    disabled={isCreatingSub || !newSubLabel.trim()}
                    onClick={() => void handleCreateSub()}
                    className="min-h-[34px] px-3 py-1.5 rounded-[10px] bg-[var(--color-primary)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isCreatingSub ? 'Adding...' : 'Add'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingSub(false);
                      setNewSubLabel('');
                    }}
                    className="text-xs text-[var(--color-muted)] hover:underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-expense-account"
                className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
              >
                Account
              </label>
              <select
                id="edit-expense-account"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                className="chest-input w-full px-3 py-2 text-xs cursor-pointer"
              >
                {activeAccounts.length > 0 ? (
                  <>
                    {account && !activeAccounts.some((a) => a.name === account) && (
                      <option value={account}>{account}</option>
                    )}
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.name}>
                        {acc.name} ({fromDbAccountType(acc.type)})
                      </option>
                    ))}
                  </>
                ) : (
                  <>
                    {account &&
                      !['GCash', 'Maya', 'BPI Savings', 'Cash'].includes(account) && (
                        <option value={account}>{account}</option>
                      )}
                    <option value="GCash">GCash</option>
                    <option value="Maya">Maya</option>
                    <option value="BPI Savings">BPI Savings</option>
                    <option value="Cash">Cash</option>
                  </>
                )}
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-expense-note"
                className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
              >
                Note (optional)
              </label>
              <input
                id="edit-expense-note"
                type="text"
                value={note}
                placeholder="e.g. Mang Tootz"
                onChange={(e) => setNote(e.target.value)}
                className="chest-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          {submitError && (
            <div
              role="alert"
              className="p-3 rounded-[12px] bg-rose-50 border border-rose-200 text-[var(--color-danger)] text-xs flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="font-medium">{submitError}</span>
              </div>
              <button
                type="button"
                onClick={() => (lastFailedAction === 'delete' ? performDelete() : performSave())}
                disabled={isSubmitting}
                className="px-2.5 py-1 rounded-[8px] bg-[var(--color-danger)] text-white font-semibold hover:bg-[var(--color-danger-hover)] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
              >
                Retry
              </button>
            </div>
          )}

          {isConfirmingDelete ? (
            <div
              role="alert"
              className="pt-4 border-t border-[var(--color-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <span className="text-xs font-semibold text-[var(--color-danger)]">
                Delete this expense?
              </span>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setIsConfirmingDelete(false)}
                  disabled={isSubmitting}
                  className="min-h-[38px] chest-button-secondary px-3.5 py-2 text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={performDelete}
                  disabled={isSubmitting}
                  className="min-h-[38px] px-4 py-2 rounded-[12px] bg-[var(--color-danger)] hover:bg-[var(--color-danger-hover)] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-[var(--color-border)]">
              <button
                type="button"
                onClick={() => setIsConfirmingDelete(true)}
                disabled={isSubmitting}
                className="min-h-[38px] px-3.5 py-2 rounded-[12px] text-xs font-semibold text-[var(--color-danger)] hover:bg-rose-50 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Delete</span>
              </button>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="min-h-[38px] chest-button-secondary px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="min-h-[38px] chest-button-primary px-4 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Save Changes</span>
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
