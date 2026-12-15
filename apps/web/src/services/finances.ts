import type {
  AdjustBalanceResultDto,
  DebtPaymentResultDto,
  FinanceAccountDto,
  FinanceDebtDto,
  FinanceGoalDto,
  FinanceSnapshotDto,
  FinanceTransactionDto,
  GoalDepositResultDto,
} from '@chestlist/api/rpc';
import type {
  AdjustAccountBalanceInput,
  CreateAccountInput,
  CreateDebtInput,
  CreateSavingsGoalInput,
  CreateTransactionInput,
  RecordDebtPaymentInput,
  RecordGoalDepositInput,
} from '@chestlist/domain/financeContracts';
import { getAuthHeaders, rpcClient } from '../lib/rpc';

export class FinanceRpcError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'FinanceRpcError';
    this.code = code;
    this.status = status;
  }
}

interface Envelope<T> {
  data: T | null;
  error: { code: string; message: string } | null;
}

async function unwrapResponse<T>(res: Response): Promise<T> {
  const payload = (await res.json()) as Envelope<T>;
  if (!res.ok || payload.error || payload.data === null) {
    throw new FinanceRpcError(
      payload.error?.code ?? 'REQUEST_FAILED',
      payload.error?.message ?? 'Could not complete finance request.',
      res.status
    );
  }
  return payload.data;
}

function makeIdempotencyKey(provided?: string): string {
  if (provided && provided.trim()) return provided.trim();
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function fetchFinanceSnapshot(): Promise<FinanceSnapshotDto> {
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.finances.snapshot.$get(undefined, { headers });
  return unwrapResponse<FinanceSnapshotDto>(res);
}

export async function createFinanceAccount(input: CreateAccountInput): Promise<FinanceAccountDto> {
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.finances.accounts.$post({ json: input }, { headers });
  return unwrapResponse<FinanceAccountDto>(res);
}

export async function adjustFinanceAccountBalance(
  accountId: string,
  input: AdjustAccountBalanceInput
): Promise<AdjustBalanceResultDto> {
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.finances.accounts[':id'].balance.$post(
    { param: { id: accountId }, json: input },
    { headers }
  );
  return unwrapResponse<AdjustBalanceResultDto>(res);
}

export async function createFinanceTransaction(
  input: CreateTransactionInput,
  idempotencyKey?: string
): Promise<FinanceTransactionDto> {
  const headers = await getAuthHeaders({
    'Idempotency-Key': makeIdempotencyKey(idempotencyKey ?? input.externalRef),
  });
  const res = await rpcClient.api.v1.finances.transactions.$post({ json: input }, { headers });
  return unwrapResponse<FinanceTransactionDto>(res);
}

export async function deleteFinanceTransaction(
  transactionId: string
): Promise<{ deleted: boolean; id: string }> {
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.finances.transactions[':id'].$delete(
    { param: { id: transactionId } },
    { headers }
  );
  return unwrapResponse<{ deleted: boolean; id: string }>(res);
}

export async function updateFinanceWeeklyBudget(
  weeklyBudgetCentavos: number
): Promise<{ weeklyBudgetCentavos: number }> {
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.finances.budget.$put(
    { json: { weeklyBudgetCentavos } },
    { headers }
  );
  return unwrapResponse<{ weeklyBudgetCentavos: number }>(res);
}

export async function createFinanceGoal(input: CreateSavingsGoalInput): Promise<FinanceGoalDto> {
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.finances.goals.$post({ json: input }, { headers });
  return unwrapResponse<FinanceGoalDto>(res);
}

export async function recordFinanceGoalDeposit(
  goalId: string,
  input: RecordGoalDepositInput,
  idempotencyKey?: string
): Promise<GoalDepositResultDto> {
  const headers = await getAuthHeaders({
    'Idempotency-Key': makeIdempotencyKey(idempotencyKey ?? input.externalRef),
  });
  const res = await rpcClient.api.v1.finances.goals[':id'].deposits.$post(
    { param: { id: goalId }, json: input },
    { headers }
  );
  return unwrapResponse<GoalDepositResultDto>(res);
}

export async function createFinanceDebt(input: CreateDebtInput): Promise<FinanceDebtDto> {
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.finances.debts.$post({ json: input }, { headers });
  return unwrapResponse<FinanceDebtDto>(res);
}

export async function recordFinanceDebtPayment(
  debtId: string,
  input: RecordDebtPaymentInput,
  idempotencyKey?: string
): Promise<DebtPaymentResultDto> {
  const headers = await getAuthHeaders({
    'Idempotency-Key': makeIdempotencyKey(idempotencyKey ?? input.externalRef),
  });
  const res = await rpcClient.api.v1.finances.debts[':id'].payments.$post(
    { param: { id: debtId }, json: input },
    { headers }
  );
  return unwrapResponse<DebtPaymentResultDto>(res);
}
