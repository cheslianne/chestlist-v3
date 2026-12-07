import React, { useState, useMemo, useEffect, useRef } from 'react';
import { AccountWallet, DebtItem, DebtPayment, DebtType } from '../types';
import {
  formatPHP,
  pesosToCentavos,
  getManilaDateString,
  getUserSafeErrorMessage,
  GENERIC_USER_ERROR,
  getMatchingChannelForAccount,
  validatePaymentChannelAccountMatch,
  doesAccountMatchChannel,
  filterAccountsByChannel,
  getChannelDisplayLabel,
} from '../api';
import { AddDebtModal } from '../components/AddDebtModal';
import { DebtCompletionModal } from '../components/DebtCompletionModal';
import {
  CreditCard,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Clock,
  Plus,
  Calendar,
  X,
  Check,
  ChevronDown,
  History,
  Archive,
  Trash2,
  RotateCcw,
} from 'lucide-react';

interface DebtViewProps {
  debts: DebtItem[];
  accounts: AccountWallet[];
  targetFreeDateLabel?: string;
  onLogPayment: (
    debtId: string,
    amountCentavos: number,
    options?: {
      date?: string;
      time?: string;
      channel?: 'GCash' | 'Maya' | 'Bank' | 'Cash' | 'Other';
      paidFromAccount?: string;
    }
  ) => Promise<{ debt: DebtItem; isNewlyCompleted: boolean }>;
  onCreateDebt: (data: {
    title: string;
    creditor?: string;
    totalCentavos: number;
    type: DebtType;
    dueDate: string;
    dueTime?: string;
    remindersEnabled?: boolean;
    notes?: string;
  }) => Promise<void>;
  onArchiveDebt: (debtId: string) => Promise<void>;
  onUnarchiveDebt: (debtId: string) => Promise<void>;
  onDeletePayment: (debtId: string, paymentId: string) => Promise<void>;
}

