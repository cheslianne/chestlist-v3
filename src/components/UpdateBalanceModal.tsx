import React, { useState, useEffect, useRef } from 'react';
import { AccountWallet } from '../types';
import { formatPHP, pesosToCentavos, getUserSafeErrorMessage, GENERIC_USER_ERROR } from '../api';
import { X, RefreshCw, AlertCircle, ArrowUpRight, ArrowDownLeft, CheckCircle2 } from 'lucide-react';

interface UpdateBalanceModalProps {
  account: AccountWallet | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdateBalance: (accountId: string, newBalanceCentavos: number) => Promise<any>;
}

export const UpdateBalanceModal: React.FC<UpdateBalanceModalProps> = ({
  account,
  isOpen,
  onClose,
  onUpdateBalance,
}) => {
  const [balanceStr, setBalanceStr] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (account) {
      setBalanceStr((account.balanceCentavos / 100).toString());
      setError(null);
    }
  }, [account]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting]);

  if (!isOpen || !account) return null;

  const inputNum = parseFloat(balanceStr);
  const isValidNum = !isNaN(inputNum) && inputNum >= 0;
  const inputCentavos = isValidNum ? pesosToCentavos(inputNum) : 0;
  const differenceCentavos = isValidNum ? inputCentavos - account.balanceCentavos : 0;

  const performUpdate = async () => {
    if (!balanceStr.trim() || isNaN(inputNum) || inputNum < 0) {
      setError('Enter a valid amount greater than or equal to ₱0.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      await onUpdateBalance(account.id, inputCentavos);
      onClose();
    } catch (err) {
      console.error('[Chestlist][UpdateBalanceModal]', err);
      setError(getUserSafeErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performUpdate();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="bg-white rounded-[24px] max-w-sm w-full p-6 shadow-2xl border border-[var(--color-border)] animate-in zoom-in-95 duration-150"
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-balance-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[var(--color-container)] flex items-center justify-center text-[var(--color-primary)] shrink-0">
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="update-balance-title" className="text-base font-bold text-[var(--color-text)]">
                Update balance
              </h2>
              <p className="text-xs text-[var(--color-muted)] truncate">{account.name}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--color-muted)] hover:bg-slate-100 cursor-pointer transition-colors disabled:opacity-50 shrink-0"
            aria-label="Close update balance modal"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
          <div className="p-3 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-between">
            <span className="text-xs text-[var(--color-muted)] font-medium">Currently recorded</span>
            <span className="text-sm font-bold text-[var(--color-text)] tabular-numbers">
              {formatPHP(account.balanceCentavos)}
            </span>
          </div>

          <div>
            <label
              htmlFor="update-balance-input"
              className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
            >
              Actual current balance (PHP)
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--color-muted)]">
                ₱
              </span>
              <input
                id="update-balance-input"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={balanceStr}
                aria-invalid={error ? 'true' : 'false'}
                aria-describedby={error ? 'update-balance-error' : undefined}
                onChange={(e) => {
                  setBalanceStr(e.target.value);
                  const num = parseFloat(e.target.value);
                  if (!isNaN(num) && num >= 0) setError(null);
                }}
                className={`chest-input w-full pl-7 pr-3 py-2.5 text-sm tabular-numbers font-medium ${
                  error ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)]' : ''
                }`}
              />
            </div>
            {error && (
              <div
                id="update-balance-error"
                className="mt-1.5 text-xs text-[var(--color-danger)] flex items-center justify-between gap-2 font-medium animate-in fade-in"
                role="alert"
              >
                <div className="flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
                {error === GENERIC_USER_ERROR && (
                  <button
                    type="button"
                    onClick={performUpdate}
                    disabled={isSubmitting}
                    className="px-2 py-0.5 rounded-[6px] bg-[var(--color-danger)] text-white font-semibold hover:bg-[var(--color-danger-hover)] cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Real-time difference explanation */}
          {isValidNum && (
            <div className="p-3 rounded-[14px] bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="flex items-center justify-between font-semibold">
                <span className="text-slate-600">Adjustment entry:</span>
                <span
                  className={`tabular-numbers flex items-center gap-1 ${
                    differenceCentavos > 0
                      ? 'text-[var(--color-success)]'
                      : differenceCentavos < 0
                      ? 'text-[var(--color-danger)]'
                      : 'text-slate-700'
                  }`}
                >
                  {differenceCentavos > 0 ? (
                    <>
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>+{formatPHP(differenceCentavos)}</span>
                    </>
                  ) : differenceCentavos < 0 ? (
                    <>
                      <ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>-{formatPHP(Math.abs(differenceCentavos))}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>₱0 (Confirmed exact match)</span>
                    </>
                  )}
                </span>
              </div>
              <p className="text-[11px] text-slate-600">
                {differenceCentavos !== 0
                  ? 'An adjustment transaction will be saved for this difference without overwriting past history.'
                  : 'Your account balance will be marked confirmed as of today.'}
              </p>
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="chest-button-secondary px-4 py-2 min-h-[40px] text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="chest-button-primary px-4 py-2 min-h-[40px] text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? 'Saving...' : 'Confirm balance'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

