import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  fromDbTransactionDirection,
  toDbTransactionDirection,
} from '@chestlist/domain/financeMappers';
import type {
  AdjustAccountBalanceInput,
  CreateAccountInput,
  CreateDebtInput,
  CreateSavingsGoalInput,
  CreateTransactionInput,
  RecordDebtPaymentInput,
  RecordGoalDepositInput,
  RecordGoalWithdrawalInput,
} from '@chestlist/domain/financeContracts';
import { signedGoalMovementCentavos, validateGoalWithdrawal } from '@chestlist/domain/savings';
import type { ServerConfig } from '../config.ts';

export class FinanceDomainError extends Error {
  readonly code:
    | 'ACCOUNT_NOT_FOUND'
    | 'GOAL_NOT_FOUND'
    | 'DEBT_NOT_FOUND'
    | 'TRANSACTION_NOT_FOUND'
    | 'OVERPAYMENT_NOT_ALLOWED'
    | 'INSUFFICIENT_SAVINGS'
    | 'INVALID_AMOUNT'
    | 'CONFLICT'
    | 'RPC_NOT_DEPLOYED'
    | 'DATABASE_ERROR';
  readonly status: 400 | 404 | 409 | 422 | 500 | 501;

  constructor(
    code: FinanceDomainError['code'],
    message: string,
    status: FinanceDomainError['status']
  ) {
    super(message);
    this.name = 'FinanceDomainError';
    this.code = code;
    this.status = status;
  }
}

export interface FinanceAccountDto {
  id: string;
  name: string;
  nickname: string | null;
  type: 'bank' | 'ewallet' | 'digital_bank' | 'cash_stash';
  openingBalanceCentavos: number;
  balanceCentavos: number;
  last4: string | null;
  cardColor: string | null;
  textColor: string | null;
  icon: string | null;
  lastConfirmedDate: string | null;
  isArchived: boolean;
  sortOrder: number;
}

export interface FinanceTransactionDto {
  id: string;
  accountId: string | null;
  toAccountId: string | null;
  type: string;
  direction: 'inflow' | 'outflow';
  amountCentavos: number;
  description: string;
  merchant: string | null;
  category: string;
  source: string;
  externalRef: string | null;
  note: string | null;
  occurredAt: string;
}

export interface FinanceGoalDepositDto {
  id: string;
  goalId: string;
  /** Signed: withdrawals are negative, so a sum is what is saved now. */
  amountCentavos: number;
  kind: 'deposit' | 'withdrawal';
  date: string;
  fromAccount: string | null;
  transactionId: string | null;
  externalRef: string | null;
  createdAt: number;
}

export interface FinanceGoalDto {
  id: string;
  title: string;
  targetCentavos: number;
  savedCentavos: number;
  startDate: string;
  deadline: string;
  backingAccount: string;
  containerSkin: string;
  isCompleted: boolean;
  note: string | null;
  emoji: string | null;
  deposits: FinanceGoalDepositDto[];
}

export interface FinanceDebtPaymentDto {
  id: string;
  debtId: string;
  amountCentavos: number;
  date: string;
  time: string | null;
  channel: string;
  paidFromAccount: string | null;
  transactionId: string | null;
  externalRef: string | null;
  createdAt: number;
}

export interface FinanceDebtDto {
  id: string;
  title: string;
  creditor: string | null;
  type: string;
  totalCentavos: number;
  paidCentavos: number;
  remainingCentavos: number;
  dueDate: string;
  dueTime: string | null;
  remindersEnabled: boolean;
  notes: string | null;
  isArchived: boolean;
  wasCompleted: boolean;
  installmentCount: number | null;
  payments: FinanceDebtPaymentDto[];
}

export interface FinanceSnapshotDto {
  weeklyBudgetCentavos: number;
  totalBalanceCentavos: number;
  totalDebtRemainingCentavos: number;
  totalSavingsCentavos: number;
  accounts: FinanceAccountDto[];
  transactions: FinanceTransactionDto[];
  goals: FinanceGoalDto[];
  debts: FinanceDebtDto[];
}

export interface AdjustBalanceResultDto {
  adjustmentTransactionId: string | null;
  previousBalanceCentavos: number;
  newBalanceCentavos: number;
  deltaCentavos: number;
}

export interface GoalDepositResultDto {
  depositId: string;
  transactionId: string | null;
  totalSavedCentavos: number;
  goalCompleted: boolean;
}

export interface GoalWithdrawalResultDto {
  withdrawalId: string;
  transactionId: string | null;
  totalSavedCentavos: number;
  goalCompleted: boolean;
}

export interface DebtPaymentResultDto {
  paymentId: string;
  transactionId: string | null;
  remainingCentavos: number;
  debtSettled: boolean;
}

export interface FinanceAuthContext {
  userId: string;
  accessToken: string;
}

export interface FinanceStore {
  getSnapshot(ctx: FinanceAuthContext): Promise<FinanceSnapshotDto>;
  createAccount(ctx: FinanceAuthContext, input: CreateAccountInput): Promise<FinanceAccountDto>;
  adjustAccountBalance(
    ctx: FinanceAuthContext,
    accountId: string,
    input: AdjustAccountBalanceInput
  ): Promise<AdjustBalanceResultDto>;
  createTransaction(
    ctx: FinanceAuthContext,
    input: CreateTransactionInput
  ): Promise<FinanceTransactionDto>;
  deleteTransaction(ctx: FinanceAuthContext, transactionId: string): Promise<boolean>;
  updateWeeklyBudget(ctx: FinanceAuthContext, weeklyBudgetCentavos: number): Promise<number>;
  createGoal(ctx: FinanceAuthContext, input: CreateSavingsGoalInput): Promise<FinanceGoalDto>;
  recordGoalDeposit(
    ctx: FinanceAuthContext,
    goalId: string,
    input: RecordGoalDepositInput
  ): Promise<GoalDepositResultDto>;
  recordGoalWithdrawal(
    ctx: FinanceAuthContext,
    goalId: string,
    input: RecordGoalWithdrawalInput
  ): Promise<GoalWithdrawalResultDto>;
  createDebt(ctx: FinanceAuthContext, input: CreateDebtInput): Promise<FinanceDebtDto>;
  recordDebtPayment(
    ctx: FinanceAuthContext,
    debtId: string,
    input: RecordDebtPaymentInput
  ): Promise<DebtPaymentResultDto>;
}

