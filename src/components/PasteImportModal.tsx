import React, { useEffect, useRef, useState } from 'react';
import { AccountWallet, CategoryName, ExpenseCategory, ParsedMessageResult } from '../types';
import { DEFAULT_CATEGORIES, formatPHP, parseBankOrWalletMessage, getUserSafeErrorMessage } from '../api';
import {
  X,
  FileText,
  AlertCircle,
  CheckCircle2,
  ArrowDownLeft,
  ArrowUpRight,
  ShieldAlert,
  Edit2,
  Check,
} from 'lucide-react';

interface PasteImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: AccountWallet[];
  categories?: ExpenseCategory[];
  onConfirmImport: (params: {
    amountCentavos: number;
    merchant: string;
    direction: 'debit' | 'credit';
    category: CategoryName;
    accountId: string;
    accountName: string;
    referenceNumber?: string;
  }) => Promise<void>;
}

export const PasteImportModal: React.FC<PasteImportModalProps> = ({
  isOpen,
  onClose,
  accounts,
  categories = DEFAULT_CATEGORIES,
  onConfirmImport,
}) => {
  const [pastedText, setPastedText] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [parsedResult, setParsedResult] = useState<ParsedMessageResult | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Editable fields
  const [editMerchant, setEditMerchant] = useState('');
  const [editAmountStr, setEditAmountStr] = useState('');
  const [editCategory, setEditCategory] = useState<CategoryName>('Food');
  const [editAccountName, setEditAccountName] = useState('');
  const [editDirection, setEditDirection] = useState<'debit' | 'credit'>('debit');
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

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

  if (!isOpen) return null;

  const handleReadMessage = () => {
    setParseError(null);
    setParsedResult(null);
    setIsEditing(false);

    if (!pastedText.trim()) {
      setParseError('Please paste your message text.');
      return;
    }

    const { parsed, error } = parseBankOrWalletMessage(pastedText, accounts);
    if (error || !parsed) {
      setParseError(error || 'No transaction found in this message.');
      return;
    }

    setParsedResult(parsed);
    setEditMerchant(parsed.merchant);
    setEditAmountStr((parsed.amountCentavos / 100).toString());
    setEditCategory(parsed.category);
    setEditAccountName(parsed.suggestedAccountName);
    setEditDirection(parsed.direction);
  };

  const handleConfirm = async () => {
    if (!parsedResult) return;
    if (parsedResult.isDuplicate) {
      setParseError('This transaction was already added.');
      return;
    }

    const finalAmount = parseFloat(editAmountStr);
    if (isNaN(finalAmount) || finalAmount <= 0) {
      setParseError('Enter a valid amount greater than ₱0.');
      return;
    }

    const targetAccount =
      accounts.find((a) => a.name === editAccountName) || accounts[0];
    if (!targetAccount) {
      setImportError('Please add an account to your Wallet first.');
      return;
    }

    try {
      setIsSubmitting(true);
      setImportError(null);
      await onConfirmImport({
        amountCentavos: Math.round(finalAmount * 100),
        merchant: editMerchant.trim() || parsedResult.merchant,
        direction: editDirection,
        category: editCategory,
        accountId: targetAccount.id,
        accountName: targetAccount.name,
        referenceNumber: parsedResult.referenceNumber || undefined,
      });

      // Clear & close
      setPastedText('');
      setParsedResult(null);
      setParseError(null);
      setImportError(null);
      onClose();
    } catch (err) {
      console.error('[Chestlist][PasteImportModal]', err);
      setImportError(getUserSafeErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        className="bg-white rounded-[24px] max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-[var(--color-border)] animate-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="paste-import-title"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[var(--color-container)] flex items-center justify-center text-[var(--color-primary)] shrink-0">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="paste-import-title"
                className="text-base font-bold text-[var(--color-text)] font-['Plus_Jakarta_Sans']"
              >
                Paste SMS or Notification
              </h2>
              <p className="text-[11px] text-[var(--color-muted)]">
                Local parsing only. Codes and OTPs are stripped.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close paste import modal"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-slate-100 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="paste-import-message"
              className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
            >
              Paste your bank or e-wallet message here
            </label>
            <textarea
              id="paste-import-message"
              rows={4}
              value={pastedText}
              onChange={(e) => {
                setPastedText(e.target.value);
                if (parseError) setParseError(null);
              }}
              placeholder="e.g. You have paid PHP 150.00 of GCash to Jollibee on 11-10-2026. Ref. No. 102938491."
              className="chest-input w-full px-3 py-2 text-xs font-mono resize-none leading-relaxed"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--color-muted)]">
                OTPs and long card numbers are discarded immediately.
              </span>
              <button
                type="button"
                onClick={handleReadMessage}
                className="min-h-[36px] chest-button-primary px-4 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Read message
              </button>
            </div>
          </div>

          {/* Parse error */}
          {parseError && (
            <div
              className="p-3 rounded-[14px] bg-rose-50 border border-rose-200 text-[var(--color-danger)] text-xs flex items-center gap-2 animate-in fade-in"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="font-semibold">{parseError}</span>
            </div>
          )}

          {/* Parsed Result Preview Card */}
          {parsedResult && (
            <div className="p-4 rounded-[18px] bg-[var(--color-surface)] border border-[var(--color-border)] space-y-3 animate-in fade-in">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--color-border)]">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--color-muted)] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--color-success)]" aria-hidden="true" />
                  <span>Parsed Transaction</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsEditing(!isEditing)}
                  className="text-xs font-semibold text-[var(--color-primary)] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Edit2 className="w-3 h-3" aria-hidden="true" />
                  <span>{isEditing ? 'Done editing' : 'Edit details'}</span>
                </button>
              </div>

              {parsedResult.isDuplicate && (
                <div
                  role="status"
                  className="p-2.5 rounded-[12px] bg-amber-50 border border-amber-200 text-[var(--color-warning)] text-xs flex items-center gap-2 font-medium"
                >
                  <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>This transaction was already added.</span>
                </div>
              )}

              {isEditing ? (
                /* Editable form */
                <div className="space-y-3 pt-1 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="paste-edit-merchant"
                        className="block text-[11px] font-semibold text-[var(--color-text)] mb-1"
                      >
                        Merchant or sender
                      </label>
                      <input
                        id="paste-edit-merchant"
                        type="text"
                        value={editMerchant}
                        onChange={(e) => setEditMerchant(e.target.value)}
                        className="chest-input w-full px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="paste-edit-amount"
                        className="block text-[11px] font-semibold text-[var(--color-text)] mb-1"
                      >
                        Amount (PHP)
                      </label>
                      <input
                        id="paste-edit-amount"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        value={editAmountStr}
                        onChange={(e) => setEditAmountStr(e.target.value)}
                        className="chest-input w-full px-2.5 py-2 text-xs tabular-numbers"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="paste-edit-category"
                        className="block text-[11px] font-semibold text-[var(--color-text)] mb-1"
                      >
                        Category
                      </label>
                      <select
                        id="paste-edit-category"
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value as CategoryName)}
                        className="chest-input w-full px-2.5 py-2 text-xs"
                      >
                        {categories
                          .filter((c) => !c.isArchived)
                          .map((cat) => (
                            <option key={cat.id} value={cat.label}>
                              {cat.icon} {cat.label}
                            </option>
                          ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="paste-edit-account"
                        className="block text-[11px] font-semibold text-[var(--color-text)] mb-1"
                      >
                        Account
                      </label>
                      <select
                        id="paste-edit-account"
                        value={editAccountName}
                        onChange={(e) => setEditAccountName(e.target.value)}
                        className="chest-input w-full px-2.5 py-2 text-xs"
                      >
                        {accounts.map((a) => (
                          <option key={a.id} value={a.name}>
                            {a.name} ({formatPHP(a.balanceCentavos)})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ) : (
                /* Readonly summary view */
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[var(--color-text)] truncate">
                        {editMerchant}
                      </h3>
                      <p className="text-[11px] text-[var(--color-muted)] mt-0.5">
                        Account: <span className="font-semibold text-[var(--color-text)]">{editAccountName}</span>
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`text-base font-extrabold tabular-numbers flex items-center justify-end gap-1 ${
                          editDirection === 'credit'
                            ? 'text-[var(--color-success)]'
                            : 'text-[var(--color-danger)]'
                        }`}
                      >
                        {editDirection === 'credit' ? (
                          <>
                            <ArrowDownLeft className="w-4 h-4" aria-hidden="true" />
                            <span>+{formatPHP(Math.round(parseFloat(editAmountStr || '0') * 100))}</span>
                          </>
                        ) : (
                          <>
                            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                            <span>-{formatPHP(Math.round(parseFloat(editAmountStr || '0') * 100))}</span>
                          </>
                        )}
                      </div>
                      <span className="text-[10px] text-[var(--color-muted)] uppercase font-semibold">
                        {editDirection === 'credit' ? 'Credit / Deposit' : 'Debit / Expense'}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] text-[11px]">
                    <span className="px-2 py-0.5 rounded-full bg-[var(--color-container)] font-semibold text-[var(--color-primary)]">
                      {editCategory}
                    </span>
                    {parsedResult.referenceNumber && (
                      <span className="text-[var(--color-muted)] font-mono">
                        Ref: {parsedResult.referenceNumber}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <p className="text-[11px] text-[var(--color-muted)] italic pt-1">
                Nothing is saved until you click the confirm button below.
              </p>

              {importError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-[12px] bg-rose-50 border border-rose-200 text-[var(--color-danger)] text-xs flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="font-medium">{importError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleConfirm}
                    disabled={isSubmitting}
                    className="px-2 py-0.5 rounded-[6px] bg-[var(--color-danger)] text-white font-semibold hover:bg-[var(--color-danger-hover)] cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Confirm Action Button */}
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setParsedResult(null)}
                  disabled={isSubmitting}
                  className="min-h-[38px] chest-button-secondary px-3.5 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  Discard
                </button>
                <button
                  type="button"
                  disabled={isSubmitting || parsedResult.isDuplicate}
                  onClick={handleConfirm}
                  className="min-h-[38px] chest-button-primary px-4 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {editDirection === 'credit' ? 'Add as deposit' : 'Add as expense'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