export const DebtView: React.FC<DebtViewProps> = ({
  debts,
  accounts,
  targetFreeDateLabel,
  onLogPayment,
  onCreateDebt,
  onArchiveDebt,
  onUnarchiveDebt,
  onDeletePayment,
}) => {
  // Currently selected debt for the payment form and row highlighting
  const [selectedDebtId, setSelectedDebtId] = useState<string>(
    () => debts.find((d) => !d.isArchived)?.id || ''
  );

  // Scope filter for the right column Donut & History: 'all' or specific debt ID
  const [donutScopeId, setDonutScopeId] = useState<string>('all');

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [completionDebt, setCompletionDebt] = useState<DebtItem | null>(null);

  // Top banner dismiss state
  const [isReminderDismissed, setIsReminderDismissed] = useState(false);

  // Success toast state
  const [showSuccessToast, setShowSuccessToast] = useState(false);

  // Payment Form State
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payDate, setPayDate] = useState(() => getManilaDateString());
  const [payTime, setPayTime] = useState('12:00');
  const [payChannel, setPayChannel] = useState<'GCash' | 'Maya' | 'Bank' | 'Cash' | 'Other'>('GCash');
  const [paidFromAccount, setPaidFromAccount] = useState<string>('');
  const [accountClearedNote, setAccountClearedNote] = useState<string | null>(null);
  const [isNoAccountConfirmOpen, setIsNoAccountConfirmOpen] = useState(false);
  const goBackNoAccountBtnRef = useRef<HTMLButtonElement>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [isSubmittingPay, setIsSubmittingPay] = useState(false);

  // Delete payment modal & error state
  const [deletingPayment, setDeletingPayment] = useState<(DebtPayment & { debtTitle: string }) | null>(null);
  const [isDeletingPayment, setIsDeletingPayment] = useState(false);
  const [deletePaymentError, setDeletePaymentError] = useState<{
    debtId: string;
    paymentId: string;
    message: string;
  } | null>(null);
  const cancelDeleteBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!deletingPayment) return;
    cancelDeleteBtnRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeletingPayment) {
        setDeletingPayment(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deletingPayment, isDeletingPayment]);

  useEffect(() => {
    if (!isNoAccountConfirmOpen) return;
    goBackNoAccountBtnRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmittingPay) {
        setIsNoAccountConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isNoAccountConfirmOpen, isSubmittingPay]);

  // Archived debts section state
  const [isArchivedExpanded, setIsArchivedExpanded] = useState(false);
  const [unarchivingDebtId, setUnarchivingDebtId] = useState<string | null>(null);
  const [unarchiveError, setUnarchiveError] = useState<{
    debtId: string;
    message: string;
  } | null>(null);

  // Filter out archived debts for the active tracker list
  const activeDebts = useMemo(() => debts.filter((d) => !d.isArchived), [debts]);
  const archivedDebts = useMemo(() => debts.filter((d) => d.isArchived), [debts]);

  const selectedPaidFromAccount = useMemo(
    () =>
      paidFromAccount
        ? accounts.find((acc) => acc.name === paidFromAccount)
        : undefined,
    [accounts, paidFromAccount]
  );

  const parsedPayAmount = parseFloat(payAmountStr);
  const payAmountCentavos =
    !isNaN(parsedPayAmount) && parsedPayAmount > 0
      ? pesosToCentavos(parsedPayAmount)
      : 0;
  const exceedsPaidFromAccountBalance = Boolean(
    selectedPaidFromAccount && payAmountCentavos > selectedPaidFromAccount.balanceCentavos
  );

  const channelMismatchError = useMemo(
    () => validatePaymentChannelAccountMatch(payChannel, selectedPaidFromAccount),
    [payChannel, selectedPaidFromAccount]
  );

  const filteredAccounts = useMemo(
    () => filterAccountsByChannel(accounts, payChannel),
    [accounts, payChannel]
  );

  // Keep selectedDebt synchronized
  useEffect(() => {
    if (activeDebts.length > 0) {
      const exists = activeDebts.some((d) => d.id === selectedDebtId);
      if (!exists) {
        setSelectedDebtId(activeDebts[0].id);
      }
    }
  }, [activeDebts, selectedDebtId]);

  const selectedDebt = useMemo(() => {
    return activeDebts.find((d) => d.id === selectedDebtId) || activeDebts[0] || null;
  }, [activeDebts, selectedDebtId]);

  // Active reminder banner logic: 3 days before (warning) or due today (danger). Overdue nudges OFF.
  const activeReminder = useMemo(() => {
    if (isReminderDismissed) return null;
    // Find first debt due today or due in 3 days with remindersEnabled
    for (const d of activeDebts) {
      if (d.remindersEnabled && d.remainingCentavos > 0) {
        if (d.daysLeft === 0) {
          return {
            debt: d,
            type: 'due_today' as const,
            message: `Due today: ${d.title}.`,
          };
        }
        if (d.daysLeft === 3) {
          return {
            debt: d,
            type: 'due_soon' as const,
            message: `Reminder: ${d.title} (${formatPHP(d.remainingCentavos)}) is due in 3 days.`,
          };
        }
      }
    }
    return null;
  }, [activeDebts, isReminderDismissed]);

  // Totals for 'All debts' scope
  const allDebtsTotalCentavos = useMemo(() => {
    return activeDebts.reduce((sum, d) => sum + d.totalCentavos, 0);
  }, [activeDebts]);

  const allDebtsPaidCentavos = useMemo(() => {
    return activeDebts.reduce((sum, d) => sum + d.paidCentavos, 0);
  }, [activeDebts]);

  const allDebtsRemainingCentavos = useMemo(() => {
    return Math.max(0, allDebtsTotalCentavos - allDebtsPaidCentavos);
  }, [allDebtsTotalCentavos, allDebtsPaidCentavos]);

  const allDebtsPercentage = useMemo(() => {
    return allDebtsTotalCentavos > 0
      ? Math.round((allDebtsPaidCentavos / allDebtsTotalCentavos) * 100)
      : 100;
  }, [allDebtsTotalCentavos, allDebtsPaidCentavos]);

  // Stats for the active donut view (All or Specific)
  const donutData = useMemo(() => {
    if (donutScopeId === 'all' || !selectedDebt) {
      return {
        title: 'All debts',
        total: allDebtsTotalCentavos,
        paid: allDebtsPaidCentavos,
        remaining: allDebtsRemainingCentavos,
        percent: allDebtsPercentage,
      };
    }
    const current = activeDebts.find((d) => d.id === donutScopeId) || selectedDebt;
    return {
      title: current.title,
      total: current.totalCentavos,
      paid: current.paidCentavos,
      remaining: current.remainingCentavos,
      percent: current.percentagePaid,
    };
  }, [donutScopeId, selectedDebt, activeDebts, allDebtsTotalCentavos, allDebtsPaidCentavos, allDebtsRemainingCentavos, allDebtsPercentage]);

  // Target free date: latest due date among active debts
  const computedTargetFreeDate = useMemo(() => {
    if (targetFreeDateLabel) return targetFreeDateLabel;
    const unpaid = activeDebts.filter((d) => d.remainingCentavos > 0);
    if (unpaid.length === 0) return 'All settled';
    const sorted = [...unpaid].sort((a, b) => b.dueDate.localeCompare(a.dueDate));
    const latest = sorted[0].dueDate;
    const [y, m, d] = latest.split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[m - 1]} ${d}`;
  }, [targetFreeDateLabel, activeDebts]);

  // Payment history for right column (all or filtered by scope)
  const paymentHistory = useMemo(() => {
    if (donutScopeId === 'all') {
      const allPayments: Array<DebtPayment & { debtTitle: string }> = [];
      activeDebts.forEach((d) => {
        (d.payments || []).forEach((p) => {
          allPayments.push({ ...p, debtTitle: d.title });
        });
      });
      return allPayments.sort((a, b) => b.createdAt - a.createdAt);
    }
    const target = activeDebts.find((d) => d.id === donutScopeId) || selectedDebt;
    if (!target) return [];
    return (target.payments || []).map((p) => ({ ...p, debtTitle: target.title }));
  }, [donutScopeId, activeDebts, selectedDebt]);

  // Handle Pay Full button click: fills exact remaining centavos
  const handlePayFull = () => {
    if (!selectedDebt) return;
    const remainingPesos = (selectedDebt.remainingCentavos / 100).toString();
    setPayAmountStr(remainingPesos);
    setPayError(null);
  };

  const validatePaymentForm = (): number | null => {
    if (!selectedDebt || channelMismatchError) return null;

    const numericAmount = parseFloat(payAmountStr);
    if (!payAmountStr.trim() || isNaN(numericAmount) || numericAmount <= 0) {
      setPayError('Enter an amount greater than ₱0.');
      return null;
    }

    const centavos = pesosToCentavos(numericAmount);
    if (centavos > selectedDebt.remainingCentavos) {
      setPayError("That's more than what's left on this debt.");
      return null;
    }

    return centavos;
  };

  const performSavePayment = async () => {
    if (!selectedDebt) return;
    const centavos = validatePaymentForm();
    if (centavos === null) return;

    try {
      setIsSubmittingPay(true);
      setPayError(null);

      const result = await onLogPayment(selectedDebt.id, centavos, {
        date: payDate,
        time: payTime,
        channel: payChannel,
        paidFromAccount: paidFromAccount || undefined,
      });

      setIsNoAccountConfirmOpen(false);
      setAccountClearedNote(null);

      // Show success toast
      setShowSuccessToast(true);
      setTimeout(() => setShowSuccessToast(false), 3000);

      // Reset payment input
      setPayAmountStr('');

      // If debt reached remaining 0, open completion modal
      if (result.isNewlyCompleted) {
        setCompletionDebt(result.debt);
      }
    } catch (err) {
      console.error('[Chestlist][DebtView][logPayment]', err);
      setIsNoAccountConfirmOpen(false);
      setPayError(getUserSafeErrorMessage(err));
    } finally {
      setIsSubmittingPay(false);
    }
  };

  // Submit payment handler
  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const centavos = validatePaymentForm();
    if (centavos === null) return;
    if (!paidFromAccount) {
      setIsNoAccountConfirmOpen(true);
      return;
    }
    await performSavePayment();
  };

  // Delete payment handler
  const performDeletePayment = async (debtId: string, paymentId: string) => {
    try {
      setIsDeletingPayment(true);
      setDeletePaymentError(null);
      await onDeletePayment(debtId, paymentId);
      setDeletingPayment(null);
    } catch (err) {
      console.error('[Chestlist][DebtView][deletePayment]', err);
      setDeletingPayment(null);
      setDeletePaymentError({
        debtId,
        paymentId,
        message: getUserSafeErrorMessage(err),
      });
    } finally {
      setIsDeletingPayment(false);
    }
  };

  // Unarchive debt handler
  const performUnarchiveDebt = async (debtId: string) => {
    try {
      setUnarchivingDebtId(debtId);
      setUnarchiveError(null);
      await onUnarchiveDebt(debtId);
    } catch (err) {
      console.error('[Chestlist][DebtView][unarchiveDebt]', err);
      setUnarchiveError({
        debtId,
        message: getUserSafeErrorMessage(err),
      });
    } finally {
      setUnarchivingDebtId(null);
    }
  };

  // Render status chip with mandatory text and line icon
  const renderStatusChip = (debt: DebtItem) => {
    switch (debt.status) {
      case 'paid':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-[var(--color-success)] border border-emerald-200 shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
            <span>Paid (100%)</span>
          </span>
        );
      case 'overdue':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-[var(--color-danger)] border border-rose-200 shrink-0">
            <AlertCircle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
            <span>Overdue ({Math.abs(debt.daysLeft)}d ago)</span>
          </span>
        );
      case 'due soon':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-[var(--color-warning)] border border-amber-300 shrink-0">
            <AlertTriangle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
            <span>{debt.daysLeft === 0 ? 'Due today' : `Due in ${debt.daysLeft}d`}</span>
          </span>
        );
      case 'active':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
            <Clock className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
            <span>Active ({debt.daysLeft}d left)</span>
          </span>
        );
    }
  };

  // SVG Donut math for 800ms animated circle
  const radius = 46;
  const circumference = 2 * Math.PI * radius; // ~289.02
  const strokeDashoffset = circumference - (donutData.percent / 100) * circumference;

  return (
    <div className="space-y-6 pb-20 md:pb-12 animate-in fade-in duration-300">
      {/* 1. Conditional Reminder Banner (Warning 3 days before; Danger on due date) */}
      {activeReminder && (
        <div
          className={`p-4 rounded-[18px] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-in fade-up duration-300 ${
            activeReminder.type === 'due_today'
              ? 'bg-rose-50/95 border border-rose-200 text-rose-950'
              : 'bg-amber-50/90 border border-amber-200/90 text-amber-950'
          }`}
          role="region"
          aria-label="Debt reminder"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                activeReminder.type === 'due_today'
                  ? 'bg-rose-100 text-[var(--color-danger)]'
                  : 'bg-amber-100 text-[var(--color-warning)]'
              }`}
            >
              <AlertTriangle className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold">{activeReminder.message}</p>
              <p className="text-xs opacity-85 hidden sm:block">
                {activeReminder.type === 'due_today'
                  ? 'Payment is scheduled for today. Settle before 11:59 PM.'
                  : 'Settle in advance to avoid late payment charges.'}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSelectedDebtId(activeReminder.debt.id);
                setPayAmountStr((activeReminder.debt.remainingCentavos / 100).toString());
              }}
              className={`px-3.5 py-2 min-h-[36px] rounded-[10px] text-xs font-semibold text-white transition-colors cursor-pointer ${
                activeReminder.type === 'due_today'
                  ? 'bg-[var(--color-danger)] hover:bg-[var(--color-danger-hover)]'
                  : 'bg-[var(--color-warning)] hover:bg-amber-900'
              }`}
            >
              Log payment
            </button>
            <button
              type="button"
              onClick={() => setIsReminderDismissed(true)}
              className="w-8 h-8 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-black/5 transition-colors cursor-pointer"
              aria-label="Dismiss reminder banner"
            >
              <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* 2. Top Header & Add Debt action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--color-border)]">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--color-text)] tracking-tight font-['Plus_Jakarta_Sans']">
            Debt & installment tracker
          </h1>
          <p className="text-xs sm:text-sm text-[var(--color-muted)] mt-0.5">
            Keep clear tabs on student loans, PayLater balances, and shared splits
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsAddModalOpen(true)}
          className="chest-button-primary px-4 py-2.5 min-h-[40px] text-xs font-semibold flex items-center gap-2 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
          <span>Add debt</span>
        </button>
      </div>

      {/* Success Toast Notification */}
      {showSuccessToast && (
        <div
          className="fixed bottom-20 sm:bottom-8 left-4 right-4 sm:left-auto sm:right-6 z-50 p-3.5 px-4 rounded-[14px] bg-[var(--color-success)] text-white shadow-xl flex items-center justify-center sm:justify-start gap-2 text-xs font-semibold animate-in slide-in-from-bottom duration-200"
          role="status"
          aria-live="polite"
        >
          <Check className="w-4 h-4 text-emerald-200 shrink-0" strokeWidth={2.5} aria-hidden="true" />
          <span>Payment saved.</span>
        </div>
      )}

      {/* Empty State if no active debts */}
      {activeDebts.length === 0 ? (
        <div className="chest-card p-10 sm:p-12 text-center max-w-lg mx-auto space-y-4 my-8 bg-white">
          <div className="w-16 h-16 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto text-[var(--color-success)]">
            <CheckCircle2 className="w-8 h-8" strokeWidth={2} aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[var(--color-text)] font-['Plus_Jakarta_Sans']">
              You have no active debts. Great job!
            </h2>
            <p className="text-xs text-[var(--color-muted)] mt-1 max-w-sm mx-auto leading-relaxed">
              All your student dues, PayLater installments, and borrowed amounts are completely settled.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="chest-button-primary px-5 py-2.5 min-h-[40px] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            <span>Add a debt obligation</span>
          </button>
        </div>
      ) : (
        /* 3. Main 2-Column Split: Left (List + Log Payment Card) & Right (Donut + History + Free Date) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7">
          {/* ================= LEFT COLUMN (Cards list + Log payment card) ================= */}
          <div className="lg:col-span-7 space-y-6">
            {/* Debts List */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <h2 className="text-sm font-bold text-[var(--color-text)]">
                  Obligations ({activeDebts.length})
                </h2>
                <span className="text-xs text-[var(--color-muted)]">
                  Select a card to log a payment
                </span>
              </div>

              <ul className="space-y-3">
                {activeDebts.map((item) => {
                  const isSelected = selectedDebt?.id === item.id;
                  const isOverdue = item.status === 'overdue';
                  const clampedPct = Math.min(100, Math.max(0, item.percentagePaid));

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          setSelectedDebtId(item.id);
                          setDonutScopeId(item.id);
                        }}
                        className={`chest-card w-full text-left p-4 sm:p-5 transition-[border-color,box-shadow] duration-200 cursor-pointer relative overflow-hidden ${
                          isSelected
                            ? 'border-[var(--color-primary)] ring-2 ring-[var(--color-primary)]/20 shadow-md bg-white'
                            : 'hover:border-slate-300 hover:shadow-xs bg-white'
                        } ${isOverdue ? 'border-l-4 border-l-[var(--color-danger)]' : ''}`}
                      >
                        {/* Top Row: Title, Creditor, Status Chip */}
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-base font-bold text-[var(--color-text)] tracking-tight">
                                {item.title}
                              </h3>
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--color-container)]/60 text-[var(--color-text)]">
                                {item.type}
                              </span>
                            </div>
                            {item.creditor && item.creditor !== item.title && (
                              <p className="text-xs text-[var(--color-muted)] mt-0.5">
                                Creditor: {item.creditor}
                              </p>
                            )}
                          </div>

                          {renderStatusChip(item)}
                        </div>

                        {/* Amounts Grid */}
                        <div className="mt-3.5 grid grid-cols-3 gap-2 p-3 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border)]">
                          <div>
                            <span className="text-[11px] font-medium text-[var(--color-muted)] block">
                              Total
                            </span>
                            <span className="text-xs sm:text-sm font-bold text-[var(--color-text)] tabular-numbers">
                              {formatPHP(item.totalCentavos)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] font-medium text-[var(--color-muted)] block">
                              Paid
                            </span>
                            <span className="text-xs sm:text-sm font-bold text-[var(--color-success)] tabular-numbers">
                              {formatPHP(item.paidCentavos)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] font-medium text-[var(--color-muted)] block">
                              Remaining
                            </span>
                            <span className="text-xs sm:text-sm font-extrabold text-[var(--color-danger)] tabular-numbers">
                              {formatPHP(item.remainingCentavos)}
                            </span>
                          </div>
                        </div>

                        {/* Progress Bar & Percentage */}
                        <div className="mt-3 space-y-1.5">
                          <div
                            role="progressbar"
                            aria-valuenow={clampedPct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${item.title} repayment progress`}
                            className="w-full bg-slate-100 rounded-full h-2 overflow-hidden"
                          >
                            <div
                              className="h-full rounded-full bg-[var(--color-success)] transition-[width] duration-700"
                              style={{ width: `${clampedPct}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-muted)]">
                            <div className="flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                Due: {item.dueDate}
                                {item.dueTime ? ` at ${item.dueTime}` : ''}
                              </span>
                            </div>
                            <span className="font-semibold tabular-numbers text-[var(--color-text)]">
                              {item.percentagePaid}% paid
                            </span>
                          </div>
                        </div>

                        {item.notes && (
                          <p className="mt-2 text-xs text-[var(--color-muted)] italic truncate">
                            Note: {item.notes}
                          </p>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Log Payment Card for the Selected Debt */}
            {selectedDebt && (
              <div className="chest-card p-5 sm:p-6 bg-white space-y-4 border-t-2 border-t-[var(--color-primary)]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[var(--color-border)]">
                  <div>
                    <h2 className="text-base font-bold text-[var(--color-text)] flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-[var(--color-primary)] shrink-0" aria-hidden="true" />
                      <span>Log payment for {selectedDebt.title}</span>
                    </h2>
                    <p className="text-xs text-[var(--color-muted)]">
                      Record a partial or full payment with optional account deduction
                    </p>
                  </div>

                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-[var(--color-danger)] border border-rose-200 tabular-numbers self-start sm:self-auto shrink-0">
                    {formatPHP(selectedDebt.remainingCentavos)} left
                  </span>
                </div>

                <form onSubmit={handleSavePayment} noValidate className="space-y-4">
                  {/* Amount Input with Pay Full button */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="debt-pay-amount"
                        className="block text-xs font-semibold text-[var(--color-text)]"
                      >
                        Amount paid (PHP)
                      </label>
                      <button
                        type="button"
                        onClick={handlePayFull}
                        className="text-xs font-semibold text-[var(--color-primary)] hover:underline cursor-pointer"
                      >
                        Pay full ({formatPHP(selectedDebt.remainingCentavos)})
                      </button>
                    </div>

                    <div className="relative">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[var(--color-muted)]">
                        ₱
                      </span>
                      <input
                        id="debt-pay-amount"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="1"
                        placeholder="e.g. 1500"
                        value={payAmountStr}
                        aria-invalid={payError ? 'true' : 'false'}
                        aria-describedby={payError ? 'debt-pay-amount-error' : undefined}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPayAmountStr(val);
                          const num = parseFloat(val);
                          if (!isNaN(num) && num > 0 && num <= selectedDebt.remainingCentavos / 100) {
                            setPayError(null);
                          }
                        }}
                        className={`chest-input w-full pl-8 pr-3.5 py-2.5 text-sm tabular-numbers font-medium ${
                          payError ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)]' : ''
                        }`}
                      />
                    </div>

                    {payError && (
                      <div
                        id="debt-pay-amount-error"
                        className="mt-1.5 text-xs text-[var(--color-danger)] flex items-center justify-between gap-2 font-medium animate-in fade-in"
                        role="alert"
                      >
                        <div className="flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{payError}</span>
                        </div>
                        {payError === GENERIC_USER_ERROR && (
                          <button
                            type="button"
                            onClick={performSavePayment}
                            disabled={isSubmittingPay}
                            className="px-2.5 py-0.5 rounded-[6px] bg-[var(--color-danger)] text-white font-semibold hover:bg-[var(--color-danger-hover)] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Date & Time Pickers */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor="debt-pay-date"
                        className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
                      >
                        Payment date
                      </label>
                      <input
                        id="debt-pay-date"
                        type="date"
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                        className="chest-input w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="debt-pay-time"
                        className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
                      >
                        Time
                      </label>
                      <input
                        id="debt-pay-time"
                        type="time"
                        value={payTime}
                        onChange={(e) => setPayTime(e.target.value)}
                        className="chest-input w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>

                  {/* Channel & Account Dropdown */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor="debt-pay-channel"
                        className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
                      >
                        Payment channel
                      </label>
                      <select
                        id="debt-pay-channel"
                        value={payChannel}
                        aria-invalid={channelMismatchError ? 'true' : 'false'}
                        onChange={(e) => {
                          const nextChannel = e.target.value as DebtPayment['channel'];
                          setPayChannel(nextChannel);
                          if (paidFromAccount) {
                            const currentAcc = accounts.find((acc) => acc.name === paidFromAccount);
                            if (!currentAcc || !doesAccountMatchChannel(currentAcc, nextChannel)) {
                              setPaidFromAccount('');
                              setAccountClearedNote(
                                `Account cleared because it doesn't match ${getChannelDisplayLabel(nextChannel)}.`
                              );
                            } else {
                              setAccountClearedNote(null);
                            }
                          } else {
                            setAccountClearedNote(null);
                          }
                        }}
                        className={`chest-input w-full px-3.5 py-2.5 text-sm cursor-pointer ${
                          channelMismatchError ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)]' : ''
                        }`}
                      >
                        <option value="GCash">GCash</option>
                        <option value="Maya">Maya</option>
                        <option value="Bank">Bank Transfer</option>
                        <option value="Cash">Cash on Hand</option>
                        <option value="Other">Other</option>
                      </select>
                      {channelMismatchError && (
                        <div
                          className="mt-1.5 text-xs text-[var(--color-danger)] flex items-start gap-1 font-medium animate-in fade-in"
                          role="alert"
                        >
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{channelMismatchError}</span>
                        </div>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="debt-pay-from-account"
                        className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
                      >
                        Paid from account (optional)
                      </label>
                      <select
                        id="debt-pay-from-account"
                        value={paidFromAccount}
                        onChange={(e) => {
                          const nextAccount = e.target.value;
                          setPaidFromAccount(nextAccount);
                          setAccountClearedNote(null);
                          if (nextAccount) {
                            const matchedAcc = accounts.find((acc) => acc.name === nextAccount);
                            if (matchedAcc) {
                              setPayChannel(getMatchingChannelForAccount(matchedAcc));
                            }
                          }
                        }}
                        className="chest-input w-full px-3.5 py-2.5 text-sm cursor-pointer"
                      >
                        <option value="">None / External wallet</option>
                        {filteredAccounts.map((acc) => (
                          <option key={acc.id} value={acc.name}>
                            {acc.name} ({formatPHP(acc.balanceCentavos)})
                          </option>
                        ))}
                      </select>
                      {accountClearedNote && (
                        <p className="mt-1.5 text-xs text-[var(--color-muted)]" role="status">
                          {accountClearedNote}
                        </p>
                      )}
                      {exceedsPaidFromAccountBalance && selectedPaidFromAccount && (
                        <p
                          role="status"
                          className="mt-1.5 text-xs text-amber-950 bg-amber-50 border border-amber-200 rounded-[10px] px-2.5 py-2 flex items-start gap-1.5"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 text-[var(--color-warning)] shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            This is more than the balance in {selectedPaidFromAccount.name}. You can still save it, but you may want to update your balance.
                          </span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Submit Button */}
                  <div className="pt-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={
                        isSubmittingPay ||
                        Boolean(channelMismatchError) ||
                        Boolean(payError && payError !== GENERIC_USER_ERROR)
                      }
                      className="chest-button-primary px-6 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-[44px]"
                    >
                      {isSubmittingPay ? 'Saving payment...' : 'Save payment'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>

          {/* ================= RIGHT COLUMN (Donut + Scope Dropdown + Free Date + History) ================= */}
          <div className="lg:col-span-5 space-y-6">
            {/* Progress Donut Card */}
            <div className="chest-card p-5 sm:p-6 bg-white space-y-5">
              {/* Scope Switcher Dropdown */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--color-border)]">
                <h2 className="text-sm font-bold text-[var(--color-text)]">
                  Progress overview
                </h2>

                <div className="relative min-w-0 max-w-full">
                  <select
                    value={donutScopeId}
                    onChange={(e) => {
                      setDonutScopeId(e.target.value);
                      if (e.target.value !== 'all') {
                        setSelectedDebtId(e.target.value);
                      }
                    }}
                    className="chest-input py-1.5 pl-3 pr-7 text-xs font-semibold cursor-pointer appearance-none bg-white max-w-full truncate"
                    aria-label="Select progress scope"
                  >
                    <option value="all">
                      All debts ({allDebtsPercentage}% paid)
                    </option>
                    {activeDebts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title} ({d.percentagePaid}% paid)
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--color-muted)] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                </div>
              </div>

              {/* SVG Donut Illustration (800ms Clockwise Draw-in Animation) */}
              <div className="flex flex-col items-center justify-center py-2">
                <div className="relative w-44 h-44 flex items-center justify-center">
                  <svg
                    className="w-44 h-44 -rotate-90 transform"
                    viewBox="0 0 120 120"
                    role="img"
                    aria-label={`Debt payment progress: ${donutData.percent}% paid`}
                  >
                    {/* Background ring */}
                    <circle
                      cx="60"
                      cy="60"
                      r={radius}
                      fill="transparent"
                      stroke="#E5E7EB"
                      strokeWidth="11"
                    />
                    {/* Paid arc */}
                    <circle
                      cx="60"
                      cy="60"
                      r={radius}
                      fill="transparent"
                      stroke="var(--color-success)"
                      strokeWidth="11"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                      strokeLinecap="round"
                      style={{
                        transition: 'stroke-dashoffset 800ms ease-out',
                      }}
                    />
                  </svg>

                  {/* Center Label: "62% paid" & "₱5,200 of ₱8,400" */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                    <span className="text-2xl font-extrabold text-[var(--color-text)] tracking-tight font-['Plus_Jakarta_Sans'] tabular-numbers">
                      {donutData.percent}%
                    </span>
                    <span className="text-xs font-bold text-[var(--color-success)] mt-0.5">
                      paid
                    </span>
                    <span className="text-[11px] font-semibold text-[var(--color-muted)] tabular-numbers mt-1">
                      {formatPHP(donutData.paid)} of {formatPHP(donutData.total)}
                    </span>
                  </div>
                </div>

                {/* Caption: "₱3,200 to go." */}
                <p className="text-xs font-bold text-[var(--color-text)] mt-3">
                  <span className="text-[var(--color-danger)] tabular-numbers">{formatPHP(donutData.remaining)}</span> to go.
                </p>
              </div>

              {/* Target Free Date Stat */}
              <div className="p-3.5 rounded-[16px] bg-[var(--color-container)]/35 border border-[var(--color-border)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[var(--color-container)] flex items-center justify-center text-[var(--color-primary)] shrink-0">
                    <Calendar className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-[var(--color-muted)] block">
                      Target free date
                    </span>
                    <span className="text-sm font-bold text-[var(--color-text)]">
                      {computedTargetFreeDate}
                    </span>
                  </div>
                </div>

                <span className="text-xs text-[var(--color-muted)] font-medium">
                  Latest active due date
                </span>
              </div>
            </div>

            {/* Payment History Card */}
            <div className="chest-card p-5 sm:p-6 bg-white space-y-4">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-border)]">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-[var(--color-primary)]" strokeWidth={1.75} aria-hidden="true" />
                  <h2 className="text-sm font-bold text-[var(--color-text)]">
                    Payment history
                  </h2>
                </div>

                <span className="text-xs text-[var(--color-muted)]">
                  {paymentHistory.length} {paymentHistory.length === 1 ? 'record' : 'records'}
                </span>
              </div>

              {deletePaymentError && (
                <div
                  role="alert"
                  className="p-3 rounded-[14px] bg-rose-50 border border-rose-200 text-[var(--color-danger)] text-xs flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="font-semibold">{deletePaymentError.message}</span>
                  </div>
                  <button
                    type="button"
                    disabled={isDeletingPayment}
                    onClick={() =>
                      performDeletePayment(deletePaymentError.debtId, deletePaymentError.paymentId)
                    }
                    className="px-2.5 py-1 rounded-[8px] bg-[var(--color-danger)] text-white font-semibold hover:bg-[var(--color-danger-hover)] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    Retry
                  </button>
                </div>
              )}

              {paymentHistory.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--color-muted)]">
                  No payments recorded for this selection yet.
                </div>
              ) : (
                <ul className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {paymentHistory.map((pay) => (
                    <li
                      key={pay.id}
                      className="p-3 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-[var(--color-text)] block truncate">
                          {pay.debtTitle}
                        </span>
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-muted)] mt-0.5 flex-wrap">
                          <span>{pay.date}</span>
                          {pay.time && <span>· {pay.time}</span>}
                          <span>· via {pay.channel}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <span className="text-xs font-bold text-[var(--color-success)] tabular-numbers block">
                            +{formatPHP(pay.amountCentavos)}
                          </span>
                          {pay.paidFromAccount && (
                            <span className="text-[11px] text-[var(--color-muted)]">
                              from {pay.paidFromAccount}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setDeletingPayment(pay)}
                          className="min-w-[36px] min-h-[36px] rounded-[10px] bg-rose-50/80 hover:bg-rose-100 text-[var(--color-danger)] transition-colors cursor-pointer shrink-0 flex items-center justify-center"
                          aria-label={`Delete payment of ${formatPHP(pay.amountCentavos)} for ${pay.debtTitle}`}
                          title="Delete payment"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. Collapsed Archived Debts Section at the bottom (hidden when there are none) */}
      {archivedDebts.length > 0 && (
        <section className="chest-card bg-white overflow-hidden" aria-label="Archived debts">
          <button
            type="button"
            aria-expanded={isArchivedExpanded}
            onClick={() => setIsArchivedExpanded((prev) => !prev)}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[var(--color-surface)]/70 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[var(--color-container)]/60 flex items-center justify-center text-[var(--color-primary)] shrink-0">
                <Archive className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--color-text)] font-['Plus_Jakarta_Sans']">
                  Archived debts ({archivedDebts.length})
                </h2>
                <p className="text-xs text-[var(--color-muted)]">
                  Settled or archived obligations and their payment records
                </p>
              </div>
            </div>

            <ChevronDown
              className={`w-4 h-4 text-[var(--color-muted)] transition-transform duration-200 shrink-0 ${
                isArchivedExpanded ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {isArchivedExpanded && (
            <div className="px-5 pb-5 pt-3 border-t border-[var(--color-border)] space-y-4 animate-in fade-in duration-150">
              {unarchiveError && (
                <div
                  role="alert"
                  className="p-3 rounded-[14px] bg-rose-50 border border-rose-200 text-[var(--color-danger)] text-xs flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="font-semibold">{unarchiveError.message}</span>
                  </div>
                  <button
                    type="button"
                    disabled={unarchivingDebtId === unarchiveError.debtId}
                    onClick={() => performUnarchiveDebt(unarchiveError.debtId)}
                    className="px-2.5 py-1 rounded-[8px] bg-[var(--color-danger)] text-white font-semibold hover:bg-[var(--color-danger-hover)] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    Retry
                  </button>
                </div>
              )}

              {deletePaymentError &&
                archivedDebts.some((d) => d.id === deletePaymentError.debtId) && (
                  <div
                    role="alert"
                    className="p-3 rounded-[14px] bg-rose-50 border border-rose-200 text-[var(--color-danger)] text-xs flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="font-semibold">{deletePaymentError.message}</span>
                    </div>
                    <button
                      type="button"
                      disabled={isDeletingPayment}
                      onClick={() =>
                        performDeletePayment(
                          deletePaymentError.debtId,
                          deletePaymentError.paymentId
                        )
                      }
                      className="px-2.5 py-1 rounded-[8px] bg-[var(--color-danger)] text-white font-semibold hover:bg-[var(--color-danger-hover)] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      Retry
                    </button>
                  </div>
                )}

              <div className="space-y-3">
                {archivedDebts.map((debt) => (
                  <div
                    key={debt.id}
                    className="p-4 rounded-[16px] bg-[var(--color-surface)] border border-[var(--color-border)] space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-bold text-[var(--color-text)]">
                            {debt.title}
                          </h3>
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--color-container)]/60 text-[var(--color-text)]">
                            {debt.type}
                          </span>
                          {renderStatusChip(debt)}
                        </div>
                        <div className="mt-1.5 flex items-center gap-4 text-xs text-[var(--color-muted)] flex-wrap">
                          <span>
                            Total:{' '}
                            <strong className="text-[var(--color-text)] tabular-numbers">
                              {formatPHP(debt.totalCentavos)}
                            </strong>
                          </span>
                          <span>
                            Paid:{' '}
                            <strong className="text-[var(--color-success)] tabular-numbers">
                              {formatPHP(debt.paidCentavos)}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={unarchivingDebtId === debt.id}
                        onClick={() => performUnarchiveDebt(debt.id)}
                        className="chest-button-secondary px-3.5 py-2 min-h-[38px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-center shrink-0 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[var(--color-primary)]" strokeWidth={1.9} aria-hidden="true" />
                        <span>
                          {unarchivingDebtId === debt.id ? 'Unarchiving...' : 'Unarchive'}
                        </span>
                      </button>
                    </div>

                    {/* Payments inside archived debt */}
                    <div className="pt-2.5 border-t border-[var(--color-border)]/70 space-y-2">
                      <span className="text-xs font-semibold text-[var(--color-muted)] block">
                        Payments ({debt.payments.length})
                      </span>

                      {debt.payments.length === 0 ? (
                        <p className="text-xs text-[var(--color-muted)]">
                          No payments recorded.
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {debt.payments.map((pay) => (
                            <li
                              key={pay.id}
                              className="p-2.5 rounded-[12px] bg-white border border-[var(--color-border)] flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-xs text-[var(--color-muted)] flex-wrap">
                                  <span className="font-medium text-[var(--color-text)]">
                                    {pay.date}
                                  </span>
                                  {pay.time && <span>· {pay.time}</span>}
                                  <span>· via {pay.channel}</span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <div className="text-right">
                                  <span className="text-xs font-bold text-[var(--color-success)] tabular-numbers block">
                                    +{formatPHP(pay.amountCentavos)}
                                  </span>
                                  {pay.paidFromAccount && (
                                    <span className="text-[11px] text-[var(--color-muted)]">
                                      from {pay.paidFromAccount}
                                    </span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeletingPayment({ ...pay, debtTitle: debt.title })
                                  }
                                  className="min-w-[36px] min-h-[36px] rounded-[10px] bg-rose-50/80 hover:bg-rose-100 text-[var(--color-danger)] transition-colors cursor-pointer shrink-0 flex items-center justify-center"
                                  aria-label={`Delete payment of ${formatPHP(pay.amountCentavos)} for ${debt.title}`}
                                  title="Delete payment"
                                >
                                  <Trash2 className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Add Debt Modal */}
      <AddDebtModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onCreateDebt={onCreateDebt}
      />

      {/* Debt Completion Celebration Modal */}
      <DebtCompletionModal
        debt={completionDebt}
        isOpen={Boolean(completionDebt)}
        onClose={() => setCompletionDebt(null)}
        onArchive={onArchiveDebt}
      />

      {/* Delete Payment Confirmation Modal */}
      {deletingPayment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-debt-payment-title"
          aria-describedby="delete-debt-payment-desc"
          onClick={() => {
            if (!isDeletingPayment) setDeletingPayment(null);
          }}
        >
          <div
            className="relative w-full max-w-sm rounded-[24px] bg-white border border-[var(--color-border)] p-6 shadow-2xl animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={isDeletingPayment}
              onClick={() => setDeletingPayment(null)}
              className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              aria-label="Close delete payment confirmation modal"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>

            <h2
              id="delete-debt-payment-title"
              className="text-base font-bold text-[var(--color-text)] pr-6"
            >
              Delete this payment?
            </h2>
            <p id="delete-debt-payment-desc" className="text-xs text-[var(--color-muted)] mt-2 leading-relaxed">
              {deletingPayment.paidFromAccount
                ? `This will add ${formatPHP(deletingPayment.amountCentavos)} back to ${deletingPayment.paidFromAccount} and restore the debt balance.`
                : 'This will restore the debt balance.'}
            </p>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                ref={cancelDeleteBtnRef}
                type="button"
                autoFocus
                disabled={isDeletingPayment}
                onClick={() => setDeletingPayment(null)}
                className="min-h-[40px] chest-button-secondary px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingPayment}
                onClick={() => performDeletePayment(deletingPayment.debtId, deletingPayment.id)}
                className="min-h-[40px] rounded-[12px] bg-[var(--color-danger)] hover:bg-[var(--color-danger-hover)] text-white px-4 py-2 text-xs font-semibold cursor-pointer shadow-xs transition-colors disabled:opacity-60"
              >
                {isDeletingPayment ? 'Deleting...' : 'Delete payment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Recording Payment Without an Account Modal */}
      {isNoAccountConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          aria-labelledby="no-account-confirm-title"
          aria-describedby="no-account-confirm-desc"
          onClick={() => {
            if (!isSubmittingPay) setIsNoAccountConfirmOpen(false);
          }}
        >
          <div
            className="relative w-full max-w-sm rounded-[24px] bg-white border border-[var(--color-border)] p-6 shadow-2xl animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={isSubmittingPay}
              onClick={() => setIsNoAccountConfirmOpen(false)}
              className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              aria-label="Close confirmation modal"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>

            <h2
              id="no-account-confirm-title"
              className="text-base font-bold text-[var(--color-text)] pr-6"
            >
              Record without an account?
            </h2>
            <p id="no-account-confirm-desc" className="text-xs text-[var(--color-muted)] mt-2 leading-relaxed">
              No account is selected, so this payment won't change any account balance in Chestlist. Record it anyway?
            </p>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                ref={goBackNoAccountBtnRef}
                type="button"
                autoFocus
                disabled={isSubmittingPay}
                onClick={() => setIsNoAccountConfirmOpen(false)}
                className="min-h-[40px] chest-button-secondary px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Go back
              </button>
              <button
                type="button"
                disabled={isSubmittingPay}
                onClick={performSavePayment}
                className="min-h-[40px] chest-button-primary px-4 py-2 text-xs font-semibold cursor-pointer shadow-xs transition-colors disabled:opacity-60"
              >
                {isSubmittingPay ? 'Recording...' : 'Record payment'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

