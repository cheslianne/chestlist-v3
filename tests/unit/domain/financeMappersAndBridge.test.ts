import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fromDbTransactionDirection,
  normalizeDebtType,
  pickLatestConfirmationDate,
  toDbTransactionDirection,
} from '../../../packages/domain/src/financeMappers';

const mockGetSession = vi.fn();
const mockInvalidateQueries = vi.fn();

vi.mock('../../../apps/web/src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
    },
  },
}));

vi.mock('../../../apps/web/src/lib/queryClient', () => ({
  queryClient: {
    invalidateQueries: (...args: unknown[]) => mockInvalidateQueries(...args),
  },
}));

import { tryFinanceRpc } from '../../../apps/web/src/services/financeRpcBridge';
import { FinanceRpcError } from '../../../apps/web/src/services/finances';

describe('Unit: Domain Finance Mappers & Session-Bound RPC Bridge', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('normalizes database/API debt type variants into canonical DebtType values', () => {
    expect(normalizeDebtType('paylater')).toBe('Pay later');
    expect(normalizeDebtType('Pay later')).toBe('Pay later');
    expect(normalizeDebtType('  PAYLATER ')).toBe('Pay later');
    expect(normalizeDebtType('loan')).toBe('Loan');
    expect(normalizeDebtType('Loan')).toBe('Loan');
    expect(normalizeDebtType('other')).toBe('Other');
    expect(normalizeDebtType('personal')).toBe('Personal');
    expect(normalizeDebtType(null)).toBe('Personal');
    expect(normalizeDebtType('unknown-type')).toBe('Personal');
  });

  it('selects the latest confirmation calendar date across timestamp, date column, and fallbacks', () => {
    expect(
      pickLatestConfirmationDate({
        balanceConfirmedAt: '2026-12-10T04:00:00.000Z',
        lastConfirmedDate: '2026-12-15',
        createdDate: '2026-12-01',
      })
    ).toBe('2026-12-15');

    expect(
      pickLatestConfirmationDate({
        balanceConfirmedAt: '2026-12-16T02:00:00.000Z',
        lastConfirmedDate: '2026-12-14',
        createdDate: '2026-12-01',
      })
    ).toBe('2026-12-16');

    expect(
      pickLatestConfirmationDate({
        balanceConfirmedAt: null,
        lastConfirmedDate: null,
        fallbackDate: '2026-12-08',
        latestAdjustmentDate: '2026-12-05',
        createdDate: '2026-12-01',
      })
    ).toBe('2026-12-08');

    expect(
      pickLatestConfirmationDate({
        createdDate: '2026-12-01',
      })
    ).toBe('2026-12-01');
  });

  it('aborts Finance RPC submission before sending if the active Supabase session switched users', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'jwt-user-b', user: { id: 'user-b' } } },
    });
    const operation = vi.fn();

    await expect(
      tryFinanceRpc(operation, undefined, {
        expectedUserId: 'user-a',
        isSessionCurrent: () => true,
      })
    ).rejects.toMatchObject({ code: 'SESSION_CHANGED', status: 401 });

    expect(operation).not.toHaveBeenCalled();
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
  });

  it('aborts Finance RPC completion if the session switches while the request is in flight', async () => {
    mockGetSession
      .mockResolvedValueOnce({
        data: { session: { access_token: 'jwt-user-a', user: { id: 'user-a' } } },
      })
      .mockResolvedValueOnce({
        data: { session: { access_token: 'jwt-user-b', user: { id: 'user-b' } } },
      });

    const operation = vi.fn(async (token: string) => {
      expect(token).toBe('jwt-user-a');
      return { weeklyBudgetCentavos: 500_000 };
    });

    await expect(
      tryFinanceRpc(operation, undefined, {
        expectedUserId: 'user-a',
        isSessionCurrent: () => true,
      })
    ).rejects.toMatchObject({ code: 'SESSION_CHANGED', status: 401 });

    expect(operation).toHaveBeenCalledTimes(1);
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
  });

  it('does not retry or fall back to duplicate inserts on transport errors for non-idempotent creates or balance confirmations', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'jwt-user-a', user: { id: 'user-a' } } },
    });
    const operation = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(
      tryFinanceRpc(operation, undefined, {
        expectedUserId: 'user-a',
        isSessionCurrent: () => true,
        retryOnNetworkError: false,
        fallbackOnNetworkError: false,
        disableJsdomFallback: true,
      })
    ).rejects.toMatchObject({ code: 'NETWORK_INTERRUPTED', status: 0 });

    // Called strictly once: no non-idempotent retry and no duplicate direct-write fallback
    expect(operation).toHaveBeenCalledTimes(1);
    expect(operation).toHaveBeenCalledWith('jwt-user-a');
  });

  it('retries once with the bound token for idempotent externalRef operations and still falls back on 501 RPC_NOT_DEPLOYED', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'jwt-user-a', user: { id: 'user-a' } } },
    });

    const retryOp = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('network drop'))
      .mockResolvedValueOnce({ depositId: 'dep-1' });

    const outcome = await tryFinanceRpc(retryOp, undefined, {
      expectedUserId: 'user-a',
      isSessionCurrent: () => true,
      retryOnNetworkError: true,
      fallbackOnNetworkError: false,
      disableJsdomFallback: true,
    });

    expect(outcome).toEqual({ usedRpc: true, value: { depositId: 'dep-1' } });
    expect(retryOp).toHaveBeenCalledTimes(2);
    expect(retryOp).toHaveBeenNthCalledWith(1, 'jwt-user-a');
    expect(retryOp).toHaveBeenNthCalledWith(2, 'jwt-user-a');
    expect(mockInvalidateQueries).toHaveBeenCalledTimes(1);

    const notDeployedOp = vi
      .fn()
      .mockRejectedValue(new FinanceRpcError('RPC_NOT_DEPLOYED', 'Not deployed', 501));
    const fallbackOutcome = await tryFinanceRpc(notDeployedOp, undefined, {
      expectedUserId: 'user-a',
      isSessionCurrent: () => true,
    });
    expect(fallbackOutcome).toEqual({ usedRpc: false });
  });
});

describe('transactions.direction mapping (live schema: in/out for adjustments, NULL otherwise)', () => {
  it('writes in/out only for adjustments and NULL for every other type', () => {
    expect(toDbTransactionDirection('adjustment', 'inflow')).toBe('in');
    expect(toDbTransactionDirection('adjustment', 'outflow')).toBe('out');
    expect(toDbTransactionDirection('expense', 'outflow')).toBeNull();
    expect(toDbTransactionDirection('income', 'inflow')).toBeNull();
    expect(toDbTransactionDirection('transfer', 'outflow')).toBeNull();
    expect(toDbTransactionDirection('debt_payment', 'outflow')).toBeNull();
  });

  it('reads in/out, legacy inflow/outflow, and infers NULL from the type', () => {
    expect(fromDbTransactionDirection('in', 'adjustment')).toBe('inflow');
    expect(fromDbTransactionDirection('out', 'adjustment')).toBe('outflow');
    expect(fromDbTransactionDirection('inflow', 'adjustment')).toBe('inflow');
    expect(fromDbTransactionDirection(null, 'income')).toBe('inflow');
    expect(fromDbTransactionDirection(null, 'expense')).toBe('outflow');
    expect(fromDbTransactionDirection(null, 'transfer')).toBe('outflow');
    expect(fromDbTransactionDirection(undefined, 'debt_payment')).toBe('outflow');
  });
});
