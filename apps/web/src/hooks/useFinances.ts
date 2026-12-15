import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdjustAccountBalanceInput,
  CreateAccountInput,
  CreateDebtInput,
  CreateSavingsGoalInput,
  CreateTransactionInput,
  RecordDebtPaymentInput,
  RecordGoalDepositInput,
} from '@chestlist/domain/financeContracts';
import {
  adjustFinanceAccountBalance,
  createFinanceAccount,
  createFinanceDebt,
  createFinanceGoal,
  createFinanceTransaction,
  deleteFinanceTransaction,
  fetchFinanceSnapshot,
  recordFinanceDebtPayment,
  recordFinanceGoalDeposit,
  updateFinanceWeeklyBudget,
} from '../services/finances';

export const financeKeys = {
  all: ['finances'] as const,
  snapshot: () => [...financeKeys.all, 'snapshot'] as const,
};

export function useFinanceSnapshot(enabled = true) {
  return useQuery({
    queryKey: financeKeys.snapshot(),
    queryFn: fetchFinanceSnapshot,
    enabled,
  });
}

export function useCreateFinanceAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateAccountInput) => createFinanceAccount(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: financeKeys.all }),
  });
}

export function useAdjustAccountBalance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { accountId: string; input: AdjustAccountBalanceInput }) =>
      adjustFinanceAccountBalance(vars.accountId, vars.input),
    onSuccess: () => qc.invalidateQueries({ queryKey: financeKeys.all }),
  });
}

export function useCreateFinanceTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { input: CreateTransactionInput; idempotencyKey?: string }) =>
      createFinanceTransaction(vars.input, vars.idempotencyKey),
    onSuccess: () => qc.invalidateQueries({ queryKey: financeKeys.all }),
  });
}

export function useDeleteFinanceTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (transactionId: string) => deleteFinanceTransaction(transactionId),
    onSuccess: () => qc.invalidateQueries({ queryKey: financeKeys.all }),
  });
}

export function useUpdateWeeklyBudget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (weeklyBudgetCentavos: number) => updateFinanceWeeklyBudget(weeklyBudgetCentavos),
    onSuccess: () => qc.invalidateQueries({ queryKey: financeKeys.all }),
  });
}

export function useCreateFinanceGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateSavingsGoalInput) => createFinanceGoal(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: financeKeys.all }),
  });
}

export function useRecordGoalDeposit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      goalId: string;
      input: RecordGoalDepositInput;
      idempotencyKey?: string;
    }) => recordFinanceGoalDeposit(vars.goalId, vars.input, vars.idempotencyKey),
    onSuccess: () => qc.invalidateQueries({ queryKey: financeKeys.all }),
  });
}

export function useCreateFinanceDebt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDebtInput) => createFinanceDebt(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: financeKeys.all }),
  });
}

export function useRecordDebtPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      debtId: string;
      input: RecordDebtPaymentInput;
      idempotencyKey?: string;
    }) => recordFinanceDebtPayment(vars.debtId, vars.input, vars.idempotencyKey),
    onSuccess: () => qc.invalidateQueries({ queryKey: financeKeys.all }),
  });
}
