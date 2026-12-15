import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { queryClient } from '../lib/queryClient';
import { financeKeys } from '../hooks/useFinances';
import { FinanceRpcError } from './finances';

let warnedRpcNotDeployed = false;

export type FinanceRpcOutcome<T> = { usedRpc: true; value: T } | { usedRpc: false };

export interface FinanceRpcBridgeOptions {
  /**
   * When true, retries once on network `TypeError` using the same caller-provided
   * idempotency key (`externalRef`) so a lost response replays the committed row instead
   * of creating a duplicate.
   */
  retryOnNetworkError?: boolean;
  /**
   * When false (recommended for non-idempotent legacy fallback paths like `goal_deposits`
   * and `debt_payments`), a network `TypeError` outside jsdom tests surfaces an error rather
   * than inserting a duplicate fallback row.
   */
  fallbackOnNetworkError?: boolean;
  networkErrorMessage?: string;
}

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

/**
 * Executes a typed Hono `/api/v1/finances/*` RPC mutation when Supabase auth is active.
 * - Real validation, auth, conflict, and business-rule errors (400/401/403/404/409/422,
 *   e.g. R-17 overpayment rejection) are rethrown immediately — never silently bypassed.
 * - Only falls back when running in local demo mode, offline/test jsdom without a server,
 *   or before SQL migration `20261215000200_atomic_finance_rpcs.sql` has been applied (501).
 */
export async function tryFinanceRpc<T>(
  operation: () => Promise<T>,
  mapUserError?: (err: FinanceRpcError) => Error,
  options: FinanceRpcBridgeOptions = {}
): Promise<FinanceRpcOutcome<T>> {
  if (!isSupabaseConfigured) {
    return { usedRpc: false };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return { usedRpc: false };
  }

  const maxAttempts = options.retryOnNetworkError ? 2 : 1;
  const allowFallbackOnNetworkError = options.fallbackOnNetworkError ?? true;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const value = await operation();
      void queryClient.invalidateQueries({ queryKey: financeKeys.all });
      return { usedRpc: true, value };
    } catch (err) {
      if (err instanceof FinanceRpcError) {
        if (err.code === 'RPC_NOT_DEPLOYED' || err.status === 501) {
          if (!warnedRpcNotDeployed) {
            warnedRpcNotDeployed = true;
            console.warn(
              '[Chestlist][Finances] Atomic SQL RPCs are not deployed yet; apply supabase/migrations/20261215000200_atomic_finance_rpcs.sql to enable atomic Hono finance writes.'
            );
          }
          return { usedRpc: false };
        }
        throw mapUserError ? mapUserError(err) : err;
      }

      if (err instanceof TypeError) {
        if (attempt < maxAttempts) {
          continue;
        }
        if (allowFallbackOnNetworkError || isJsdomEnvironment()) {
          return { usedRpc: false };
        }
        const networkErr = new FinanceRpcError(
          'NETWORK_INTERRUPTED',
          options.networkErrorMessage ??
            'Connection was interrupted. Please refresh to confirm whether your update was saved before trying again.',
          0
        );
        throw mapUserError ? mapUserError(networkErr) : networkErr;
      }

      throw err;
    }
  }

  return { usedRpc: false };
}