const DEFAULT_WEEKLY_BUDGET_CENTAVOS = 500_000;

interface UserFinanceBucket {
  weeklyBudgetCentavos: number;
  accounts: Array<Omit<FinanceAccountDto, 'balanceCentavos'>>;
  transactions: Array<FinanceTransactionDto & { deletedAt: string | null }>;
  goals: Array<Omit<FinanceGoalDto, 'savedCentavos' | 'deposits'>>;
  goalDeposits: FinanceGoalDepositDto[];
  debts: Array<Omit<FinanceDebtDto, 'paidCentavos' | 'remainingCentavos' | 'payments'>>;
  debtPayments: FinanceDebtPaymentDto[];
}

function toManilaIso(dateStr: string, timeStr?: string | null): string {
  const safeTime = timeStr && /^\d{2}:\d{2}(:\d{2})?$/.test(timeStr) ? timeStr : '12:00:00';
  const normalizedTime = safeTime.length === 5 ? `${safeTime}:00` : safeTime;
  return new Date(`${dateStr}T${normalizedTime}+08:00`).toISOString();
}

function computeBalanceFromLedger(
  accountId: string,
  openingBalanceCentavos: number,
  transactions: Array<FinanceTransactionDto & { deletedAt?: string | null }>
): number {
  let net = 0;
  for (const tx of transactions) {
    if (tx.deletedAt) continue;
    if (tx.accountId === accountId) {
      net += tx.direction === 'inflow' ? tx.amountCentavos : -tx.amountCentavos;
    } else if (tx.toAccountId === accountId) {
      net += tx.amountCentavos;
    }
  }
  return openingBalanceCentavos + net;
}

export class InMemoryFinanceStore implements FinanceStore {
  private readonly buckets = new Map<string, UserFinanceBucket>();

  private getBucket(userId: string): UserFinanceBucket {
    let bucket = this.buckets.get(userId);
    if (!bucket) {
      bucket = {
        weeklyBudgetCentavos: DEFAULT_WEEKLY_BUDGET_CENTAVOS,
        accounts: [],
        transactions: [],
        goals: [],
        goalDeposits: [],
        debts: [],
        debtPayments: [],
      };
      this.buckets.set(userId, bucket);
    }
    return bucket;
  }

  async getSnapshot(ctx: FinanceAuthContext): Promise<FinanceSnapshotDto> {
    const bucket = this.getBucket(ctx.userId);
    const activeTransactions: FinanceTransactionDto[] = bucket.transactions
      .filter((t) => !t.deletedAt)
      .map(({ deletedAt: _deletedAt, ...tx }) => tx);

    const accounts: FinanceAccountDto[] = bucket.accounts.map((acc) => ({
      ...acc,
      balanceCentavos: computeBalanceFromLedger(
        acc.id,
        acc.openingBalanceCentavos,
        bucket.transactions
      ),
    }));

    const goals: FinanceGoalDto[] = bucket.goals.map((g) => {
      const deposits = bucket.goalDeposits.filter((d) => d.goalId === g.id);
      const savedCentavos = deposits.reduce((sum, d) => sum + d.amountCentavos, 0);
      return {
        ...g,
        savedCentavos,
        isCompleted: g.isCompleted || savedCentavos >= g.targetCentavos,
        deposits,
      };
    });

    const debts: FinanceDebtDto[] = bucket.debts.map((d) => {
      const payments = bucket.debtPayments.filter((p) => p.debtId === d.id);
      const paidCentavos = payments.reduce((sum, p) => sum + p.amountCentavos, 0);
      const remainingCentavos = Math.max(d.totalCentavos - paidCentavos, 0);
      return {
        ...d,
        paidCentavos,
        remainingCentavos,
        wasCompleted: d.wasCompleted || remainingCentavos === 0,
        payments,
      };
    });

    const totalBalanceCentavos = accounts
      .filter((a) => !a.isArchived)
      .reduce((sum, a) => sum + a.balanceCentavos, 0);
    const totalDebtRemainingCentavos = debts
      .filter((d) => !d.isArchived)
      .reduce((sum, d) => sum + d.remainingCentavos, 0);
    const totalSavingsCentavos = goals.reduce((sum, g) => sum + g.savedCentavos, 0);

    return {
      weeklyBudgetCentavos: bucket.weeklyBudgetCentavos,
      totalBalanceCentavos,
      totalDebtRemainingCentavos,
      totalSavingsCentavos,
      accounts,
      transactions: activeTransactions,
      goals,
      debts,
    };
  }

  async createAccount(
    ctx: FinanceAuthContext,
    input: CreateAccountInput
  ): Promise<FinanceAccountDto> {
    const bucket = this.getBucket(ctx.userId);
    const record: Omit<FinanceAccountDto, 'balanceCentavos'> = {
      id: crypto.randomUUID(),
      name: input.name,
      nickname: input.nickname ?? null,
      type: input.type,
      openingBalanceCentavos: input.openingBalanceCentavos,
      last4: input.last4 ?? null,
      cardColor: input.cardColor ?? '#F3DFD8',
      textColor: input.textColor ?? '#2B211E',
      icon: input.icon ?? null,
      lastConfirmedDate: getManilaDateString(),
      isArchived: false,
      sortOrder: bucket.accounts.length,
    };
    bucket.accounts.push(record);
    return { ...record, balanceCentavos: record.openingBalanceCentavos };
  }

