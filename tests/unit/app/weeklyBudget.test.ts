/**
 * Regression: the weekly budget added up every expense ever logged, so it never reset on Monday.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const PAGE = 1000;
let transactions: Array<Record<string, unknown>> = [];

function makeQuery(table: string) {
  let from = 0;
  let to = Infinity;
  const profile = { id: USER_ID, weekly_budget_centavos: 150000, category_limits: { food: 50000 } };
  const builder: Record<string, unknown> = {};
  for (const m of ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'is', 'in', 'order', 'limit', 'or']) {
    builder[m] = () => builder;
  }
  builder.range = (a: number, b: number) => {
    from = a;
    to = b;
    return builder;
  };
  const single = () =>
    Promise.resolve({ data: table === 'profiles' ? profile : null, error: null });
  builder.single = single;
  builder.maybeSingle = single;
  builder.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
    const rows =
      table === 'transactions'
        ? transactions
        : table === 'accounts'
          ? [
              {
                id: 'acc-1',
                name: 'Cash',
                type: 'cash_stash',
                opening_balance_centavos: 1_000_000,
                created_at: '2026-01-01T00:00:00Z',
              },
            ]
          : [];
    const result = { data: rows.slice(from, Math.min(to + 1, from + PAGE)), error: null };
    return Promise.resolve(result).then(resolve, reject);
  };
  return builder;
}

vi.mock('../../../apps/web/src/lib/supabase', () => {
  const session = {
    access_token: 'token',
    user: { id: USER_ID, email: 'user@example.com', user_metadata: {}, app_metadata: {} },
  };
  return {
    isSupabaseConfigured: true,
    supabase: {
      from: (table: string) => makeQuery(table),
      rpc: () => Promise.resolve({ data: null, error: null }),
      auth: {
        getSession: () => Promise.resolve({ data: { session }, error: null }),
        getUser: () => Promise.resolve({ data: { user: session.user }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
      storage: { from: () => ({}) },
    },
  };
});

const expense = (id: string, day: string, amount: number) => ({
  id,
  user_id: USER_ID,
  account_id: 'acc-1',
  type: 'expense',
  direction: 'out',
  amount_centavos: amount,
  description: id,
  category: 'food',
  occurred_at: `${day}T12:00:00+08:00`,
  created_at: `${day}T12:00:00+08:00`,
  deleted_at: null,
});

describe('weekly budget in the app', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T10:00:00+08:00') });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 404 }))
    );
  });
  afterEach(() => vi.useRealTimers());

  it('counts only this week in the allowance and category limits', async () => {
    transactions = [
      expense('today', '2026-12-29', 12050),
      expense('last-sunday', '2026-12-27', 2000),
      expense('mid-december', '2026-12-15', 30000),
    ];
    const api = await import('../../../apps/web/src/api');
    await api.getSession();

    const health = await api.getFinancialHealth();
    expect(health.budgetSpentCentavos).toBe(12050);
    expect(health.budgetLeftCentavos).toBe(137950);
    const food = (await api.getCategoryLimits()).find((c) => c.key === 'food');
    expect(food?.spentCentavos).toBe(12050);
    // Older expenses stay in the list and in the account balance.
    expect(await api.getExpenses()).toHaveLength(3);
    expect(health.allAccountsTotalCentavos).toBe(1_000_000 - 44050);
  });

  it('starts the new week at zero on Monday without reloading', async () => {
    transactions = [expense('today', '2026-12-29', 12050)];
    const api = await import('../../../apps/web/src/api');
    await api.getSession();
    vi.setSystemTime(new Date('2027-01-04T00:05:00+08:00'));
    expect((await api.getFinancialHealth()).budgetSpentCentavos).toBe(0);
  });
});
