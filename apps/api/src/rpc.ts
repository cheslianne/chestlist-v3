/**
 * Type-only RPC contract export for `@chestlist/web`.
 * Importing `type { AppType } from '@chestlist/api/rpc'` guarantees zero backend
 * runtime code ever enters the Vite browser bundle while providing end-to-end
 * compile-time inference via `hono/client` (`hc<AppType>`).
 */
export type { HonoAppType as AppType } from './hono/app.ts';
export type {
  AdjustBalanceResultDto,
  DebtPaymentResultDto,
  FinanceAccountDto,
  FinanceDebtDto,
  FinanceDebtPaymentDto,
  FinanceGoalDepositDto,
  FinanceGoalDto,
  FinanceSnapshotDto,
  FinanceTransactionDto,
  GoalDepositResultDto,
  GoalWithdrawalResultDto,
} from './services/financeStore.ts';
