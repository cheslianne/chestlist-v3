/**
 * Regression: signing in bounced users back to the landing page.
 *
 * In production the diary is server-only (encrypted, read through /api/v1/notes after the
 * PIN unlock), so Postgres denies the browser direct access to `diary_entries`
 * (42501 "permission denied"). App startup still queried that table directly, treated the
 * error as fatal, and getSession() failed, which sends the user to the landing page.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const queriedTables: string[] = [];

function makeQuery(table: string) {
  queriedTables.push(table);
  const result =
    table === 'diary_entries'
      ? {
          data: null,
          error: { code: '42501', message: 'permission denied for table diary_entries' },
        }
      : { data: [], error: null };
  const single = { data: null, error: null };
  const builder: Record<string, unknown> = {};
  const chain = () => builder;
  for (const m of [
    'select',
    'insert',
    'update',
    'upsert',
    'delete',
    'eq',
    'neq',
    'is',
    'in',
    'gte',
    'lte',
    'gt',
    'lt',
    'order',
    'limit',
    'range',
    'match',
    'not',
    'or',
    'filter',
    'contains',
  ]) {
    builder[m] = chain;
  }
  builder.single = () => Promise.resolve(single);
  builder.maybeSingle = () => Promise.resolve(single);
  builder.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return builder;
}

vi.mock('../../../apps/web/src/lib/supabase', () => {
  const session = {
    access_token: 'token',
    user: {
      id: USER_ID,
      email: 'ches@example.com',
      user_metadata: { name: 'Ches' },
      app_metadata: {},
    },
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

describe('session startup with a server-only diary', () => {
  beforeEach(() => {
    queriedTables.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 }))
    );
  });

  it('signs the user in even though the browser cannot read diary_entries', async () => {
    const api = await import('../../../apps/web/src/api');
    const session = await api.getSession();
    expect(session.isAuthenticated).toBe(true);
    expect(session.user?.id).toBe(USER_ID);
  });

  it('never reads the server-only diary table directly from the browser', async () => {
    const api = await import('../../../apps/web/src/api');
    await api.getSession();
    expect(queriedTables).not.toContain('diary_entries');
  });
});