  async adjustAccountBalance(
    ctx: FinanceAuthContext,
    accountId: string,
    input: AdjustAccountBalanceInput
  ): Promise<AdjustBalanceResultDto> {
    const bucket = this.getBucket(ctx.userId);
    const acc = bucket.accounts.find((a) => a.id === accountId);
    if (!acc) {
      throw new FinanceDomainError('ACCOUNT_NOT_FOUND', 'Account does not exist.', 404);
    }

    const confirmedDate = input.confirmedDate ?? getManilaDateString();
    const prevBalance = computeBalanceFromLedger(
      acc.id,
      acc.openingBalanceCentavos,
      bucket.transactions
    );
    const delta = input.targetBalanceCentavos - prevBalance;
    let txId: string | null = null;

    if (delta !== 0) {
      txId = crypto.randomUUID();
      bucket.transactions.unshift({
        id: txId,
        accountId: acc.id,
        toAccountId: null,
        type: 'adjustment',
        direction: delta > 0 ? 'inflow' : 'outflow',
        amountCentavos: Math.abs(delta),
        description: 'Balance adjustment',
        merchant: null,
        category: 'others',
        source: 'manual',
        externalRef: null,
        note: input.note ?? 'Manual balance confirmation',
        occurredAt: toManilaIso(confirmedDate),
        deletedAt: null,
      });
    }

    acc.lastConfirmedDate = confirmedDate;

    return {
      adjustmentTransactionId: txId,
      previousBalanceCentavos: prevBalance,
      newBalanceCentavos: input.targetBalanceCentavos,
      deltaCentavos: delta,
    };
  }

  async createTransaction(
    ctx: FinanceAuthContext,
    input: CreateTransactionInput
  ): Promise<FinanceTransactionDto> {
    const bucket = this.getBucket(ctx.userId);

    if (input.externalRef) {
      const existing = bucket.transactions.find(
        (t) => !t.deletedAt && t.externalRef === input.externalRef
      );
      if (existing) {
        const { deletedAt: _deletedAt, ...dto } = existing;
        return dto;
      }
    }

    if (input.accountId && !bucket.accounts.some((a) => a.id === input.accountId)) {
      throw new FinanceDomainError('ACCOUNT_NOT_FOUND', 'Source account does not exist.', 404);
    }
    if (input.toAccountId && !bucket.accounts.some((a) => a.id === input.toAccountId)) {
      throw new FinanceDomainError('ACCOUNT_NOT_FOUND', 'Destination account does not exist.', 404);
    }

    const txDate = input.date ?? getManilaDateString();
    const tx: FinanceTransactionDto & { deletedAt: string | null } = {
      id: crypto.randomUUID(),
      accountId: input.accountId ?? null,
      toAccountId: input.toAccountId ?? null,
      type: input.type,
      direction: input.direction,
      amountCentavos: input.amountCentavos,
      description: input.description,
      merchant: input.merchant ?? null,
      category: input.category,
      source: input.source,
      externalRef: input.externalRef ?? null,
      note: input.note ?? null,
      occurredAt: toManilaIso(txDate, input.time),
      deletedAt: null,
    };

    bucket.transactions.unshift(tx);
    const { deletedAt: _deletedAt, ...dto } = tx;
    return dto;
  }

  async deleteTransaction(ctx: FinanceAuthContext, transactionId: string): Promise<boolean> {
    const bucket = this.getBucket(ctx.userId);
    const tx = bucket.transactions.find((t) => t.id === transactionId && !t.deletedAt);
    if (!tx) return false;
    tx.deletedAt = new Date().toISOString();
    return true;
  }

  async updateWeeklyBudget(ctx: FinanceAuthContext, weeklyBudgetCentavos: number): Promise<number> {
    const bucket = this.getBucket(ctx.userId);
    bucket.weeklyBudgetCentavos = weeklyBudgetCentavos;
    return bucket.weeklyBudgetCentavos;
  }

  async createGoal(
    ctx: FinanceAuthContext,
    input: CreateSavingsGoalInput
  ): Promise<FinanceGoalDto> {
    const bucket = this.getBucket(ctx.userId);
    const goal: Omit<FinanceGoalDto, 'savedCentavos' | 'deposits'> = {
      id: crypto.randomUUID(),
      title: input.title,
      targetCentavos: input.targetCentavos,
      startDate: input.startDate ?? getManilaDateString(),
      deadline: input.deadline,
      backingAccount: input.backingAccount,
      containerSkin: input.containerSkin,
      isCompleted: false,
      note: input.note ?? null,
      emoji: input.emoji ?? null,
    };
    bucket.goals.push(goal);
    return { ...goal, savedCentavos: 0, deposits: [] };
  }

  async recordGoalDeposit(
    ctx: FinanceAuthContext,
    goalId: string,
    input: RecordGoalDepositInput
  ): Promise<GoalDepositResultDto> {
    const bucket = this.getBucket(ctx.userId);
    const goal = bucket.goals.find((g) => g.id === goalId);
    if (!goal) {
      throw new FinanceDomainError('GOAL_NOT_FOUND', 'Savings goal does not exist.', 404);
    }

    if (input.externalRef) {
      const existing = bucket.goalDeposits.find((d) => d.externalRef === input.externalRef);
      if (existing) {
        const totalSaved = bucket.goalDeposits
          .filter((d) => d.goalId === existing.goalId)
          .reduce((sum, d) => sum + d.amountCentavos, 0);
        return {
          depositId: existing.id,
          transactionId: existing.transactionId,
          totalSavedCentavos: totalSaved,
          goalCompleted: totalSaved >= goal.targetCentavos,
        };
      }
    }

    const depositDate = input.date ?? getManilaDateString();
    let txId: string | null = null;

    if (
      input.fromAccountId &&
      input.backingAccountId &&
      input.fromAccountId !== input.backingAccountId
    ) {
      if (
        !bucket.accounts.some((a) => a.id === input.fromAccountId) ||
        !bucket.accounts.some((a) => a.id === input.backingAccountId)
      ) {
        throw new FinanceDomainError('ACCOUNT_NOT_FOUND', 'Account does not exist.', 404);
      }

      txId = crypto.randomUUID();
      bucket.transactions.unshift({
        id: txId,
        accountId: input.fromAccountId,
        toAccountId: input.backingAccountId,
        type: 'transfer',
        direction: 'outflow',
        amountCentavos: input.amountCentavos,
        description: `Savings transfer: ${goal.title}`,
        merchant: null,
        category: 'others',
        source: 'system',
        externalRef: input.externalRef ?? null,
        note: null,
        occurredAt: toManilaIso(depositDate),
        deletedAt: null,
      });
    }

    const deposit: FinanceGoalDepositDto = {
      id: crypto.randomUUID(),
      goalId,
      amountCentavos: input.amountCentavos,
      date: depositDate,
      kind: 'deposit',
      fromAccount: input.fromAccountName ?? goal.backingAccount,
      transactionId: txId,
      externalRef: input.externalRef ?? null,
      createdAt: Date.now(),
    };
    bucket.goalDeposits.unshift(deposit);

    const totalSaved = bucket.goalDeposits
      .filter((d) => d.goalId === goalId)
      .reduce((sum, d) => sum + d.amountCentavos, 0);
    const goalCompleted = totalSaved >= goal.targetCentavos;
    if (goalCompleted) {
      goal.isCompleted = true;
    }

    return {
      depositId: deposit.id,
      transactionId: txId,
      totalSavedCentavos: totalSaved,
      goalCompleted,
    };
  }

