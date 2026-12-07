import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  AccountType,
  AccountWallet,
  CategoryName,
  ExpenseCategory,
  ParsedMessageResult,
  SavingsGoal,
} from '../types';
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
  Landmark,
  PiggyBank,
  Check,
  ChevronDown,
  Layers,
  Sparkles,
  AlertCircle,
} from 'lucide-react';

interface WalletViewProps {
  accounts: AccountWallet[];
  savingsGoals: SavingsGoal[];
  categories?: ExpenseCategory[];
  onBack: () => void;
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
const EmptyChestSvg = () => (
  <svg
    viewBox="0 0 120 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="w-24 h-20 mx-auto opacity-85"
    aria-hidden="true"
  >
    <rect x="20" y="38" width="80" height="48" rx="10" fill="var(--color-border)" stroke="var(--color-primary)" strokeWidth="2" />
    <path
      d="M20 44C20 32.9543 28.9543 24 40 24H80C91.0457 24 100 32.9543 100 44V44H20V44Z"
      fill="var(--color-container)"
      stroke="var(--color-primary)"
      strokeWidth="2"
    />
    <line x1="20" y1="44" x2="100" y2="44" stroke="var(--color-primary)" strokeWidth="2" />
    <rect x="54" y="40" width="12" height="14" rx="3" fill="var(--color-surface)" stroke="var(--color-primary)" strokeWidth="2" />
    <circle cx="60" cy="46" r="1.75" fill="var(--color-primary)" />
    <path d="M12 56H20" stroke="var(--color-primary)" strokeWidth="2" strokeLinecap="round" />
    <path d="M100 56H108" stroke="var(--color-primary)" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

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
  const [linkError, setLinkError] = useState<{ goalId: string; accountName: string; message: string } | null>(null);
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
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center border border-[var(--color-border)] bg-white hover:bg-[var(--color-container)]/40 transition-colors cursor-pointer text-[var(--color-text)]"
            aria-label="Back to previous page"
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--color-text)] tracking-tight font-['Plus_Jakarta_Sans']">
              Wallet
            </h1>
            <p className="text-xs sm:text-sm text-[var(--color-muted)] mt-0.5">
              Manual balance ledger for your bank accounts, e-wallets, and cash
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setIsPasteModalOpen(true)}
            className="chest-button-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer min-h-[42px]"
          >
            <FileText className="w-4 h-4 text-[var(--color-primary)]" strokeWidth={1.75} aria-hidden="true" />
            <span>Paste a message</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="chest-button-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer min-h-[42px]"
          >
            <Plus className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            <span>Add account</span>
          </button>
        </div>
      </div>

      {/* 2. Top Summary Card: "All accounts" total & "Last updated: [date]" */}
      <section
        aria-label="Wallet total summary"
        className="chest-card p-5 sm:p-6 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div>
          <span className="text-xs font-semibold text-[var(--color-muted)] block">
            All accounts total
          </span>
          <div className="text-3xl sm:text-4xl font-extrabold text-[var(--color-text)] tracking-tight tabular-numbers font-['Plus_Jakarta_Sans'] mt-1">
            {formatPHP(allAccountsTotalCentavos)}
          </div>
          <p className="text-xs text-[var(--color-muted)] mt-1">
            Last confirmed:{' '}
            <span className="font-semibold text-[var(--color-text)]">{lastUpdatedDateLabel}</span>
            {' · '}
            {activeAccounts.length} active {activeAccounts.length === 1 ? 'account' : 'accounts'}
          </p>
        </div>

        {activeAccounts.length > 0 && (
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              aria-pressed={isSpreadView}
              onClick={() => setIsSpreadView(!isSpreadView)}
              className={`px-3.5 py-2 min-h-[38px] rounded-[12px] text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                isSpreadView
                  ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]'
                  : 'bg-white text-[var(--color-text)] border-[var(--color-border)] hover:border-[var(--color-primary)]/40'
              }`}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isSpreadView ? 'Spread view' : 'Stack view'}</span>
            </button>
          </div>
        )}
      </section>

      {/* 3. Weekly Prompt: on Mondays or when any account is stale */}
      {showWeeklyPrompt && (
        <div
          role="region"
          aria-label="Balance check-in reminder"
          className="p-4 rounded-[18px] bg-amber-50/90 border border-amber-200/90 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-in fade-up duration-300"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-full bg-amber-100 text-[var(--color-warning)] flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <Sparkles className="w-4 h-4" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold">New week — update your balances?</p>
              <p className="text-xs text-amber-900/85 mt-0.5">
                {staleAccounts.length > 0
                  ? `${staleAccounts.map((a) => a.name).join(', ')} hasn't been confirmed in over 7 days.`
                  : 'A quick 1-minute check-in keeps your weekly budget accurate.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (staleAccounts[0]) {
                setBalanceModalAccount(staleAccounts[0]);
                setExpandedAccountId(staleAccounts[0].id);
              } else if (activeAccounts[0]) {
                setBalanceModalAccount(activeAccounts[0]);
              }
            }}
            className="px-4 py-2 rounded-[12px] bg-[var(--color-warning)] hover:opacity-90 text-white text-xs font-semibold transition-opacity cursor-pointer self-start sm:self-auto min-h-[40px] shrink-0"
          >
            Update now
          </button>
        </div>
      )}

      {/* 4. Empty State if no accounts */}
      {activeAccounts.length === 0 ? (
        <div className="chest-card p-10 sm:p-12 text-center max-w-md mx-auto space-y-4 my-8">
          <EmptyChestSvg />
          <div>
            <h2 className="text-lg font-bold text-[var(--color-text)] font-['Plus_Jakarta_Sans']">
              No accounts yet
            </h2>
            <p className="text-xs text-[var(--color-muted)] mt-1 max-w-xs mx-auto leading-relaxed">
              Track your bank savings, GCash, Maya, and physical cash stash in one place.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="chest-button-primary px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer min-h-[44px]"
          >
            <Plus className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            <span>Add your first account</span>
          </button>
        </div>
      ) : (
        /* 5. Phone Wallet Card Stack (Centered Column, max 420px) */
        <div className="max-w-[440px] mx-auto py-2">
          <div className={isSpreadView ? 'space-y-4' : 'relative pb-10'}>
            {activeAccounts.map((acc, index) => {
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
              const cardBg = acc.color || '#EFECE6';
              const cardText = acc.textColor || '#2B1C20';

              // Find backing savings goals for this account
              const linkedGoals = savingsGoals.filter(
                (g) => g.backingAccount === acc.name
              );

              // Stack overlap calculation
              const stackStyle: React.CSSProperties = isSpreadView
                ? {}
                : {
                    marginTop: index === 0 ? 0 : isExpanded ? 16 : -72,
                    zIndex: isExpanded ? 30 : index + 1,
                  };

              return (
                <section
                  key={acc.id}
                  className={`rounded-[20px] p-5 border border-black/10 shadow-[0_8px_24px_rgba(43,28,32,0.08)] transition-[transform,box-shadow,margin] duration-300 ease-out relative ${
                    isExpanded ? 'ring-2 ring-slate-900/20' : 'hover:-translate-y-1'
                  }`}
                  style={{
                    backgroundColor: cardBg,
                    color: cardText,
                    ...stackStyle,
                  }}
                  aria-label={`${acc.name} account card`}
                >
                  {/* Accessible Top Trigger Row: Name & Nickname + Type Chip */}
                  <div className="flex items-start justify-between gap-2.5">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedAccountId(isExpanded ? null : acc.id)}
                      className="text-left min-w-0 flex-1 cursor-pointer rounded-[10px] -m-1 p-1"
                    >
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-base font-extrabold tracking-tight font-['Plus_Jakarta_Sans']">
                          {acc.name}
                        </span>
                        {acc.nickname && (
                          <span className="text-xs opacity-75 font-medium">
                            {acc.nickname}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] opacity-75 inline-flex items-center gap-1 mt-0.5">
                        <span>{isExpanded ? 'Hide details' : 'Tap to view activity & goals'}</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </span>
                    </button>

                    <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                      {isStale && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--color-danger)] text-white inline-flex items-center gap-1 shadow-xs">
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          <span>Needs update</span>
                        </span>
                      )}

                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold border border-current/25 opacity-90">
                        {fromDbAccountType(acc.type)}
                      </span>
                    </div>
                  </div>

                  {/* Mid Row: Account Number with Eye Toggle */}
                  <div className="mt-4 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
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
                          className="w-8 h-8 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-black/10 transition-colors cursor-pointer"
                          aria-label={isRevealed ? `Hide ${acc.name} account number` : `Show ${acc.name} account number for 10 seconds`}
                          title={isRevealed ? 'Hide number' : 'Show number (auto-hides after 10s)'}
                        >
                          {isRevealed ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>

                    <span className="text-[11px] opacity-75 tabular-numbers">
                      Updated {formatPrettyDate(acc.lastConfirmedDate)}
                    </span>
                  </div>

                  {/* Balance Display: Large tabular numerals */}
                  <div className="mt-3 flex items-baseline justify-between border-t border-current/15 pt-3">
                    <span className="text-xs font-semibold opacity-80">
                      Balance
                    </span>
                    <span className="text-2xl sm:text-3xl font-extrabold tracking-tight tabular-numbers font-['Plus_Jakarta_Sans']">
                      {formatPHP(acc.balanceCentavos)}
                    </span>
                  </div>

                  {/* EXPANDED SECTION */}
                  {isExpanded && (
                    <div className="mt-5 pt-4 border-t border-current/15 space-y-4 animate-in fade-in duration-200">
                      {/* Action buttons: Update Balance */}
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setBalanceModalAccount(acc)}
                          className="px-4 py-2 rounded-[12px] bg-black/10 hover:bg-black/15 text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer min-h-[40px]"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Update balance</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedAccountId(null)}
                          className="text-xs opacity-80 hover:opacity-100 underline cursor-pointer px-2 py-1.5 min-h-[36px]"
                        >
                          Collapse card
                        </button>
                      </div>

                      {/* Recent Transactions List */}
                      <div className="space-y-2 pt-1">
                        <span className="text-xs font-bold opacity-85 block">
                          Recent activity
                        </span>

                        {acc.transactions && acc.transactions.length > 0 ? (
                          <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                            {acc.transactions.slice(0, 4).map((tx) => {
                              const isInflow = tx.direction === 'inflow';
                              return (
                                <li
                                  key={tx.id}
                                  className="p-2.5 rounded-[12px] bg-black/5 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <div
                                      className="w-6 h-6 rounded-full bg-white/75 flex items-center justify-center shrink-0"
                                      aria-hidden="true"
                                    >
                                      {isInflow ? (
                                        <ArrowDownLeft className="w-3.5 h-3.5 text-[var(--color-success)]" strokeWidth={2.5} />
                                      ) : (
                                        <ArrowUpRight className="w-3.5 h-3.5 text-[var(--color-danger)]" strokeWidth={2.5} />
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="font-bold leading-tight truncate">
                                        {tx.description}
                                      </p>
                                      <p className="text-[11px] opacity-75">
                                        {tx.date} · {formatTransactionTypeLabel(tx.type)}
                                      </p>
                                    </div>
                                  </div>

                                  <span className="font-bold tabular-numbers text-xs shrink-0">
                                    {isInflow ? '+' : '-'}{formatPHP(tx.amountCentavos)}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <p className="text-xs opacity-75 italic py-1">
                            No recent transactions recorded for this account.
                          </p>
                        )}
                      </div>

                      {/* Link to a Savings Goal Dropdown */}
                      <div className="pt-2 border-t border-current/10 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold opacity-85 flex items-center gap-1.5">
                            <PiggyBank className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Backed savings goals ({linkedGoals.length})</span>
                          </span>
                        </div>

                        {linkedGoals.length > 0 ? (
                          <ul className="space-y-1">
                            {linkedGoals.map((g) => (
                              <li
                                key={g.id}
                                className="px-2.5 py-1.5 rounded-[10px] bg-black/5 text-xs flex items-center justify-between gap-2 font-medium"
                              >
                                <span className="truncate">
                                  {g.emoji} {g.title}
                                </span>
                                <span className="tabular-numbers opacity-85 text-[11px] shrink-0">
                                  {formatPHP(g.savedCentavos)} saved
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs opacity-75 italic">
                            No savings goals are earmarked to this account yet.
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
                                className="chest-input py-1.5 px-2.5 min-h-[38px] text-xs flex-1 min-w-0 bg-white text-slate-800"
                                aria-label={`Select savings goal to link to ${acc.name}`}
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
                                className="px-3.5 py-1.5 rounded-[10px] bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer min-h-[38px] shrink-0"
                              >
                                {isLinkingGoal ? 'Linking...' : 'Link'}
                              </button>
                            </div>
                            {linkError && (
                              <div
                                role="alert"
                                className="p-2.5 rounded-[10px] bg-rose-50 border border-rose-200 text-[var(--color-danger)] text-xs flex items-center justify-between gap-2"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span className="font-medium">{linkError.message}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => performLinkGoal(linkError.goalId, linkError.accountName)}
                                  disabled={isLinkingGoal}
                                  className="px-2.5 py-1 rounded-[6px] bg-[var(--color-danger)] text-white font-semibold hover:bg-[var(--color-danger-hover)] cursor-pointer shrink-0"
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
                </section>
              );
            })}
          </div>
        </div>
      )}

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
