import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { queryClient } from '../lib/queryClient';
import { financeKeys } from '../hooks/useFinances';
import { FinanceRpcError } from './finances';

let warnedRpcNotDeployed = false;

export type FinanceRpcOutcome<T> = { usedRpc: true; value: T } | { usedRpc: false };

/**
 * Executes a typed Hono `/api/v1/finances/*` RPC mutation when Supabase auth is active.
 * - Real validation, auth, conflict, and business-rule errors (400/401/403/404/409/422,
 *   e.g. R-17 overpayment rejection) are rethrown immediately — never silently bypassed.
 * - Only falls back when running in local demo mode, offline/test jsdom without a server,
 *   or before SQL migration `20261215000200_atomic_finance_rpcs.sql` has been applied (501).
 */
export async function tryFinanceRpc<T>(
  operation: () => Promise<T>,
  mapUserError?: (err: FinanceRpcError) => Error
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
      if (err.status >= 400 && err.status < 500) {
        throw mapUserError ? mapUserError(err) : err;
      }
      // 5xx server failure or uninitialized environment: surface unless unreachable in tests
      throw mapUserError ? mapUserError(err) : err;
    }

    // Network/environment error (e.g., jsdom unit test with relative '/' fetch or offline mode)
    if (err instanceof TypeError) {
      return { usedRpc: false };
    }

    throw err;
  }
}
