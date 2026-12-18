import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { Icon3D } from '../components/ui';
import {
  AccountType,
  AccountWallet,
  CategoryName,
  ExpenseCategory,
  SavingsGoal,
} from '@chestlist/domain/types';
import {
  formatPHP,
  getToday,
  formatPrettyDate,
  fromDbAccountType,
  formatTransactionTypeLabel,
  getUserSafeErrorMessage,
} from '../api';
import { AddAccountModal } from '../components/AddAccountModal';
import { UpdateBalanceModal } from '../components/UpdateBalanceModal';
import { PasteImportModal } from '../components/PasteImportModal';
import {
  ArrowLeft,
  Plus,
  FileText,
  Eye,
  EyeOff,
  RefreshCw,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  PiggyBank,
  Layers,
  Sparkles,
  AlertCircle,
} from 'lucide-react';

interface WalletViewProps {
  accounts: AccountWallet[];
  savingsGoals: SavingsGoal[];
  categories?: ExpenseCategory[];
  onBack?: () => void;
  onAddAccount: (data: {
    name: string;
    nickname?: string;
    type: AccountType;
    last4?: string;
    accountNumber?: string;
    startingBalanceCentavos: number;
    color: string;
    textColor?: string;
  }) => Promise<void>;
  onUpdateBalance: (accountId: string, newBalanceCentavos: number) => Promise<any>;
  onImportMessage: (params: {
    amountCentavos: number;
    merchant: string;
    direction: 'debit' | 'credit';
    category: CategoryName;
    accountId: string;
    accountName: string;
    referenceNumber?: string;
  }) => Promise<void>;
  onLinkGoalBackingAccount: (goalId: string, accountName: string) => Promise<void>;
}

// Minimalist Empty Chest Illustration for Empty State

