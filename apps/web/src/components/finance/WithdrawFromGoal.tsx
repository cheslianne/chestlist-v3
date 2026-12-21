import React, { useState } from 'react';
import { ArrowUpFromLine } from 'lucide-react';
import type { AccountWallet, SavingsGoal } from '@chestlist/domain/types';
import { formatPHP, getUserSafeErrorMessage, pesosToCentavos } from '../../api';

interface WithdrawFromGoalProps {
  goal: SavingsGoal;
  accounts: AccountWallet[];
  onWithdraw: (goalId: string, amountCentavos: number, toAccount: string) => Promise<void>;
}

/**
 * Take money out of a savings goal (ADR-062). Asks once, naming the amount and
 * where it goes, before anything is saved.
 */
export const WithdrawFromGoal: React.FC<WithdrawFromGoalProps> = ({
  goal,
  accounts,
  onWithdraw,
}) => {
  const active = accounts.filter((a) => !a.isArchived);
  const [amountStr, setAmountStr] = useState('');
  const [toAccount, setToAccount] = useState(goal.backingAccount);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = parseFloat(amountStr);
  const amountCentavos = !isNaN(amount) && amount > 0 ? pesosToCentavos(amount) : 0;

  const check = (): boolean => {
    if (amountCentavos <= 0) {
      setError('Enter an amount greater than ₱0.');
      return false;
    }
    if (amountCentavos > goal.savedCentavos) {
      setError(`This goal has ${formatPHP(goal.savedCentavos)} saved.`);
      return false;
    }
    setError(null);
    return true;
  };

  const confirm = async () => {
    try {
      setBusy(true);
      await onWithdraw(goal.id, amountCentavos, toAccount);
      setAmountStr('');
      setAsking(false);
    } catch (err) {
      setError(getUserSafeErrorMessage(err));
      setAsking(false);
    } finally {
      setBusy(false);
    }
  };

  if (goal.savedCentavos <= 0) return null;

  return (
    <div className="chest-card p-6 space-y-4">
      <h3 className="text-base font-bold text-[var(--c-tertiary)] flex items-center gap-2">
        <ArrowUpFromLine className="w-4 h-4 text-[var(--c-primary-ink)]" aria-hidden="true" />
        <span>Take money out</span>
      </h3>

      <form
        noValidate
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (check()) setAsking(true);
        }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="withdraw-amount"
              className="block text-xs font-semibold text-[var(--c-tertiary)] mb-1"
            >
              Amount
            </label>
            <div className="relative">
              <span
                className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--c-muted)]"
                aria-hidden="true"
              >
                ₱
              </span>
              <input
                id="withdraw-amount"
                type="number"
                inputMode="decimal"
                step="any"
                min="1"
                value={amountStr}
                aria-invalid={error ? 'true' : 'false'}
                aria-describedby={error ? 'withdraw-error' : undefined}
                onChange={(e) => {
                  setAmountStr(e.target.value);
                  setAsking(false);
                  setError(null);
                }}
                className="chest-input w-full pl-7 pr-3 py-2 text-sm tabular-numbers"
              />
            </div>
          </div>
          <div>
            <label
              htmlFor="withdraw-to"
              className="block text-xs font-semibold text-[var(--c-tertiary)] mb-1"
            >
              Send it to
            </label>
            <select
              id="withdraw-to"
              value={toAccount}
              onChange={(e) => {
                setToAccount(e.target.value);
                setAsking(false);
              }}
              className="chest-input w-full px-3 py-2 text-sm cursor-pointer"
            >
              {!active.some((a) => a.name === goal.backingAccount) && (
                <option value={goal.backingAccount}>{goal.backingAccount}</option>
              )}
              {active.map((a) => (
                <option key={a.id} value={a.name}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && (
          <p
            id="withdraw-error"
            role="alert"
            className="text-xs font-semibold text-[var(--c-alert)]"
          >
            {error}
          </p>
        )}

        {asking ? (
          <div
            role="group"
            aria-label="Confirm withdrawal"
            className="rounded-[14px] bg-[var(--c-soft)] p-3 space-y-2"
          >
            <p className="text-xs font-semibold text-[var(--c-tertiary)]">
              Take {formatPHP(amountCentavos)} out of {goal.title} and send it to {toAccount}?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void confirm()}
                className="chest-button-primary px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Taking it out...' : 'Yes, take it out'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setAsking(false)}
                className="px-4 py-2 rounded-full text-xs font-semibold text-[var(--c-tertiary)] hover:bg-[var(--c-card)] cursor-pointer"
              >
                Keep it saved
              </button>
            </div>
          </div>
        ) : (
          <button
            type="submit"
            disabled={!amountStr}
            className="chest-button-secondary w-full py-2.5 px-4 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ArrowUpFromLine className="w-4 h-4" aria-hidden="true" />
            <span>Withdraw</span>
          </button>
        )}
      </form>
    </div>
  );
};