  async recordGoalWithdrawal(
    ctx: FinanceAuthContext,
    goalId: string,
    input: RecordGoalWithdrawalInput
  ): Promise<GoalWithdrawalResultDto> {
    const bucket = this.getBucket(ctx.userId);
    const goal = bucket.goals.find((g) => g.id === goalId);
    if (!goal) {
      throw new FinanceDomainError('GOAL_NOT_FOUND', 'Savings goal does not exist.', 404);
    }
    const savedFor = (id: string) =>
      bucket.goalDeposits
        .filter((d) => d.goalId === id)
        .reduce((sum, d) => sum + d.amountCentavos, 0);

    if (input.externalRef) {
      const existing = bucket.goalDeposits.find(
        (d) => d.externalRef === input.externalRef && d.kind === 'withdrawal'
      );
      if (existing) {
        const totalSaved = savedFor(existing.goalId);
        return {
          withdrawalId: existing.id,
          transactionId: existing.transactionId,
          totalSavedCentavos: totalSaved,
          goalCompleted: totalSaved >= goal.targetCentavos,
        };
      }
    }

    const problem = validateGoalWithdrawal({
      savedCentavos: savedFor(goalId),
      amountCentavos: input.amountCentavos,
    });
    if (problem === 'INSUFFICIENT_SAVINGS') {
      throw new FinanceDomainError(
        'INSUFFICIENT_SAVINGS',
        "That's more than this goal has saved.",
        422
      );
    }
    if (problem) {
      throw new FinanceDomainError(
        'INVALID_AMOUNT',
        'Amount must be greater than zero centavos.',
        422
      );
    }

    const date = input.date ?? getManilaDateString();
    let txId: string | null = null;
    if (
      input.toAccountId &&
      input.backingAccountId &&
      input.toAccountId !== input.backingAccountId
    ) {
      if (
        !bucket.accounts.some((a) => a.id === input.toAccountId) ||
        !bucket.accounts.some((a) => a.id === input.backingAccountId)
      ) {
        throw new FinanceDomainError('ACCOUNT_NOT_FOUND', 'Account does not exist.', 404);
      }
      txId = crypto.randomUUID();
      bucket.transactions.unshift({
        id: txId,
        accountId: input.backingAccountId,
        toAccountId: input.toAccountId,
        type: 'transfer',
        direction: 'outflow',
        amountCentavos: input.amountCentavos,
        description: `Savings withdrawal: ${goal.title}`,
        merchant: null,
        category: 'others',
        source: 'system',
        externalRef: input.externalRef ?? null,
        note: null,
        occurredAt: toManilaIso(date),
        deletedAt: null,
      });
    }

    const row: FinanceGoalDepositDto = {
      id: crypto.randomUUID(),
      goalId,
      amountCentavos: signedGoalMovementCentavos(input.amountCentavos, 'withdrawal'),
      kind: 'withdrawal',
      date,
      fromAccount: input.toAccountName ?? goal.backingAccount,
      transactionId: txId,
      externalRef: input.externalRef ?? null,
      createdAt: Date.now(),
    };
    bucket.goalDeposits.unshift(row);

    const totalSaved = savedFor(goalId);
    const goalCompleted = totalSaved >= goal.targetCentavos;
    goal.isCompleted = goalCompleted;
    return {
      withdrawalId: row.id,
      transactionId: txId,
      totalSavedCentavos: totalSaved,
      goalCompleted,
    };
  }

  async createDebt(ctx: FinanceAuthContext, input: CreateDebtInput): Promise<FinanceDebtDto> {
    const bucket = this.getBucket(ctx.userId);
    const debt: Omit<FinanceDebtDto, 'paidCentavos' | 'remainingCentavos' | 'payments'> = {
      id: crypto.randomUUID(),
      title: input.title,
      creditor: input.creditor ?? null,
      type: input.type,
      totalCentavos: input.totalCentavos,
      dueDate: input.dueDate,
      dueTime: input.dueTime ?? null,
      remindersEnabled: input.remindersEnabled,
      notes: input.notes ?? null,
      isArchived: false,
      wasCompleted: false,
      installmentCount: input.installmentCount ?? null,
    };
    bucket.debts.push(debt);
    return {
      ...debt,
      paidCentavos: 0,
      remainingCentavos: debt.totalCentavos,
      payments: [],
    };
  }

