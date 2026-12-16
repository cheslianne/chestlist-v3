import React, { useState } from 'react';
import { centavosToPesos, formatPHP, getUserSafeErrorMessage, pesosToCentavos } from '../api';
import { CategoryConfig } from '@chestlist/domain/types';
import {
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  Plus,
  Pencil,
  Trash2,
} from 'lucide-react';

interface CategoryWithUsage extends CategoryConfig {
  spentCentavos: number;
  percent: number;
}

interface CategoryLimitsGridProps {
  categories: CategoryWithUsage[];
  onSetLimit?: (categoryIdOrKey: string, limitCentavos: number) => Promise<void>;
  onRemoveLimit?: (categoryIdOrKey: string) => Promise<void>;
}

export const CategoryLimitsGrid: React.FC<CategoryLimitsGridProps> = ({
  categories,
  onSetLimit,
  onRemoveLimit,
}) => {
  const limitedCategories = categories.filter((c) => c.limitCentavos > 0);
  const unlimitedCategories = categories.filter((c) => c.limitCentavos <= 0);

  const [isAdding, setIsAdding] = useState(false);
  const [selectedCatKey, setSelectedCatKey] = useState<string>('');
  const [limitPesosStr, setLimitPesosStr] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmRemoveKey, setConfirmRemoveKey] = useState<string | null>(null);
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const openAddForm = () => {
    const firstAvailable = unlimitedCategories[0] || categories[0];
    setSelectedCatKey(firstAvailable?.key || firstAvailable?.name || '');
    setLimitPesosStr(firstAvailable?.limitCentavos ? centavosToPesos(firstAvailable.limitCentavos).toString() : '');
    setErrorMsg(null);
    setConfirmRemoveKey(null);
    setIsAdding(true);
  };

  const openEditForCategory = (cat: CategoryWithUsage) => {
    setSelectedCatKey(cat.key || cat.id || cat.name);
    setLimitPesosStr(centavosToPesos(cat.limitCentavos).toString());
    setErrorMsg(null);
    setConfirmRemoveKey(null);
    setIsAdding(true);
  };

  const handleSaveLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSetLimit || !selectedCatKey) return;
    const numeric = parseFloat(limitPesosStr);
    if (isNaN(numeric) || numeric <= 0) {
      setErrorMsg('Enter a weekly limit greater than ₱0.');
      return;
    }

    try {
      setIsSaving(true);
      setErrorMsg(null);
      await onSetLimit(selectedCatKey, pesosToCentavos(numeric));
      setIsAdding(false);
      setLimitPesosStr('');
    } catch (err) {
      setErrorMsg(getUserSafeErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmRemove = async (catKey: string) => {
    if (!onRemoveLimit) return;
    try {
      setRemovingKey(catKey);
      setRemoveError(null);
      await onRemoveLimit(catKey);
      setConfirmRemoveKey(null);
    } catch (err) {
      setRemoveError(getUserSafeErrorMessage(err));
    } finally {
      setRemovingKey(null);
    }
  };

  return (
    <section aria-labelledby="weekly-category-limits-heading" className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
        <div>
          <h2
            id="weekly-category-limits-heading"
            className="text-base font-bold text-[var(--color-text)]"
          >
            Weekly category limits
          </h2>
          <p className="text-xs text-[var(--color-muted)]">
            Showing categories where you set a weekly cap
          </p>
        </div>

        {onSetLimit && categories.length > 0 && (
          <button
            type="button"
            onClick={openAddForm}
            className="chest-button-secondary px-3.5 py-2 min-h-[38px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--c-primary-ink)]" aria-hidden="true" />
            <span>Add limit</span>
          </button>
        )}
      </div>

      {removeError && (
        <div
          role="alert"
          className="mb-3.5 p-3 rounded-[14px] bg-rose-50 border border-rose-200 text-[var(--color-danger)] text-xs font-medium flex items-center justify-between gap-2"
        >
          <span>{removeError}</span>
          <button
            type="button"
            onClick={() => setRemoveError(null)}
            className="text-xs font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {isAdding && onSetLimit && (
        <form
          onSubmit={handleSaveLimit}
          className="mb-4 p-4 rounded-[18px] bg-white border border-[var(--color-border)] shadow-xs space-y-3 animate-in fade-in"
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <label
                htmlFor="category-limit-select"
                className="block text-xs font-semibold text-[var(--color-text)] mb-1"
              >
                Category
              </label>
              <select
                id="category-limit-select"
                value={selectedCatKey}
                onChange={(e) => {
                  const nextKey = e.target.value;
                  setSelectedCatKey(nextKey);
                  const found = categories.find(
                    (c) => (c.key || c.id || c.name) === nextKey
                  );
                  if (found && found.limitCentavos > 0) {
                    setLimitPesosStr(centavosToPesos(found.limitCentavos).toString());
                  } else {
                    setLimitPesosStr('');
                  }
                }}
                className="chest-input w-full px-3 py-2 min-h-[40px] text-xs sm:text-sm"
              >
                {categories.map((c) => (
                  <option key={c.key || c.id || c.name} value={c.key || c.id || c.name}>
                    {c.icon ? `${c.icon} ` : ''}{c.name}
                    {c.limitCentavos > 0 ? ` (${formatPHP(c.limitCentavos)})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-4">
              <label
                htmlFor="category-limit-amount"
                className="block text-xs font-semibold text-[var(--color-text)] mb-1"
              >
                Weekly limit (PHP)
              </label>
              <div className="relative">
                <span
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--color-muted)]"
                  aria-hidden="true"
                >
                  ₱
                </span>
                <input
                  id="category-limit-amount"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="1"
                  value={limitPesosStr}
                  aria-invalid={errorMsg ? 'true' : 'false'}
                  aria-describedby={errorMsg ? 'category-limit-error' : undefined}
                  onChange={(e) => {
                    setLimitPesosStr(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="e.g. 1000"
                  className="chest-input w-full pl-7 pr-3 py-2 min-h-[40px] text-xs sm:text-sm tabular-numbers"
                />
              </div>
            </div>

            <div className="sm:col-span-3 flex items-center gap-2">
              <button
                type="submit"
                disabled={isSaving}
                className="chest-button-primary flex-1 py-2 px-3 min-h-[40px] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save limit'}
              </button>
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                className="chest-button-secondary py-2 px-3 min-h-[40px] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>

          {errorMsg && (
            <p
              id="category-limit-error"
              className="text-xs text-[var(--color-danger)] font-medium"
              role="alert"
            >
              {errorMsg}
            </p>
          )}
        </form>
      )}

      {limitedCategories.length === 0 ? (
        <div className="chest-card p-6 text-center space-y-2.5">
          <p className="text-sm font-semibold text-[var(--color-text)]">
            No weekly category limits set yet
          </p>
          <p className="text-xs text-[var(--color-muted)] max-w-md mx-auto">
            Set a cap on categories like Food or Shopping to spot overspending before the week ends.
          </p>
          {onSetLimit && categories.length > 0 && !isAdding && (
            <button
              type="button"
              onClick={openAddForm}
              className="chest-button-secondary px-4 py-2 min-h-[38px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--c-primary-ink)]" aria-hidden="true" />
              <span>Set your first limit</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {limitedCategories.map((cat) => {
            const catKey = cat.key || cat.id || cat.name;
            const isOver = cat.spentCentavos > cat.limitCentavos;
            const isAtLimit = !isOver && cat.spentCentavos === cat.limitCentavos && cat.limitCentavos > 0;
            const isWarning = !isOver && !isAtLimit && cat.percent >= 80;
            const isHealthy = !isOver && !isAtLimit && !isWarning;
            const isConfirmingRemove = confirmRemoveKey === catKey;
            const isRemovingThis = removingKey === catKey;

            return (
              <div
                key={catKey}
                className={`p-4 rounded-[18px] border transition-[border-color,background-color,box-shadow] duration-200 relative overflow-hidden flex flex-col justify-between ${
                  isOver
                    ? 'bg-rose-50/75 border-rose-300 shadow-xs ring-1 ring-rose-400/25'
                    : isAtLimit || isWarning
                    ? 'bg-amber-50/70 border-amber-300 shadow-xs ring-1 ring-amber-400/25'
                    : 'bg-white border-[var(--color-border)] hover:border-[var(--color-primary)]/40'
                }`}
              >
                <div>
                  {/* Category Header */}
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div
                      className="px-2.5 py-1 rounded-full text-xs font-semibold shadow-xs border border-black/10 inline-flex items-center gap-1 min-w-0"
                      style={{
                        backgroundColor: cat.color,
                        color: '#2B1C20',
                      }}
                    >
                      {cat.icon && <span aria-hidden="true">{cat.icon}</span>}
                      <span className="truncate">{cat.name}</span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {onSetLimit && (
                        <button
                          type="button"
                          onClick={() => openEditForCategory(cat)}
                          className="p-2 min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-[8px] hover:bg-black/5 text-[var(--color-muted)] hover:text-[var(--color-text)] cursor-pointer transition-colors"
                          aria-label={`Edit limit for ${cat.name}`}
                          title={`Edit limit for ${cat.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {onRemoveLimit && (
                        <button
                          type="button"
                          onClick={() => {
                            setRemoveError(null);
                            setConfirmRemoveKey(isConfirmingRemove ? null : catKey);
                          }}
                          className="p-2 min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-[8px] hover:bg-rose-100 text-[var(--color-danger)] cursor-pointer transition-colors"
                          aria-label={`Remove limit for ${cat.name}`}
                          aria-expanded={isConfirmingRemove}
                          title={`Remove limit for ${cat.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline safe removal confirmation */}
                  {isConfirmingRemove && onRemoveLimit && (
                    <div
                      role="region"
                      aria-label={`Confirm removing ${cat.name} limit`}
                      className="mb-2.5 p-2.5 rounded-[12px] bg-white/95 border border-rose-200 flex items-center justify-between gap-2"
                    >
                      <span className="text-[12px] font-semibold text-[var(--color-text)]">
                        Remove limit?
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isRemovingThis}
                          onClick={() => setConfirmRemoveKey(null)}
                          className="px-2 py-1 min-h-[28px] rounded-[8px] text-[12px] font-medium text-[var(--color-muted)] hover:bg-black/5 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isRemovingThis}
                          onClick={() => void handleConfirmRemove(catKey)}
                          className="px-2.5 py-1 min-h-[28px] rounded-[8px] bg-[var(--color-danger)] hover:bg-[var(--color-danger-hover)] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {isRemovingThis ? 'Removing...' : 'Remove'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-1 mb-1.5">
                    {isOver && (
                      <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--color-danger)]">
                        <AlertOctagon className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                        <span>Over your limit</span>
                      </span>
                    )}
                    {isAtLimit && (
                      <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--color-warning)]">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                        <span>Limit reached</span>
                      </span>
                    )}
                    {isWarning && (
                      <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--color-warning)]">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                        <span>Almost at your limit</span>
                      </span>
                    )}
                    {isHealthy && (
                      <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--c-secondary-ink)]">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                        <span>On track</span>
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  {/* Amounts */}
                  <div className="mt-2 flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-bold text-[var(--color-text)] tabular-numbers text-sm">
                      {formatPHP(cat.spentCentavos)}
                    </span>
                    <span className="text-[var(--color-muted)] tabular-numbers">
                      of {formatPHP(cat.limitCentavos)}
                    </span>
                  </div>

                  {/* Progress bar */}
                  <div
                    role="progressbar"
                    aria-label={`${cat.name} weekly limit usage`}
                    aria-valuenow={Math.min(cat.percent, 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="w-full bg-slate-100 rounded-full h-2 mt-2 overflow-hidden"
                  >
                    <div
                      className={`h-full rounded-full transition-[width,background-color] duration-300 ${
                        isOver
                          ? 'bg-[var(--color-danger)]'
                          : isAtLimit || isWarning
                          ? 'bg-[var(--color-warning)]'
                          : 'bg-[var(--color-primary)]'
                      }`}
                      style={{
                        width: `${Math.min(cat.percent, 100)}%`,
                      }}
                    />
                  </div>

                  {/* Percentage kicker */}
                  <div className="mt-1.5 flex justify-between gap-2 text-[12px] text-[var(--color-muted)]">
                    <span className="tabular-numbers font-medium">{cat.percent}% used</span>
                    <span
                      className={`tabular-numbers font-medium ${
                        isOver
                          ? 'text-[var(--color-danger)]'
                          : isAtLimit
                          ? 'text-[var(--color-warning)]'
                          : ''
                      }`}
                    >
                      {isOver
                        ? `+${formatPHP(cat.spentCentavos - cat.limitCentavos)} over`
                        : `${formatPHP(Math.max(0, cat.limitCentavos - cat.spentCentavos))} left`}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
