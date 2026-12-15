import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { queryClient } from '../lib/queryClient';
import { financeKeys } from '../hooks/useFinances';
import { FinanceRpcError } from './finances';

let warnedRpcNotDeployed = false;

export type FinanceRpcOutcome<T> = { usedRpc: true; value: T } | { usedRpc: false };

export interface FinanceRpcBridgeOptions {
  /**
   * User ID captured when the mutation started. When set, submission, retries, fallback,
   * and completion are strictly bound to this user's session so account switches or logouts
   * mid-flight can never write to another user's profile or overwrite shared client state.
   */
  expectedUserId?: string;
  /**
   * Optional synchronous check confirming the in-memory UI state still belongs to
   * `expectedUserId` before sending and before committing local state updates.
   */
  isSessionCurrent?: () => boolean;
  /**
   * When true, retries once on network `TypeError` using the same caller-provided
   * idempotency key (`externalRef`) so a lost response replays the committed row instead
   * of creating a duplicate. Must ONLY be enabled for server-idempotent operations.
   */
  retryOnNetworkError?: boolean;
  /**
   * When false (required for non-idempotent creates, deposits, payments, and balance
   * reconciliations), a network `TypeError` outside jsdom tests surfaces an error rather
   * than inserting a duplicate row via direct fallback writes.
   */
  fallbackOnNetworkError?: boolean;
  networkErrorMessage?: string;
  /** Internal test hook to exercise production non-jsdom error handling inside jsdom suites. */
  disableJsdomFallback?: boolean;
}

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function makeSessionChangedError(mapUserError?: (err: FinanceRpcError) => Error): Error {
  const err = new FinanceRpcError(
    'SESSION_CHANGED',
    'Your account session changed. Please reload and try again.',
    401
  );
  return mapUserError ? mapUserError(err) : err;
}

async function resolveBoundAccessToken(
  options: FinanceRpcBridgeOptions,
  mapUserError?: (err: FinanceRpcError) => Error
): Promise<string | null> {
  if (options.isSessionCurrent && !options.isSessionCurrent()) {
    throw makeSessionChangedError(mapUserError);
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (options.isSessionCurrent && !options.isSessionCurrent()) {
    throw makeSessionChangedError(mapUserError);
  }

  if (!session?.access_token) {
    if (options.expectedUserId && session?.user?.id && session.user.id !== options.expectedUserId) {
      throw makeSessionChangedError(mapUserError);
    }
    return null;
  }

  if (options.expectedUserId && session.user?.id !== options.expectedUserId) {
    throw makeSessionChangedError(mapUserError);
  }

  return session.access_token;
}

async function assertSessionStillBound(
  options: FinanceRpcBridgeOptions,
  mapUserError?: (err: FinanceRpcError) => Error
): Promise<void> {
  if (options.isSessionCurrent && !options.isSessionCurrent()) {
    throw makeSessionChangedError(mapUserError);
  }

  if (!options.expectedUserId) {
    return;
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (
    (options.isSessionCurrent && !options.isSessionCurrent()) ||
    !session?.user?.id ||
    session.user.id !== options.expectedUserId
  ) {
    throw makeSessionChangedError(mapUserError);
  }
}

/**
 * Executes a typed Hono `/api/v1/finances/*` RPC mutation when Supabase auth is active.
 * - Strictly binds submission (via the captured user's `accessToken`) and completion to
 *   `expectedUserId` / `isSessionCurrent` so mid-flight session transitions never misroute
 *   writes or corrupt client state.
 * - Real validation, auth, conflict, and business-rule errors (400/401/403/404/409/422,
 *   e.g. R-17 overpayment rejection) are rethrown immediately — never silently bypassed.
 * - Only falls back when running in local demo mode, offline/test jsdom without a server,
 *   or before SQL migration `20261215000200_atomic_finance_rpcs.sql` has been applied (501).
 */
export async function tryFinanceRpc<T>(
  operation: (accessToken: string) => Promise<T>,
  mapUserError?: (err: FinanceRpcError) => Error,
  options: FinanceRpcBridgeOptions = {}
): Promise<FinanceRpcOutcome<T>> {
  if (!isSupabaseConfigured) {
    return { usedRpc: false };
  }

  const initialToken = await resolveBoundAccessToken(options, mapUserError);
  if (!initialToken) {
    return { usedRpc: false };
  }

  const maxAttempts = options.retryOnNetworkError ? 2 : 1;
  const allowFallbackOnNetworkError = options.fallbackOnNetworkError ?? false;
  let boundToken = initialToken;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (attempt > 1) {
        const retryToken = await resolveBoundAccessToken(options, mapUserError);
        if (!retryToken) {
          throw makeSessionChangedError(mapUserError);
        }
        boundToken = retryToken;
      }

      const value = await operation(boundToken);
      await assertSessionStillBound(options, mapUserError);
      void queryClient.invalidateQueries({ queryKey: financeKeys.all });
      return { usedRpc: true, value };
    } catch (err) {
      if (err instanceof FinanceRpcError) {
        if (err.code === 'RPC_NOT_DEPLOYED' || err.status === 501) {
          await assertSessionStillBound(options, mapUserError);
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
        if (
          allowFallbackOnNetworkError ||
          (!options.disableJsdomFallback && isJsdomEnvironment())
        ) {
          await assertSessionStillBound(options, mapUserError);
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