  async recordDebtPayment(
    ctx: FinanceAuthContext,
    debtId: string,
    input: RecordDebtPaymentInput
  ): Promise<DebtPaymentResultDto> {
    const bucket = this.getBucket(ctx.userId);
    const debt = bucket.debts.find((d) => d.id === debtId);
    if (!debt) {
      throw new FinanceDomainError('DEBT_NOT_FOUND', 'Obligation does not exist.', 404);
    }

    if (input.externalRef) {
      const existing = bucket.debtPayments.find((p) => p.externalRef === input.externalRef);
      if (existing) {
        const paidTotal = bucket.debtPayments
          .filter((p) => p.debtId === existing.debtId)
          .reduce((sum, p) => sum + p.amountCentavos, 0);
        const remaining = Math.max(debt.totalCentavos - paidTotal, 0);
        return {
          paymentId: existing.id,
          transactionId: existing.transactionId,
          remainingCentavos: remaining,
          debtSettled: remaining === 0,
        };
      }
    }

    const paidBefore = bucket.debtPayments
      .filter((p) => p.debtId === debtId)
      .reduce((sum, p) => sum + p.amountCentavos, 0);
    const remainingBefore = Math.max(debt.totalCentavos - paidBefore, 0);

    if (input.amountCentavos > remainingBefore) {
      throw new FinanceDomainError(
        'OVERPAYMENT_NOT_ALLOWED',
        "That's more than what's left on this debt.",
        422
      );
    }

    const paymentDate = input.date ?? getManilaDateString();
    let txId: string | null = null;

    if (input.accountId) {
      if (!bucket.accounts.some((a) => a.id === input.accountId)) {
        throw new FinanceDomainError(
          'ACCOUNT_NOT_FOUND',
          'Payment source account does not exist.',
          404
        );
      }

      txId = crypto.randomUUID();
      bucket.transactions.unshift({
        id: txId,
        accountId: input.accountId,
        toAccountId: null,
        type: 'debt_payment',
        direction: 'outflow',
        amountCentavos: input.amountCentavos,
        description: `Debt payment: ${debt.title}`,
        merchant: debt.creditor ?? null,
        category: 'bills',
        source: 'system',
        externalRef: input.externalRef ?? null,
        note: null,
        occurredAt: toManilaIso(paymentDate, input.time),
        deletedAt: null,
      });
    }

    const payment: FinanceDebtPaymentDto = {
      id: crypto.randomUUID(),
      debtId,
      amountCentavos: input.amountCentavos,
      date: paymentDate,
      time: input.time ?? null,
      channel: input.channel,
      paidFromAccount: input.paidFromAccount ?? null,
      transactionId: txId,
      externalRef: input.externalRef ?? null,
      createdAt: Date.now(),
    };
    bucket.debtPayments.unshift(payment);

    const remainingAfter = remainingBefore - input.amountCentavos;
    const debtSettled = remainingAfter === 0;
    if (debtSettled) {
      debt.wasCompleted = true;
    }

    return {
      paymentId: payment.id,
      transactionId: txId,
      remainingCentavos: remainingAfter,
      debtSettled,
    };
  }
}

function mapPgError(error: { message?: string; code?: string }): FinanceDomainError {
  const msg = error.message ?? 'Database operation failed.';
  if (msg.includes('OVERPAYMENT_NOT_ALLOWED')) {
    return new FinanceDomainError(
      'OVERPAYMENT_NOT_ALLOWED',
      "That's more than what's left on this debt.",
      422
    );
  }
  if (msg.includes('INSUFFICIENT_SAVINGS')) {
    return new FinanceDomainError(
      'INSUFFICIENT_SAVINGS',
      "That's more than this goal has saved.",
      422
    );
  }
  if (msg.includes('ACCOUNT_NOT_FOUND')) {
    return new FinanceDomainError('ACCOUNT_NOT_FOUND', 'Account does not exist.', 404);
  }
  if (msg.includes('GOAL_NOT_FOUND')) {
    return new FinanceDomainError('GOAL_NOT_FOUND', 'Savings goal does not exist.', 404);
  }
  if (msg.includes('DEBT_NOT_FOUND')) {
    return new FinanceDomainError('DEBT_NOT_FOUND', 'Obligation does not exist.', 404);
  }
  if (msg.includes('INVALID_AMOUNT')) {
    return new FinanceDomainError(
      'INVALID_AMOUNT',
      'Amount must be greater than zero centavos.',
      422
    );
  }
  if (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    msg.includes('Could not find the function')
  ) {
    return new FinanceDomainError(
      'RPC_NOT_DEPLOYED',
      'Atomic finance SQL migration is not deployed on this database yet.',
      501
    );
  }
  if (error.code === '23505') {
    return new FinanceDomainError('CONFLICT', 'A matching record already exists.', 409);
  }
  return new FinanceDomainError('DATABASE_ERROR', 'Could not save finance change.', 500);
}

/**
 * Production SupabaseFinanceStore: uses a per-request user-JWT Supabase client so
 * every table query and SECURITY INVOKER PL/pgSQL RPC executes under PostgreSQL RLS
 * with auth.uid() bound directly to the verified caller.
 */
export class SupabaseFinanceStore implements FinanceStore {
  private readonly supabaseUrl: string;
  private readonly supabaseAnonKey: string;

  constructor(config: ServerConfig) {
    this.supabaseUrl = config.supabaseUrl;
    this.supabaseAnonKey = config.supabaseAnonKey || config.supabaseServiceRoleKey;
  }

