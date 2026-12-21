import React, { useEffect, useState } from 'react';
import { Check, Loader2, Plus, RefreshCw, Trash2, Undo2, X } from 'lucide-react';

import { Icon3D, StitchButton, StitchCard } from '../../components/ui';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  combineCravingsWithExpenses,
  daysWaiting,
  isCravingExpense,
  MAX_CRAVING_ITEM,
  MAX_CRAVING_PRICE,
} from '@chestlist/domain/achievementsCravings';
import { formatPHP } from '@chestlist/domain/money';
import { addCraving, decideCraving, listCravings, removeCraving } from '../../services/extras';
import type { AccountWallet, Craving, CravingStatus, CravingTotals, Expense } from '@chestlist/domain/types';

/** What the Bought flow sends to Add expense (Food › Cravings, ADR-042). */
export interface CravingExpenseInput {
  title: string;
  amountCentavos: number;
  category: 'Food';
  subcategoryLabel: string;
  categoryUserConfirmed: boolean;
  date: string;
  account?: string;
}

const inputClass =
  'h-10 w-full min-w-0 rounded-[11px] border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] px-3 text-sm font-semibold text-[var(--c-tertiary)]';

export const CravingsView: React.FC<{
  showToast?: (m: string) => void;
  discreteMode?: boolean;
  /** Expenses under Food › Cravings count as Bought (ADR-042). */
  expenses?: Expense[];
  accounts?: AccountWallet[];
  onLogExpense?: (data: CravingExpenseInput) => Promise<void>;
}> = ({ showToast, discreteMode = false, expenses = [], accounts = [], onLogExpense }) => {
  const peso = (n: number) => formatPHP(Math.round(n * 100), { discrete: discreteMode });
  const today = getManilaDateString();
  const year = Number(today.slice(0, 4));
  const [reloadKey, setReloadKey] = useState(0);
  const [result, setResult] = useState<{
    key: number;
    data: { cravings: Craving[]; totals: CravingTotals } | null;
    error: string | null;
  } | null>(null);
  const [item, setItem] = useState('');
  const [price, setPrice] = useState('');
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [loggingId, setLoggingId] = useState<string | null>(null);
  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const [logAccount, setLogAccount] = useState('');

  useEffect(() => {
    let ignore = false;
    const key = reloadKey;
    listCravings(year)
      .then((data) => !ignore && setResult({ key, data, error: null }))
      .catch(
        (err: unknown) =>
          !ignore &&
          setResult({
            key,
            data: null,
            error: err instanceof Error ? err.message : 'Could not load your cravings.',
          })
      );
    return () => {
      ignore = true;
    };
  }, [reloadKey, year]);

  const current = result?.key === reloadKey ? result : null;
  const data = current?.data ?? null;
  const waiting = (data?.cravings ?? []).filter((c) => c.status === 'waiting');
  const decided = (data?.cravings ?? []).filter((c) => c.status !== 'waiting');
  const combined = data
    ? combineCravingsWithExpenses(
        data.cravings,
        expenses.filter(isCravingExpense).map((e) => ({
          id: e.id,
          title: e.title,
          amountCentavos: e.amountCentavos,
          date: e.date,
        })),
        year
      )
    : null;
  const totals = combined?.totals ?? data?.totals ?? null;
  const expenseOnly = combined?.expenseOnly ?? [];

  /** Marks a craving Bought and logs it as a Food › Cravings expense. */
  const buyAndLog = async (c: Craving) => {
    if (!onLogExpense) return;
    setBusyId(c.id);
    try {
      await onLogExpense({
        title: c.item,
        amountCentavos: Math.round(c.price * 100),
        category: 'Food',
        subcategoryLabel: 'Cravings',
        categoryUserConfirmed: true,
        date: today,
        account: logAccount || activeAccounts[0]?.name || undefined,
      });
      await decideCraving(c.id, 'bought');
      setLoggingId(null);
      setReloadKey((k) => k + 1);
      showToast?.(`Bought and logged ${peso(c.price)} under Food › Cravings.`);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not log that expense.');
    } finally {
      setBusyId(null);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(price);
    if (!item.trim()) return setFormError('What do you want to buy?');
    if (!Number.isFinite(amount) || amount < 0 || amount > MAX_CRAVING_PRICE) {
      return setFormError('Enter the price in pesos.');
    }
    setAdding(true);
    setFormError(null);
    try {
      await addCraving(item.trim(), Math.round(amount * 100) / 100);
      setItem('');
      setPrice('');
      setReloadKey((k) => k + 1);
      showToast?.('Added. Sleep on it, then decide tomorrow.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not add that.');
    } finally {
      setAdding(false);
    }
  };

  const decide = async (c: Craving, status: CravingStatus) => {
    setBusyId(c.id);
    try {
      await decideCraving(c.id, status);
      setReloadKey((k) => k + 1);
      if (status === 'resisted') showToast?.(`Nice! You kept ${peso(c.price)} 💪`);
      if (status === 'bought') {
        setLoggingId(null);
        showToast?.('Marked as bought.');
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not update that.');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (c: Craving) => {
    setBusyId(c.id);
    try {
      await removeCraving(c.id);
      setConfirmDelete(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not remove that.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <StitchCard className="space-y-4">
        <div className="min-w-0">
          <h2 className="font-display text-[21px] text-[var(--c-tertiary)] flex items-center gap-2.5">
            <Icon3D name="shopping-cart" size={36} />
            Cravings
          </h2>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            Want something? Write it here first, wait a day, then decide: bought or resisted.
            Expenses you log under Food › Cravings count as bought too.
          </p>
        </div>

        {data && totals && (
          <dl className="grid grid-cols-2 gap-2">
            <div className="rounded-[14px] bg-[var(--c-secondary-soft)] p-3">
              <dt className="text-[12px] font-extrabold text-[var(--c-tertiary)]">
                Resisted in {year}
              </dt>
              <dd className="text-lg font-extrabold text-[var(--c-tertiary)] tabular-nums">
                {peso(totals.resistedTotal)}
              </dd>
              <dd className="text-[12px] font-bold text-[var(--c-muted)]">
                {totals.resistedCount} {totals.resistedCount === 1 ? 'item' : 'items'}
              </dd>
            </div>
            <div className="rounded-[14px] bg-[var(--c-soft)] p-3">
              <dt className="text-[12px] font-extrabold text-[var(--c-tertiary)]">
                Bought in {year}
              </dt>
              <dd className="text-lg font-extrabold text-[var(--c-tertiary)] tabular-nums">
                {peso(totals.boughtTotal)}
              </dd>
              <dd className="text-[12px] font-bold text-[var(--c-muted)]">
                {totals.boughtCount} {totals.boughtCount === 1 ? 'item' : 'items'}
              </dd>
            </div>
          </dl>
        )}

        <form
          onSubmit={submit}
          className="grid grid-cols-1 sm:grid-cols-[1fr_9rem_auto] gap-2 items-end"
        >
          <div className="space-y-1">
            <label
              htmlFor="craving-item"
              className="text-xs font-extrabold text-[var(--c-tertiary)]"
            >
              I want…
            </label>
            <input
              id="craving-item"
              className={inputClass}
              maxLength={MAX_CRAVING_ITEM}
              placeholder="e.g. New sneakers"
              value={item}
              onChange={(e) => setItem(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="craving-price"
              className="text-xs font-extrabold text-[var(--c-tertiary)]"
            >
              Price (₱)
            </label>
            <input
              id="craving-price"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              className={inputClass}
              placeholder="0"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </div>
          <StitchButton type="submit" disabled={adding}>
            {adding ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="w-4 h-4" aria-hidden="true" />
            )}
            Add craving
          </StitchButton>
          {formError && (
            <p role="alert" className="sm:col-span-3 text-xs font-bold text-[var(--c-alert)]">
              {formError}
            </p>
          )}
        </form>
      </StitchCard>

      {current?.error ? (
        <StitchCard>
          <div role="alert" className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-bold text-[var(--c-alert)]">{current.error}</p>
            <StitchButton size="sm" variant="outlined" onClick={() => setReloadKey((k) => k + 1)}>
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Try again
            </StitchButton>
          </div>
        </StitchCard>
      ) : !data ? (
        <p
          role="status"
          className="flex items-center justify-center gap-2 py-10 text-xs font-semibold text-[var(--c-muted)]"
        >
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Loading your cravings…
        </p>
      ) : (
        <>
          <StitchCard className="space-y-3">
            <h3 className="text-sm font-extrabold text-[var(--c-tertiary)]">
              Still deciding ({waiting.length})
            </h3>
            {waiting.length === 0 ? (
              <p className="text-xs font-semibold text-[var(--c-muted)]">
                Nothing waiting. Add the next thing you want above.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--c-border)]">
                {waiting.map((c) => {
                  const days = daysWaiting(c.wantedOn, today);
                  return (
                    <li key={c.id} className="py-2.5 flex flex-wrap items-center gap-2">
                      <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                        <p className="text-sm font-extrabold text-[var(--c-tertiary)] break-words">
                          {c.item}
                        </p>
                        <p className="text-[12px] font-bold text-[var(--c-muted)]">
                          {peso(c.price)} ·{' '}
                          {days === 0
                            ? 'added today, try waiting a day'
                            : `waiting ${days} day${days === 1 ? '' : 's'}`}
                        </p>
                      </div>
                      <StitchButton
                        size="sm"
                        variant="secondary"
                        disabled={busyId === c.id}
                        onClick={() => void decide(c, 'resisted')}
                        aria-label={`Resisted: ${c.item}`}
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        Resisted
                      </StitchButton>
                      <StitchButton
                        size="sm"
                        variant="outlined"
                        disabled={busyId === c.id}
                        aria-expanded={loggingId === c.id}
                        aria-label={`Bought: ${c.item}`}
                        onClick={() =>
                          onLogExpense
                            ? setLoggingId(loggingId === c.id ? null : c.id)
                            : void decide(c, 'bought')
                        }
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Bought
                      </StitchButton>
                      {confirmDelete === c.id ? (
                        <StitchButton size="sm" variant="ghost" onClick={() => void remove(c)}>
                          Confirm remove
                        </StitchButton>
                      ) : (
                        <StitchButton
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${c.item}`}
                          onClick={() => setConfirmDelete(c.id)}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </StitchButton>
                      )}
                      {loggingId === c.id && (
                        <div className="basis-full rounded-[12px] bg-[var(--c-soft)] p-3 space-y-2">
                          <p className="text-xs font-bold text-[var(--c-tertiary)]">
                            Log {peso(c.price)} as an expense under 🍽️ Food › Cravings?
                          </p>
                          <div className="flex flex-wrap items-end gap-2">
                            {activeAccounts.length > 0 && (
                              <label className="space-y-1 min-w-0 flex-1 basis-40">
                                <span className="block text-[12px] font-extrabold text-[var(--c-tertiary)]">
                                  Paid via
                                </span>
                                <select
                                  className={inputClass}
                                  value={logAccount || activeAccounts[0].name}
                                  onChange={(e) => setLogAccount(e.target.value)}
                                >
                                  {activeAccounts.map((a) => (
                                    <option key={a.id} value={a.name}>
                                      {a.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                            <StitchButton
                              size="sm"
                              disabled={busyId === c.id}
                              onClick={() => void buyAndLog(c)}
                            >
                              {busyId === c.id ? 'Logging…' : 'Log expense'}
                            </StitchButton>
                            <StitchButton
                              size="sm"
                              variant="outlined"
                              disabled={busyId === c.id}
                              onClick={() => void decide(c, 'bought')}
                            >
                              Just mark bought
                            </StitchButton>
                            <StitchButton
                              size="sm"
                              variant="ghost"
                              disabled={busyId === c.id}
                              onClick={() => setLoggingId(null)}
                            >
                              Cancel
                            </StitchButton>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </StitchCard>

          {(decided.length > 0 || expenseOnly.length > 0) && (
            <StitchCard className="space-y-3">
              <h3 className="text-sm font-extrabold text-[var(--c-tertiary)]">Decided this year</h3>
              <ul className="divide-y divide-[var(--c-border)]">
                {expenseOnly.map((e) => (
                  <li key={`exp-${e.id}`} className="py-2 flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[var(--c-soft)] px-2 py-0.5 text-[12px] font-extrabold text-[var(--c-tertiary)]">
                      🛍️ Bought
                    </span>
                    <span className="min-w-0 flex-1 text-sm font-bold text-[var(--c-tertiary)] break-words">
                      {e.title}{' '}
                      <span className="text-[var(--c-muted)]">
                        · {formatPHP(e.amountCentavos, { discrete: discreteMode })} · {e.date}
                      </span>
                    </span>
                    <span className="text-[12px] font-bold text-[var(--c-muted)]">
                      From expenses
                    </span>
                  </li>
                ))}
                {decided.map((c) => (
                  <li key={c.id} className="py-2 flex flex-wrap items-center gap-2">
                    <span
                      className={
                        c.status === 'resisted'
                          ? 'rounded-full bg-[var(--c-secondary-soft)] px-2 py-0.5 text-[12px] font-extrabold text-[var(--c-tertiary)]'
                          : 'rounded-full bg-[var(--c-soft)] px-2 py-0.5 text-[12px] font-extrabold text-[var(--c-tertiary)]'
                      }
                    >
                      {c.status === 'resisted' ? '💪 Resisted' : '🛍️ Bought'}
                    </span>
                    <span className="min-w-0 flex-1 text-sm font-bold text-[var(--c-tertiary)] break-words">
                      {c.item} <span className="text-[var(--c-muted)]">· {peso(c.price)}</span>
                    </span>
                    <StitchButton
                      size="sm"
                      variant="ghost"
                      aria-label={`Undo decision for ${c.item}`}
                      disabled={busyId === c.id}
                      onClick={() => void decide(c, 'waiting')}
                    >
                      <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Undo
                    </StitchButton>
                  </li>
                ))}
              </ul>
            </StitchCard>
          )}
        </>
      )}
    </div>
  );
};
