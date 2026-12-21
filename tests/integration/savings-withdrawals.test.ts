import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryFinanceStore } from '../../apps/api/src/services/financeStore';

const USERS: Record<string, { id: string; email: string }> = {
  'token-user-a': { id: 'user-a', email: 'ches@example.com' },
  'token-user-b': { id: 'user-b', email: 'friend@example.com' },
};

function setup() {
  return createApp({
    config: loadServerConfig({ NODE_ENV: 'test' }),
    financeStore: new InMemoryFinanceStore(),
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });
}

async function goalWithSavings(app: ReturnType<typeof setup>['app']) {
  const gcash = await request(app)
    .post('/api/v1/finances/accounts')
    .set('Authorization', 'Bearer token-user-a')
    .send({ name: 'GCash', type: 'ewallet', openingBalanceCentavos: 100_000 });
  const alkansya = await request(app)
    .post('/api/v1/finances/accounts')
    .set('Authorization', 'Bearer token-user-a')
    .send({ name: 'Alkansya', type: 'cash_stash', openingBalanceCentavos: 0 });
  const goal = await request(app)
    .post('/api/v1/finances/goals')
    .set('Authorization', 'Bearer token-user-a')
    .send({
      title: 'ELYU',
      targetCentavos: 100_000,
      deadline: '2027-06-01',
      backingAccount: 'Alkansya',
    });
  const gcashId = gcash.body.data.id as string;
  const alkansyaId = alkansya.body.data.id as string;
  const goalId = goal.body.data.id as string;
  const dep = await request(app)
    .post(`/api/v1/finances/goals/${goalId}/deposits`)
    .set('Authorization', 'Bearer token-user-a')
    .send({
      amountCentavos: 100_000,
      date: '2026-12-20',
      fromAccountName: 'GCash',
      fromAccountId: gcashId,
      backingAccountId: alkansyaId,
    });
  expect(dep.body.data.goalCompleted).toBe(true);
  return { gcashId, alkansyaId, goalId };
}

describe('Integration: savings withdrawals (ADR-062)', () => {
  it('takes money out of a goal, moves it to the chosen account, reopens the goal and replays safely', async () => {
    const { app } = setup();
    const { gcashId, alkansyaId, goalId } = await goalWithSavings(app);

    const w = await request(app)
      .post(`/api/v1/finances/goals/${goalId}/withdrawals`)
      .set('Authorization', 'Bearer token-user-a')
      .set('Idempotency-Key', 'idem-withdraw-1')
      .send({
        amountCentavos: 30_000,
        date: '2026-12-21',
        toAccountName: 'GCash',
        toAccountId: gcashId,
        backingAccountId: alkansyaId,
      });
    expect(w.status).toBe(201);
    expect(w.body.data.transactionId).toBeTruthy();
    expect(w.body.data.totalSavedCentavos).toBe(70_000);
    expect(w.body.data.goalCompleted).toBe(false);

    const retry = await request(app)
      .post(`/api/v1/finances/goals/${goalId}/withdrawals`)
      .set('Authorization', 'Bearer token-user-a')
      .set('Idempotency-Key', 'idem-withdraw-1')
      .send({ amountCentavos: 30_000, toAccountId: gcashId, backingAccountId: alkansyaId });
    expect(retry.body.data.withdrawalId).toBe(w.body.data.withdrawalId);
    expect(retry.body.data.totalSavedCentavos).toBe(70_000);

    const snap = await request(app)
      .get('/api/v1/finances/snapshot')
      .set('Authorization', 'Bearer token-user-a');
    const goal = snap.body.data.goals.find((g: { id: string }) => g.id === goalId);
    expect(goal.savedCentavos).toBe(70_000);
    expect(goal.isCompleted).toBe(false);
    const byId = (id: string) => snap.body.data.accounts.find((a: { id: string }) => a.id === id);
    expect(byId(gcashId).balanceCentavos).toBe(30_000);
    expect(byId(alkansyaId).balanceCentavos).toBe(70_000);
  });

  it('refuses more than the goal has saved, zero amounts and other users', async () => {
    const { app } = setup();
    const { goalId } = await goalWithSavings(app);

    const tooMuch = await request(app)
      .post(`/api/v1/finances/goals/${goalId}/withdrawals`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ amountCentavos: 100_001 });
    expect(tooMuch.status).toBe(422);
    expect(tooMuch.body.error.code).toBe('INSUFFICIENT_SAVINGS');

    const zero = await request(app)
      .post(`/api/v1/finances/goals/${goalId}/withdrawals`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ amountCentavos: 0 });
    expect(zero.status).toBe(400);

    const other = await request(app)
      .post(`/api/v1/finances/goals/${goalId}/withdrawals`)
      .set('Authorization', 'Bearer token-user-b')
      .send({ amountCentavos: 1_000 });
    expect(other.status).toBe(404);
  });

  it('ships a migration that keeps amounts positive, checks the balance and subtracts withdrawals from deposit totals', () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261222000100_goal_withdrawals.sql'),
      'utf8'
    );
    expect(sql).toContain("check (kind in ('deposit', 'withdrawal'))");
    expect(sql).toContain('record_goal_withdrawal_atomic');
    expect(sql).toContain('INSUFFICIENT_SAVINGS');
    expect(sql).toContain('security invoker');
    expect(sql).toContain('set search_path = public');
    expect(sql).toContain('for update');
    expect(sql).not.toContain('coalesce(sum(d.amount_centavos), 0)');
    expect(sql).toContain('revoke execute on function public.record_goal_withdrawal_atomic');
    const code = sql.replace(/--.*$/gm, '');
    expect(code).not.toMatch(/'(inflow|outflow)',/);
    expect(code).not.toMatch(/\b(float|double precision|real)\b/i);
  });
});