  private userClient(accessToken: string): SupabaseClient {
    return createClient(this.supabaseUrl, this.supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    });
  }

  async getSnapshot(ctx: FinanceAuthContext): Promise<FinanceSnapshotDto> {
    const db = this.userClient(ctx.accessToken);
    const [profileRes, accRes, txRes, goalsRes, depRes, debtsRes, payRes] = await Promise.all([
      db.from('profiles').select('weekly_budget_centavos').eq('id', ctx.userId).maybeSingle(),
      db
        .from('accounts')
        .select('*')
        .eq('user_id', ctx.userId)
        .order('sort_order', { ascending: true }),
      db
        .from('transactions')
        .select('*')
        .eq('user_id', ctx.userId)
        .is('deleted_at', null)
        .order('occurred_at', { ascending: false })
        .limit(500),
      db
        .from('savings_goals')
        .select('*')
        .eq('user_id', ctx.userId)
        .order('created_at', { ascending: false }),
      db
        .from('goal_deposits')
        .select('*')
        .eq('user_id', ctx.userId)
        .order('created_at', { ascending: false }),
      db.from('debts').select('*').eq('user_id', ctx.userId).order('due_date', { ascending: true }),
      db
        .from('debt_payments')
        .select('*')
        .eq('user_id', ctx.userId)
        .order('created_at', { ascending: false }),
    ]);

    for (const res of [accRes, txRes, goalsRes, depRes, debtsRes, payRes]) {
      if (res.error) throw mapPgError(res.error);
    }

    const transactions: FinanceTransactionDto[] = (txRes.data ?? []).map((row) => ({
      id: String(row.id),
      accountId: row.account_id ? String(row.account_id) : null,
      toAccountId: row.to_account_id ? String(row.to_account_id) : null,
      type: String(row.type),
      direction: fromDbTransactionDirection(row.direction, row.type),
      amountCentavos: Number(row.amount_centavos),
      description: String(row.description),
      merchant: row.merchant ? String(row.merchant) : null,
      category: row.category ? String(row.category) : 'others',
      source: row.source ? String(row.source) : 'manual',
      externalRef: row.external_ref ? String(row.external_ref) : null,
      note: row.note ? String(row.note) : null,
      occurredAt: String(row.occurred_at),
    }));

    const accounts: FinanceAccountDto[] = (accRes.data ?? []).map((row) => {
      const opening = Number(row.opening_balance_centavos ?? 0);
      const id = String(row.id);
      return {
        id,
        name: String(row.name),
        nickname: row.nickname ? String(row.nickname) : null,
        type: row.type as FinanceAccountDto['type'],
        openingBalanceCentavos: opening,
        balanceCentavos: computeBalanceFromLedger(id, opening, transactions),
        last4: row.last4 ? String(row.last4) : null,
        cardColor: row.card_color ? String(row.card_color) : null,
        textColor: row.text_color ? String(row.text_color) : null,
        icon: row.icon ? String(row.icon) : null,
        lastConfirmedDate: row.last_confirmed_date ? String(row.last_confirmed_date) : null,
        isArchived: Boolean(row.is_archived),
        sortOrder: Number(row.sort_order ?? 0),
      };
    });

    const depositsByGoal = new Map<string, FinanceGoalDepositDto[]>();
    for (const row of depRes.data ?? []) {
      const goalId = String(row.goal_id);
      const list = depositsByGoal.get(goalId) ?? [];
      const kind = row.kind === 'withdrawal' ? 'withdrawal' : 'deposit';
      list.push({
        id: String(row.id),
        goalId,
        amountCentavos: signedGoalMovementCentavos(Number(row.amount_centavos), kind),
        kind,
        date: String(row.date),
        fromAccount: row.from_account ? String(row.from_account) : null,
        transactionId: row.transaction_id ? String(row.transaction_id) : null,
        externalRef: row.external_ref ? String(row.external_ref) : null,
        createdAt: Number(row.created_at ?? 0),
      });
      depositsByGoal.set(goalId, list);
    }

    const goals: FinanceGoalDto[] = (goalsRes.data ?? []).map((row) => {
      const id = String(row.id);
      const deposits = depositsByGoal.get(id) ?? [];
      const savedCentavos = deposits.reduce((s, d) => s + d.amountCentavos, 0);
      const targetCentavos = Number(row.target_centavos);
      return {
        id,
        title: String(row.title),
        targetCentavos,
        savedCentavos,
        startDate: String(row.start_date),
        deadline: String(row.deadline),
        backingAccount: String(row.backing_account),
        containerSkin: String(row.container_skin ?? 'glass jar'),
        isCompleted: Boolean(row.is_completed) || savedCentavos >= targetCentavos,
        note: row.note ? String(row.note) : null,
        emoji: row.emoji ? String(row.emoji) : null,
        deposits,
      };
    });

    const paymentsByDebt = new Map<string, FinanceDebtPaymentDto[]>();
    for (const row of payRes.data ?? []) {
      const debtId = String(row.debt_id);
      const list = paymentsByDebt.get(debtId) ?? [];
      list.push({
        id: String(row.id),
        debtId,
        amountCentavos: Number(row.amount_centavos),
        date: String(row.date),
        time: row.time ? String(row.time) : null,
        channel: String(row.channel ?? 'GCash'),
        paidFromAccount: row.paid_from_account ? String(row.paid_from_account) : null,
        transactionId: row.transaction_id ? String(row.transaction_id) : null,
        externalRef: row.external_ref ? String(row.external_ref) : null,
        createdAt: Number(row.created_at ?? 0),
      });
      paymentsByDebt.set(debtId, list);
    }

    const debts: FinanceDebtDto[] = (debtsRes.data ?? []).map((row) => {
      const id = String(row.id);
      const payments = paymentsByDebt.get(id) ?? [];
      const paidCentavos = payments.reduce((s, p) => s + p.amountCentavos, 0);
      const totalCentavos = Number(row.total_centavos);
      const remainingCentavos = Math.max(totalCentavos - paidCentavos, 0);
      return {
        id,
        title: String(row.title),
        creditor: row.creditor ? String(row.creditor) : null,
        type: String(row.type),
        totalCentavos,
        paidCentavos,
        remainingCentavos,
        dueDate: String(row.due_date),
        dueTime: row.due_time ? String(row.due_time) : null,
        remindersEnabled: Boolean(row.reminders_enabled),
        notes: row.notes ? String(row.notes) : null,
        isArchived: Boolean(row.is_archived),
        wasCompleted: Boolean(row.was_completed) || remainingCentavos === 0,
        installmentCount: row.installment_count == null ? null : Number(row.installment_count),
        payments,
      };
    });

    const weeklyBudgetCentavos = Number(
      profileRes.data?.weekly_budget_centavos ?? DEFAULT_WEEKLY_BUDGET_CENTAVOS
    );

    return {
      weeklyBudgetCentavos,
      totalBalanceCentavos: accounts
        .filter((a) => !a.isArchived)
        .reduce((s, a) => s + a.balanceCentavos, 0),
      totalDebtRemainingCentavos: debts
        .filter((d) => !d.isArchived)
        .reduce((s, d) => s + d.remainingCentavos, 0),
      totalSavingsCentavos: goals.reduce((s, g) => s + g.savedCentavos, 0),
      accounts,
      transactions,
      goals,
      debts,
    };
  }

  async createAccount(
    ctx: FinanceAuthContext,
    input: CreateAccountInput
  ): Promise<FinanceAccountDto> {
    const db = this.userClient(ctx.accessToken);
    const { data, error } = await db
      .from('accounts')
      .insert({
        user_id: ctx.userId,
        name: input.name,
        nickname: input.nickname ?? null,
        type: input.type,
        opening_balance_centavos: input.openingBalanceCentavos,
        last4: input.last4 ?? null,
        card_color: input.cardColor ?? '#F3DFD8',
        text_color: input.textColor ?? '#2B211E',
        icon: input.icon ?? null,
        last_confirmed_date: getManilaDateString(),
      })
      .select('*')
      .single();

    if (error || !data) throw mapPgError(error ?? {});
    const opening = Number(data.opening_balance_centavos ?? 0);
    return {
      id: String(data.id),
      name: String(data.name),
      nickname: data.nickname ? String(data.nickname) : null,
      type: data.type as FinanceAccountDto['type'],
      openingBalanceCentavos: opening,
      balanceCentavos: opening,
      last4: data.last4 ? String(data.last4) : null,
      cardColor: data.card_color ? String(data.card_color) : null,
      textColor: data.text_color ? String(data.text_color) : null,
      icon: data.icon ? String(data.icon) : null,
      lastConfirmedDate: data.last_confirmed_date ? String(data.last_confirmed_date) : null,
      isArchived: Boolean(data.is_archived),
      sortOrder: Number(data.sort_order ?? 0),
    };
  }

  async adjustAccountBalance(
    ctx: FinanceAuthContext,
    accountId: string,
    input: AdjustAccountBalanceInput
  ): Promise<AdjustBalanceResultDto> {
    const db = this.userClient(ctx.accessToken);
    const { data, error } = await db.rpc('adjust_account_balance_atomic', {
      p_account_id: accountId,
      p_target_balance_centavos: input.targetBalanceCentavos,
      p_confirmed_date: input.confirmedDate ?? getManilaDateString(),
      p_note: input.note ?? 'Manual balance confirmation',
    });

    if (error) throw mapPgError(error);
    const row = Array.isArray(data) ? data[0] : data;
    return {
      adjustmentTransactionId: row?.adjustment_transaction_id
        ? String(row.adjustment_transaction_id)
        : null,
      previousBalanceCentavos: Number(row?.previous_balance_centavos ?? 0),
      newBalanceCentavos: Number(row?.new_balance_centavos ?? input.targetBalanceCentavos),
      deltaCentavos: Number(row?.delta_centavos ?? 0),
    };
  }

  async createTransaction(
    ctx: FinanceAuthContext,
    input: CreateTransactionInput
  ): Promise<FinanceTransactionDto> {
    const db = this.userClient(ctx.accessToken);
    const txDate = input.date ?? getManilaDateString();

    if (input.externalRef) {
      const { data: existing } = await db
        .from('transactions')
        .select('*')
        .eq('user_id', ctx.userId)
        .eq('external_ref', input.externalRef)
        .is('deleted_at', null)
        .maybeSingle();

      if (existing) {
        return {
          id: String(existing.id),
          accountId: existing.account_id ? String(existing.account_id) : null,
          toAccountId: existing.to_account_id ? String(existing.to_account_id) : null,
          type: String(existing.type),
          direction: fromDbTransactionDirection(existing.direction, existing.type),
          amountCentavos: Number(existing.amount_centavos),
          description: String(existing.description),
          merchant: existing.merchant ? String(existing.merchant) : null,
          category: existing.category ? String(existing.category) : 'others',
          source: existing.source ? String(existing.source) : 'manual',
          externalRef: existing.external_ref ? String(existing.external_ref) : null,
          note: existing.note ? String(existing.note) : null,
          occurredAt: String(existing.occurred_at),
        };
      }
    }

    const { data, error } = await db
      .from('transactions')
      .insert({
        user_id: ctx.userId,
        account_id: input.accountId ?? null,
        to_account_id: input.toAccountId ?? null,
        type: input.type,
        direction: toDbTransactionDirection(input.type, input.direction),
        amount_centavos: input.amountCentavos,
        description: input.description,
        merchant: input.merchant ?? null,
        category: input.category,
        source: input.source,
        external_ref: input.externalRef ?? null,
        note: input.note ?? null,
        occurred_at: toManilaIso(txDate, input.time),
      })
      .select('*')
      .single();

    if (error || !data) throw mapPgError(error ?? {});
    return {
      id: String(data.id),
      accountId: data.account_id ? String(data.account_id) : null,
      toAccountId: data.to_account_id ? String(data.to_account_id) : null,
      type: String(data.type),
      direction: fromDbTransactionDirection(data.direction, data.type),
      amountCentavos: Number(data.amount_centavos),
      description: String(data.description),
      merchant: data.merchant ? String(data.merchant) : null,
      category: data.category ? String(data.category) : 'others',
      source: data.source ? String(data.source) : 'manual',
      externalRef: data.external_ref ? String(data.external_ref) : null,
      note: data.note ? String(data.note) : null,
      occurredAt: String(data.occurred_at),
    };
  }

  async deleteTransaction(ctx: FinanceAuthContext, transactionId: string): Promise<boolean> {
    const db = this.userClient(ctx.accessToken);
    const { data, error } = await db
      .from('transactions')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', transactionId)
      .eq('user_id', ctx.userId)
      .is('deleted_at', null)
      .select('id')
      .maybeSingle();

    if (error) throw mapPgError(error);
    return Boolean(data?.id);
  }

  async updateWeeklyBudget(ctx: FinanceAuthContext, weeklyBudgetCentavos: number): Promise<number> {
    const db = this.userClient(ctx.accessToken);
    const { error } = await db
      .from('profiles')
      .update({ weekly_budget_centavos: weeklyBudgetCentavos })
      .eq('id', ctx.userId);
    if (error) throw mapPgError(error);
    return weeklyBudgetCentavos;
  }

  async createGoal(
    ctx: FinanceAuthContext,
    input: CreateSavingsGoalInput
  ): Promise<FinanceGoalDto> {
    const db = this.userClient(ctx.accessToken);
    const { data, error } = await db
      .from('savings_goals')
      .insert({
        user_id: ctx.userId,
        title: input.title,
        target_centavos: input.targetCentavos,
        start_date: input.startDate ?? getManilaDateString(),
        deadline: input.deadline,
        backing_account: input.backingAccount,
        container_skin: input.containerSkin,
        note: input.note ?? null,
        emoji: input.emoji ?? null,
        created_at: Date.now(),
      })
      .select('*')
      .single();

    if (error || !data) throw mapPgError(error ?? {});
    return {
      id: String(data.id),
      title: String(data.title),
      targetCentavos: Number(data.target_centavos),
      savedCentavos: 0,
      startDate: String(data.start_date),
      deadline: String(data.deadline),
      backingAccount: String(data.backing_account),
      containerSkin: String(data.container_skin ?? 'glass jar'),
      isCompleted: false,
      note: data.note ? String(data.note) : null,
      emoji: data.emoji ? String(data.emoji) : null,
      deposits: [],
    };
  }

  async recordGoalDeposit(
    ctx: FinanceAuthContext,
    goalId: string,
    input: RecordGoalDepositInput
  ): Promise<GoalDepositResultDto> {
    const db = this.userClient(ctx.accessToken);
    const { data, error } = await db.rpc('record_goal_deposit_atomic', {
      p_goal_id: goalId,
      p_amount_centavos: input.amountCentavos,
      p_deposit_date: input.date ?? getManilaDateString(),
      p_from_account_name: input.fromAccountName ?? null,
      p_from_account_id: input.fromAccountId ?? null,
      p_backing_account_id: input.backingAccountId ?? null,
      p_external_ref: input.externalRef ?? null,
    });

    if (error) throw mapPgError(error);
    const row = Array.isArray(data) ? data[0] : data;
    return {
      depositId: String(row?.deposit_id),
      transactionId: row?.transaction_id ? String(row.transaction_id) : null,
      totalSavedCentavos: Number(row?.total_saved_centavos ?? 0),
      goalCompleted: Boolean(row?.goal_completed),
    };
  }

  async recordGoalWithdrawal(
    ctx: FinanceAuthContext,
    goalId: string,
    input: RecordGoalWithdrawalInput
  ): Promise<GoalWithdrawalResultDto> {
    const db = this.userClient(ctx.accessToken);
    const { data, error } = await db.rpc('record_goal_withdrawal_atomic', {
      p_goal_id: goalId,
      p_amount_centavos: input.amountCentavos,
      p_withdrawal_date: input.date ?? getManilaDateString(),
      p_to_account_name: input.toAccountName ?? null,
      p_to_account_id: input.toAccountId ?? null,
      p_backing_account_id: input.backingAccountId ?? null,
      p_external_ref: input.externalRef ?? null,
    });

    if (error) throw mapPgError(error);
    const row = Array.isArray(data) ? data[0] : data;
    return {
      withdrawalId: String(row?.withdrawal_id),
      transactionId: row?.transaction_id ? String(row.transaction_id) : null,
      totalSavedCentavos: Number(row?.total_saved_centavos ?? 0),
      goalCompleted: Boolean(row?.goal_completed),
    };
  }

  async createDebt(ctx: FinanceAuthContext, input: CreateDebtInput): Promise<FinanceDebtDto> {
    const db = this.userClient(ctx.accessToken);
    const { data, error } = await db
      .from('debts')
      .insert({
        user_id: ctx.userId,
        title: input.title,
        creditor: input.creditor ?? null,
        type: input.type,
        total_centavos: input.totalCentavos,
        due_date: input.dueDate,
        due_time: input.dueTime ?? null,
        reminders_enabled: input.remindersEnabled,
        notes: input.notes ?? null,
        installment_count: input.installmentCount ?? null,
        created_at: Date.now(),
      })
      .select('*')
      .single();

    if (error || !data) throw mapPgError(error ?? {});
    const total = Number(data.total_centavos);
    return {
      id: String(data.id),
      title: String(data.title),
      creditor: data.creditor ? String(data.creditor) : null,
      type: String(data.type),
      totalCentavos: total,
      paidCentavos: 0,
      remainingCentavos: total,
      dueDate: String(data.due_date),
      dueTime: data.due_time ? String(data.due_time) : null,
      remindersEnabled: Boolean(data.reminders_enabled),
      notes: data.notes ? String(data.notes) : null,
      isArchived: false,
      wasCompleted: false,
      installmentCount: data.installment_count == null ? null : Number(data.installment_count),
      payments: [],
    };
  }

  async recordDebtPayment(
    ctx: FinanceAuthContext,
    debtId: string,
    input: RecordDebtPaymentInput
  ): Promise<DebtPaymentResultDto> {
    const db = this.userClient(ctx.accessToken);
    const { data, error } = await db.rpc('record_debt_payment_atomic', {
      p_debt_id: debtId,
      p_amount_centavos: input.amountCentavos,
      p_payment_date: input.date ?? getManilaDateString(),
      p_payment_time: input.time ?? null,
      p_channel: input.channel,
      p_paid_from_account: input.paidFromAccount ?? null,
      p_account_id: input.accountId ?? null,
      p_external_ref: input.externalRef ?? null,
    });

    if (error) throw mapPgError(error);
    const row = Array.isArray(data) ? data[0] : data;
    return {
      paymentId: String(row?.payment_id),
      transactionId: row?.transaction_id ? String(row.transaction_id) : null,
      remainingCentavos: Number(row?.remaining_centavos ?? 0),
      debtSettled: Boolean(row?.debt_settled),
    };
  }
}