export const WalletView: React.FC<WalletViewProps> = ({
  accounts,
  savingsGoals,
  categories,
  onBack,
  onAddAccount,
  onUpdateBalance,
  onImportMessage,
  onLinkGoalBackingAccount,
}) => {
  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isPasteModalOpen, setIsPasteModalOpen] = useState(false);
  const [balanceModalAccount, setBalanceModalAccount] = useState<AccountWallet | null>(null);

  // Expanded card in stack
  const [expandedAccountId, setExpandedAccountId] = useState<string | null>(
    accounts[0]?.id || null
  );

  // Stack vs Grid layout toggle
  const [isSpreadView, setIsSpreadView] = useState(false);

  // Eye reveal state for account numbers with 10-second auto-hide
  const [revealedAccountIds, setRevealedAccountIds] = useState<Record<string, boolean>>({});
  const hideTimersRef = useRef<Record<string, NodeJS.Timeout>>({});

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      Object.values(hideTimersRef.current).forEach((t) => clearTimeout(t));
    };
  }, []);

  const handleToggleRevealNumber = (accId: string) => {
    setRevealedAccountIds((prev) => {
      const isCurrentlyRevealed = Boolean(prev[accId]);
      if (isCurrentlyRevealed) {
        if (hideTimersRef.current[accId]) {
          clearTimeout(hideTimersRef.current[accId]);
          delete hideTimersRef.current[accId];
        }
        return { ...prev, [accId]: false };
      } else {
        // Schedule auto-hide in 10 seconds
        if (hideTimersRef.current[accId]) {
          clearTimeout(hideTimersRef.current[accId]);
        }
        hideTimersRef.current[accId] = setTimeout(() => {
          setRevealedAccountIds((latest) => ({ ...latest, [accId]: false }));
          delete hideTimersRef.current[accId];
        }, 10000);
        return { ...prev, [accId]: true };
      }
    });
  };

  // Compute total of active accounts
  const activeAccounts = useMemo(() => accounts.filter((a) => !a.isArchived), [accounts]);
  const allAccountsTotalCentavos = useMemo(() => {
    return activeAccounts.reduce((sum, a) => sum + a.balanceCentavos, 0);
  }, [activeAccounts]);

  // Latest updated date among accounts
  const lastUpdatedDateLabel = useMemo(() => {
    if (activeAccounts.length === 0) return 'Just now';
    const sorted = [...activeAccounts].sort((a, b) =>
      b.lastConfirmedDate.localeCompare(a.lastConfirmedDate)
    );
    return formatPrettyDate(sorted[0].lastConfirmedDate);
  }, [activeAccounts]);

  // Check if any account is stale (> 7 days without confirmation) or if today is Monday
  const today = getToday();
  const isMonday = today.getDay() === 1;
  const staleAccounts = useMemo(() => activeAccounts.filter((a) => a.isStale), [activeAccounts]);
  const showWeeklyPrompt = isMonday || staleAccounts.length > 0;

  // Selected goal to link
  const [selectedGoalToLink, setSelectedGoalToLink] = useState<string>('');
  const [linkError, setLinkError] = useState<{
    goalId: string;
    accountName: string;
    message: string;
  } | null>(null);
  const [isLinkingGoal, setIsLinkingGoal] = useState(false);

  const performLinkGoal = async (goalId: string, accountName: string) => {
    try {
      setIsLinkingGoal(true);
      setLinkError(null);
      await onLinkGoalBackingAccount(goalId, accountName);
      setSelectedGoalToLink('');
    } catch (err) {
      console.error('[Chestlist][WalletView][linkGoal]', err);
      setLinkError({
        goalId,
        accountName,
        message: getUserSafeErrorMessage(err),
      });
    } finally {
      setIsLinkingGoal(false);
    }
  };

  return (
    <div className="space-y-6 pb-20 md:pb-12 animate-in fade-in duration-300">
      {/* 1. Top Header with Back Arrow and Title "Wallet" */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--color-border)]">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              onClick={onBack}
              className="w-10 h-10 rounded-full flex items-center justify-center border border-[var(--color-border)] bg-[var(--c-card-pure)] hover:bg-[var(--color-container)]/40 transition-colors cursor-pointer text-[var(--color-text)]"
              aria-label="Back to previous page"
            >
              <ArrowLeft className="w-5 h-5" strokeWidth={1.75} />
            </button>
          )}
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--color-text)] tracking-tight">
              Wallet
            </h1>
            <p className="text-xs sm:text-sm text-[var(--color-muted)] mt-0.5">
              You add your accounts yourself, and Chestlist adds up your totals. We never ask for your bank login, OTP, or full card number.
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <button
            onClick={() => setIsPasteModalOpen(true)}
            className="chest-button-secondary px-3.5 py-2 text-xs font-semibold flex items-center gap-2 cursor-pointer min-h-[44px]"
          >
            <FileText className="w-4 h-4 text-[var(--color-muted)]" strokeWidth={1.75} />
            <span>Paste a message</span>
          </button>

          <button
            onClick={() => setIsAddModalOpen(true)}
            className="chest-button-primary px-4 py-2 text-xs font-semibold flex items-center gap-2 cursor-pointer min-h-[44px]"
          >
            <Plus className="w-4 h-4" strokeWidth={2} />
            <span>Add account</span>
          </button>
        </div>
      </div>

      {/* Laptop: card stack on the left, totals and the weekly prompt on the right (ADR-053) */}
      <div className="space-y-6 lg:grid lg:grid-cols-[420px_minmax(0,1fr)] lg:items-start lg:gap-x-8 lg:gap-y-5 lg:space-y-0">
        {/* 2. Top Summary Card: "All accounts" total & "Last updated: [date]" */}
        <div className="chest-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 lg:col-start-2 lg:row-start-1">
          <div className="flex items-center gap-4">
            <Icon3D name="credit-card" size={56} />
            <div>
              <span className="text-xs font-bold text-[var(--color-muted)] block">
                All accounts total
              </span>
              <div className="text-3xl sm:text-4xl font-extrabold text-[var(--color-text)] tracking-tight tabular-numbers font-['Plus_Jakarta_Sans'] mt-1">
                {formatPHP(allAccountsTotalCentavos)}
              </div>
              <p className="text-xs text-[var(--color-muted)] mt-1">
                Last updated:{' '}
                <span className="font-semibold text-[var(--color-text)]">
                  {lastUpdatedDateLabel}
                </span>{' '}
                · {activeAccounts.length} active sources
              </p>
            </div>
          </div>

          {activeAccounts.length > 0 && (
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button
                onClick={() => setIsSpreadView(!isSpreadView)}
                className={`px-3 py-1.5 rounded-[12px] text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                  isSpreadView
                    ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]'
                    : 'bg-[var(--c-card-pure)] text-[var(--color-muted)] border-[var(--color-border)] hover:text-[var(--color-text)]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{isSpreadView ? 'Spread view' : 'Stack view'}</span>
              </button>
            </div>
          )}
        </div>

        {/* 3. Weekly Prompt: on Mondays or when any account is stale */}
        {showWeeklyPrompt && (
          <div className="lg:col-start-2 lg:row-start-2 p-4 rounded-[18px] bg-[var(--c-warning-soft)] border border-[var(--c-border-strong)] text-[var(--c-tertiary)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-in fade-up duration-300">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-[var(--c-card-pure)] text-[var(--color-warning)] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" strokeWidth={2} />
              </div>
              <div>
                <p className="text-sm font-bold">New week! Update your balances?</p>
                <p className="text-xs text-[var(--c-muted)] mt-0.5">
                  {staleAccounts.length > 0
                    ? `${staleAccounts.map((a) => a.name).join(', ')} hasn't been confirmed in over 7 days.`
                    : 'A quick 1-minute check-in keeps your Chestlist weekly budget accurate.'}
                </p>
              </div>
            </div>

            <button
              onClick={() => {
                if (staleAccounts[0]) {
                  setBalanceModalAccount(staleAccounts[0]);
                  setExpandedAccountId(staleAccounts[0].id);
                } else if (activeAccounts[0]) {
                  setBalanceModalAccount(activeAccounts[0]);
                }
              }}
              className="px-4 py-2 rounded-[12px] bg-[var(--c-primary-btn)] hover:bg-[var(--c-primary-hover)] text-white text-xs font-semibold transition-colors cursor-pointer self-start sm:self-auto min-h-[40px]"
            >
              Update now
            </button>
          </div>
        )}

        {/* 4. Empty State if no accounts */}
        {activeAccounts.length === 0 ? (
          <div className="chest-card p-12 text-center max-w-md mx-auto space-y-4 my-8 lg:col-span-2 lg:row-start-3">
            <Icon3D name="purse" size={80} className="mx-auto" />
            <div>
              <h3 className="text-lg font-bold text-[var(--color-text)] font-['Plus_Jakarta_Sans']">
                No accounts yet. Add your first one.
              </h3>
              <p className="text-xs text-[var(--color-muted)] mt-1 max-w-xs mx-auto leading-relaxed">
                Track your bank savings, GCash, Maya, and physical cash stash in one calming place.
              </p>
            </div>
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="chest-button-primary px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer min-h-[44px]"
            >
              <Plus className="w-4 h-4" strokeWidth={2} />
              <span>Add an account</span>
            </button>
          </div>
        ) : (
          /* 5. Phone Wallet Card Stack (Centered Column, max 420px) */
          <div className="max-w-[420px] w-full mx-auto py-2 lg:mx-0 lg:col-start-1 lg:row-start-1 lg:row-span-3">
            <div className={isSpreadView ? 'space-y-4' : 'relative pb-10'}>
              {(isSpreadView
                ? activeAccounts
                : // Stack view: the card she taps slides to the front (top) of the stack (ADR-052).
                  [...activeAccounts].sort(
                    (a, b) =>
                      Number(b.id === expandedAccountId) - Number(a.id === expandedAccountId)
                  )
              ).map((acc, index, ordered) => {
                const isExpanded = expandedAccountId === acc.id;
                const isStale = acc.isStale;
                const isRevealed = Boolean(revealedAccountIds[acc.id]);

                // Masked display: •••• 4821 or full account number when revealed
                const maskedNumber = isRevealed
                  ? acc.accountNumber || `•••• ${acc.last4 || '0000'}`
                  : acc.last4
                    ? `•••• ${acc.last4}`
                    : '••••';

                // Text color paired with background for 4.5:1 contrast
                const cardBg = acc.color || 'var(--c-soft)';
                const cardText = acc.textColor || 'var(--c-tertiary)';

                // Find backing savings goals for this account
                const linkedGoals = savingsGoals.filter((g) => g.backingAccount === acc.name);

                // Stack overlap: an open card gets space above it, and the card after an
                // open card starts below it instead of tucking under it.
                const followsExpanded = index > 0 && expandedAccountId === ordered[index - 1].id;
                const stackStyle: React.CSSProperties = isSpreadView
                  ? {}
                  : {
                      marginTop: index === 0 ? 0 : isExpanded || followsExpanded ? 16 : -72,
                      zIndex: isExpanded ? 30 : index + 1,
                    };

                return (
                  <motion.div
                    key={acc.id}
                    layout
                    transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                    className={`rounded-[20px] p-5 border border-[var(--c-border)] shadow-[var(--sk-card-lift)] cursor-pointer relative overflow-hidden ${
                      isExpanded ? '' : 'hover:-translate-y-1 transition-transform'
                    }`}
                    style={{
                      backgroundColor: cardBg,
                      color: cardText,
                      ...stackStyle,
                    }}
                    onClick={() => {
                      if (!isExpanded) {
                        setExpandedAccountId(acc.id);
                      }
                    }}
                    role="region"
                    aria-label={`${acc.name} card`}
                  >
                    {/* Card sheen and gold chip: a real card under one top light */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(115deg, color-mix(in srgb, var(--sk-light) 28%, transparent) 0%, transparent 38%, transparent 70%, color-mix(in srgb, var(--sk-light) 12%, transparent) 100%)',
                      }}
                    />

                    {/* Top Row: Account Name & Nickname + Type Chip */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-base font-extrabold tracking-tight">
                            {acc.name}
                          </span>
                          {acc.nickname && (
                            <span className="text-xs opacity-75 font-medium">· {acc.nickname}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isStale && (
                          <span className="px-2 py-0.5 rounded-full text-[12px] font-bold bg-[var(--c-alert)] text-white flex items-center gap-1 shadow-xs">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Needs update</span>
                          </span>
                        )}

                        <span className="px-2.5 py-1 rounded-full text-[12px] font-bold border border-current/20 opacity-90">
                          {fromDbAccountType(acc.type)}
                        </span>
                      </div>
                    </div>

                    {/* Mid Row: Account Number with Eye Toggle */}
                    <div className="mt-4 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-6 w-8 shrink-0 rounded-[5px] opacity-90"
                          style={{
                            background:
                              'linear-gradient(135deg, var(--coin-gold-hi), var(--coin-gold) 55%, var(--coin-gold-rim))',
                            boxShadow:
                              'inset 0 0 0 1px color-mix(in srgb, var(--coin-gold-rim) 60%, transparent)',
                          }}
                        />
                        <span className="font-mono text-xs tracking-wider opacity-90 font-medium">
                          {maskedNumber}
                        </span>

                        {acc.accountNumber && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleRevealNumber(acc.id);
                            }}
                            className="w-6 h-6 rounded-full flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-black/10 transition-colors cursor-pointer"
                            aria-label={
                              isRevealed
                                ? 'Hide account number'
                                : 'Show account number for 10 seconds'
                            }
                            title={
                              isRevealed ? 'Hide number' : 'Show number (auto-hides after 10s)'
                            }
                          >
                            {isRevealed ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>

                      <span className="text-[12px] opacity-70 tabular-numbers">
                        Updated {formatPrettyDate(acc.lastConfirmedDate)}
                      </span>
                    </div>

                    {/* Balance Display: Large tabular numerals */}
                    <div className="mt-3 flex items-baseline justify-between border-t border-current/10 pt-3">
                      <span className="text-xs font-semibold opacity-75">Balance</span>
                      <span className="text-2xl sm:text-3xl font-extrabold tracking-tight tabular-numbers font-['Plus_Jakarta_Sans']">
                        {formatPHP(acc.balanceCentavos)}
                      </span>
                    </div>

                    {/* EXPANDED SECTION (Revealed on card tap with spring ease) */}
                    {isExpanded && (
                      <div
                        className="mt-5 pt-4 border-t border-current/15 space-y-4 animate-in fade-in duration-200"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {/* Action buttons: Update Balance */}
                        <div className="flex items-center justify-between gap-2">
                          <button
                            onClick={() => setBalanceModalAccount(acc)}
                            className="px-4 py-2 rounded-[12px] bg-black/10 hover:bg-black/15 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer min-h-[40px]"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Update balance</span>
                          </button>

                          <button
                            onClick={() => setExpandedAccountId(null)}
                            className="text-xs opacity-75 hover:opacity-100 underline cursor-pointer px-2 py-1"
                          >
                            Collapse card
                          </button>
                        </div>

                        {/* Recent Transactions List */}
                        <div className="space-y-2 pt-1">
                          <span className="text-[12px] font-bold opacity-80 block">
                            Recent Activity
                          </span>

                          {acc.transactions && acc.transactions.length > 0 ? (
                            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                              {acc.transactions.slice(0, 4).map((tx) => {
                                const isInflow = tx.direction === 'inflow';
                                return (
                                  <div
                                    key={tx.id}
                                    className="p-2.5 rounded-[12px] bg-black/5 flex items-center justify-between text-xs"
                                  >
                                    <div className="flex items-center gap-2">
                                      <div className="w-6 h-6 rounded-full bg-white/60 flex items-center justify-center shrink-0">
                                        {isInflow ? (
                                          <ArrowDownLeft
                                            className="w-3.5 h-3.5 text-[var(--c-secondary-ink)]"
                                            strokeWidth={2.5}
                                          />
                                        ) : (
                                          <ArrowUpRight
                                            className="w-3.5 h-3.5 text-[var(--c-alert)]"
                                            strokeWidth={2.5}
                                          />
                                        )}
                                      </div>
                                      <div>
                                        <p className="font-bold leading-tight truncate max-w-[170px]">
                                          {tx.description}
                                        </p>
                                        <p className="text-[12px] opacity-70">
                                          {tx.date} · {formatTransactionTypeLabel(tx.type)}
                                        </p>
                                      </div>
                                    </div>

                                    <span className="font-bold tabular-numbers text-xs">
                                      {isInflow ? '+' : '-'}
                                      {formatPHP(tx.amountCentavos)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="text-xs opacity-70 italic py-1">
                              No recent transactions recorded for this account.
                            </p>
                          )}
                        </div>

                        {/* Link to a Savings Goal Dropdown */}
                        <div className="pt-2 border-t border-current/10 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[12px] font-bold opacity-80 flex items-center gap-1.5">
                              <PiggyBank className="w-3.5 h-3.5" />
                              <span>Backed Savings Goals ({linkedGoals.length})</span>
                            </span>
                          </div>

                          {linkedGoals.length > 0 ? (
                            <div className="space-y-1">
                              {linkedGoals.map((g) => (
                                <div
                                  key={g.id}
                                  className="px-2.5 py-1.5 rounded-[10px] bg-black/5 text-xs flex items-center justify-between font-medium"
                                >
                                  <span>
                                    {g.emoji} {g.title}
                                  </span>
                                  <span className="tabular-numbers opacity-80 text-[12px]">
                                    {formatPHP(g.savedCentavos)} saved
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs opacity-70 italic">
                              No savings goals are currently earmarked to this account.
                            </p>
                          )}

                          {/* Link another goal */}
                          {savingsGoals.length > 0 && (
                            <div className="pt-1 space-y-2">
                              <div className="flex items-center gap-2">
                                <select
                                  value={selectedGoalToLink}
                                  onChange={(e) => {
                                    setSelectedGoalToLink(e.target.value);
                                    if (linkError) setLinkError(null);
                                  }}
                                  className="chest-input py-1.5 px-2.5 text-xs flex-1"
                                  aria-label="Select savings goal to back"
                                >
                                  <option value="">Link a goal to this account...</option>
                                  {savingsGoals.map((g) => (
                                    <option key={g.id} value={g.id}>
                                      {g.emoji} {g.title} (Currently: {g.backingAccount})
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={!selectedGoalToLink || isLinkingGoal}
                                  onClick={() => {
                                    if (selectedGoalToLink) {
                                      performLinkGoal(selectedGoalToLink, acc.name);
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-[10px] bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)] text-xs font-semibold disabled:opacity-40 cursor-pointer min-h-[36px]"
                                >
                                  {isLinkingGoal ? 'Linking...' : 'Link'}
                                </button>
                              </div>
                              {linkError && (
                                <div
                                  role="alert"
                                  className="p-2.5 rounded-[10px] bg-[var(--c-alert-soft)] text-[var(--c-alert)] text-xs flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span className="font-medium">{linkError.message}</span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      performLinkGoal(linkError.goalId, linkError.accountName)
                                    }
                                    disabled={isLinkingGoal}
                                    className="px-2 py-0.5 rounded-[6px] bg-[var(--c-alert)] text-white font-semibold hover:brightness-95 cursor-pointer shrink-0"
                                  >
                                    Retry
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </motion.div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <AddAccountModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onAddAccount={onAddAccount}
      />

      <UpdateBalanceModal
        account={balanceModalAccount}
        isOpen={Boolean(balanceModalAccount)}
        onClose={() => setBalanceModalAccount(null)}
        onUpdateBalance={onUpdateBalance}
      />

      <PasteImportModal
        isOpen={isPasteModalOpen}
        onClose={() => setIsPasteModalOpen(false)}
        accounts={activeAccounts}
        categories={categories}
        onConfirmImport={onImportMessage}
      />
    </div>
  );
};
