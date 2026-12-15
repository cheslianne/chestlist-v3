import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryFinanceStore } from '../../apps/api/src/services/financeStore';

const USERS: Record<string, { id: string; email: string }> = {
  'token-user-a': { id: 'user-a', email: 'ches@example.com' },
  'token-user-b': { id: 'user-b', email: 'friend@example.com' },
};

function setupFinanceTestApp() {
  const config = loadServerConfig({ NODE_ENV: 'test' });
  const financeStore = new InMemoryFinanceStore();
  return createApp({
    config,
    financeStore,
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });
}

describe('Integration: Hono /api/v1/finances RPC, ACID Ledger, Transfers & Idempotency', () => {
  it('enforces JWT authentication and strict cross-user tenant isolation across all finance endpoints', async () => {
    const { honoApp, app } = setupFinanceTestApp();

    // Unauthenticated rejected via both native Hono request and HTTP Express bridge
    const unauthHono = await honoApp.request('/api/v1/finances/snapshot');
    expect(unauthHono.status).toBe(401);

    const unauthHttp = await request(app).get('/api/v1/finances/snapshot');
    expect(unauthHttp.status).toBe(401);

    // User A creates a wallet account
    const createAcc = await honoApp.request('/api/v1/finances/accounts', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-user-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'GCash Main',
        type: 'ewallet',
        openingBalanceCentavos: 250_000,
        last4: '4321',
      }),
    });
    expect(createAcc.status).toBe(201);
    const accBody = await createAcc.json();
    const accountId = accBody.data.id as string;

    // User B cannot see User A's account or adjust User A's balance
    const userBSnap = await honoApp.request('/api/v1/finances/snapshot', {
      headers: { Authorization: 'Bearer token-user-b' },
    });
    expect(userBSnap.status).toBe(200);
    const snapB = await userBSnap.json();
    expect(snapB.data.accounts).toHaveLength(0);

    const crossAdjust = await honoApp.request(`/api/v1/finances/accounts/${accountId}/balance`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-user-b',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ targetBalanceCentavos: 999_900 }),
    });
    expect(crossAdjust.status).toBe(404);
  });

  it('rejects floating-point PHP amounts and oversized account digits via Zod validation', async () => {
    const { honoApp } = setupFinanceTestApp();

    const floatTx = await honoApp.request('/api/v1/finances/transactions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-user-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'expense',
        direction: 'outflow',
        amountCentavos: 125.5,
        description: 'Coffee',
        category: 'food',
      }),
    });
    expect(floatTx.status).toBe(400);

    const fullCardDigits = await honoApp.request('/api/v1/finances/accounts', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-user-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'BPI',
        type: 'bank',
        openingBalanceCentavos: 100_000,
        last4: '12345678',
      }),
    });
    expect(fullCardDigits.status).toBe(400);
  });

  it('reconciles cross-account savings transfers on both source & destination and honors idempotent retries', async () => {
    const { app } = setupFinanceTestApp();

    const walletRes = await request(app)
      .post('/api/v1/finances/accounts')
      .set('Authorization', 'Bearer token-user-a')
      .send({ name: 'GCash', type: 'ewallet', openingBalanceCentavos: 300_000 });
    const savingsRes = await request(app)
      .post('/api/v1/finances/accounts')
      .set('Authorization', 'Bearer token-user-a')
      .send({ name: 'Alkansya', type: 'cash_stash', openingBalanceCentavos: 100_000 });

    const gcashId = walletRes.body.data.id as string;
    const alkansyaId = savingsRes.body.data.id as string;

    const goalRes = await request(app)
      .post('/api/v1/finances/goals')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        title: 'Emergency Fund',
        targetCentavos: 200_000,
        deadline: '2027-06-01',
        backingAccount: 'Alkansya',
      });
    expect(goalRes.status).toBe(201);
    const goalId = goalRes.body.data.id as string;

    // Cross-account deposit: moves ₱1,000 from GCash -> Alkansya
    const dep1 = await request(app)
      .post(`/api/v1/finances/goals/${goalId}/deposits`)
      .set('Authorization', 'Bearer token-user-a')
      .set('Idempotency-Key', 'idem-goal-dep-1')
      .send({
        amountCentavos: 100_000,
        date: '2026-12-14',
        fromAccountName: 'GCash',
        fromAccountId: gcashId,
        backingAccountId: alkansyaId,
      });
    expect(dep1.status).toBe(201);
    expect(dep1.body.data.transactionId).toBeTruthy();
    expect(dep1.body.data.totalSavedCentavos).toBe(100_000);
    expect(dep1.body.data.goalCompleted).toBe(false);

    // Retry with identical Idempotency-Key returns prior deposit without double-charging
    const dep1Retry = await request(app)
      .post(`/api/v1/finances/goals/${goalId}/deposits`)
      .set('Authorization', 'Bearer token-user-a')
      .set('Idempotency-Key', 'idem-goal-dep-1')
      .send({
        amountCentavos: 100_000,
        date: '2026-12-14',
        fromAccountName: 'GCash',
        fromAccountId: gcashId,
        backingAccountId: alkansyaId,
      });
    expect(dep1Retry.status).toBe(201);
    expect(dep1Retry.body.data.depositId).toBe(dep1.body.data.depositId);
    expect(dep1Retry.body.data.totalSavedCentavos).toBe(100_000);

    // Same-account deposit completes the goal WITHOUT moving money out of Alkansya
    const dep2 = await request(app)
      .post(`/api/v1/finances/goals/${goalId}/deposits`)
      .set('Authorization', 'Bearer token-user-a')
      .set('Idempotency-Key', 'idem-goal-dep-2')
      .send({
        amountCentavos: 100_000,
        date: '2026-12-15',
        fromAccountName: 'Alkansya',
        fromAccountId: alkansyaId,
        backingAccountId: alkansyaId,
      });
    expect(dep2.status).toBe(201);
    expect(dep2.body.data.transactionId).toBeNull();
    expect(dep2.body.data.totalSavedCentavos).toBe(200_000);
    expect(dep2.body.data.goalCompleted).toBe(true);

    // Verify reconciled balances: GCash = 300k - 100k = 200k; Alkansya = 100k + 100k = 200k; Total = 400k
    const snap = await request(app)
      .get('/api/v1/finances/snapshot')
      .set('Authorization', 'Bearer token-user-a');
    expect(snap.status).toBe(200);
    const gcash = snap.body.data.accounts.find((a: { id: string }) => a.id === gcashId);
    const alkansya = snap.body.data.accounts.find((a: { id: string }) => a.id === alkansyaId);
    expect(gcash.balanceCentavos).toBe(200_000);
    expect(alkansya.balanceCentavos).toBe(200_000);
    expect(snap.body.data.totalBalanceCentavos).toBe(400_000);
  });

  it('enforces R-17 overpayment guard, auditable balance adjustments, and idempotent debt settlement', async () => {
    const { honoApp } = setupFinanceTestApp();
    const headers = {
      Authorization: 'Bearer token-user-a',
      'Content-Type': 'application/json',
    };

    const accRes = await honoApp.request('/api/v1/finances/accounts', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Maya', type: 'ewallet', openingBalanceCentavos: 500_000 }),
    });
    const mayaId = (await accRes.json()).data.id as string;

    const debtRes = await honoApp.request('/api/v1/finances/debts', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: 'SPayLater',
        creditor: 'Shopee',
        type: 'paylater',
        totalCentavos: 150_000,
        dueDate: '2026-12-20',
      }),
    });
    const debtId = (await debtRes.json()).data.id as string;

    // Attempt overpayment -> 422 OVERPAYMENT_NOT_ALLOWED (R-17)
    const overpay = await honoApp.request(`/api/v1/finances/debts/${debtId}/payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ amountCentavos: 200_000, channel: 'Maya', accountId: mayaId }),
    });
    expect(overpay.status).toBe(422);
    expect((await overpay.json()).error.code).toBe('OVERPAYMENT_NOT_ALLOWED');

    // Full settlement with Idempotency-Key
    const settle = await honoApp.request(`/api/v1/finances/debts/${debtId}/payments`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': 'idem-debt-settle-1' },
      body: JSON.stringify({
        amountCentavos: 150_000,
        date: '2026-12-15',
        time: '14:30',
        channel: 'Maya',
        paidFromAccount: 'Maya',
        accountId: mayaId,
      }),
    });
    expect(settle.status).toBe(201);
    const settleBody = await settle.json();
    expect(settleBody.data.remainingCentavos).toBe(0);
    expect(settleBody.data.debtSettled).toBe(true);
    expect(settleBody.data.transactionId).toBeTruthy();

    // Replaying the same Idempotency-Key returns the original settlement cleanly (no false 422)
    const settleRetry = await honoApp.request(`/api/v1/finances/debts/${debtId}/payments`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': 'idem-debt-settle-1' },
      body: JSON.stringify({
        amountCentavos: 150_000,
        date: '2026-12-15',
        time: '14:30',
        channel: 'Maya',
        paidFromAccount: 'Maya',
        accountId: mayaId,
      }),
    });
    expect(settleRetry.status).toBe(201);
    expect((await settleRetry.json()).data.paymentId).toBe(settleBody.data.paymentId);

    // Auditable balance adjustment from 350k -> 360k records +10k adjustment delta
    const adj = await honoApp.request(`/api/v1/finances/accounts/${mayaId}/balance`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ targetBalanceCentavos: 360_000, confirmedDate: '2026-12-15' }),
    });
    expect(adj.status).toBe(200);
    const adjBody = await adj.json();
    expect(adjBody.data.previousBalanceCentavos).toBe(350_000);
    expect(adjBody.data.deltaCentavos).toBe(10_000);
    expect(adjBody.data.adjustmentTransactionId).toBeTruthy();
  });

  it('serves interactive Scalar OpenAPI documentation at /api/docs and enforces 64KB JSON bodyLimit on Hono routes', async () => {
    const { app, honoApp } = setupFinanceTestApp();
    const res = await request(app).get('/api/docs');
    expect(res.status).toBe(200);
    expect(res.text).toContain('/api/openapi.json');
    expect(res.text).toContain('@scalar/api-reference');

    const oversizedPayload = JSON.stringify({
      name: 'Oversized',
      type: 'ewallet',
      nickname: 'x'.repeat(70 * 1024),
    });
    const tooBig = await honoApp.request('/api/v1/finances/accounts', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-user-a',
        'Content-Type': 'application/json',
      },
      body: oversizedPayload,
    });
    expect(tooBig.status).toBe(413);
    expect((await tooBig.json()).error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('supports 0 weekly budget cap, trailing slashes, single JWT verification on compass and extras, empty JSON patches, and JSON envelopes on malformed JSON', async () => {
    let verifyCount = 0;
    const { app } = createApp({
      config: loadServerConfig({ NODE_ENV: 'test' }),
      financeStore: new InMemoryFinanceStore(),
      enableRateLimits: false,
      verifyToken: async (token) => {
        verifyCount += 1;
        if (token === 'token-user-a') return { id: 'user-a', email: 'a@chestlist.test' };
        return null;
      },
    });
    const auth = { Authorization: 'Bearer token-user-a' };

    // 1. Removing the weekly budget cap (0 centavos) succeeds
    const removeCap = await request(app)
      .put('/api/v1/finances/budget')
      .set(auth)
      .send({ weeklyBudgetCentavos: 0 });
    expect(removeCap.status).toBe(200);
    expect(removeCap.body.data.weeklyBudgetCentavos).toBe(0);

    // 2. Trailing-slash URLs match migrated routes
    const withSlash = await request(app).get('/api/v1/checkins/day/').set(auth);
    expect(withSlash.status).toBe(200);

    // 3. Compass and Extras base paths verify bearer token exactly once (no overlapping auth middleware)
    verifyCount = 0;
    const compassRes = await request(app).get('/api/v1/compass/items').set(auth);
    expect(compassRes.status).toBe(200);
    expect(verifyCount).toBe(1);

    verifyCount = 0;
    const achievementsRes = await request(app).get('/api/v1/achievements').set(auth);
    expect(achievementsRes.status).toBe(200);
    expect(verifyCount).toBe(1);

    verifyCount = 0;
    const cravingsRes = await request(app).get('/api/v1/cravings').set(auth);
    expect(cravingsRes.status).toBe(200);
    expect(verifyCount).toBe(1);

    expect((await request(app).get('/api/v1/achievements')).status).toBe(401);
    expect((await request(app).get('/api/v1/cravings')).status).toBe(401);

    // 4. Zero-byte JSON body on optional PATCH reaches schema as {}
    const emptyPatch = await request(app)
      .patch('/api/v1/companion/profile')
      .set(auth)
      .set('Content-Type', 'application/json')
      .send('');
    expect(emptyPatch.status).toBe(200);

    // 5. Malformed JSON returns structured 400 JSON error envelope
    const malformed = await request(app)
      .put('/api/v1/checkins/day')
      .set(auth)
      .set('Content-Type', 'application/json')
      .send('{broken');
    expect(malformed.status).toBe(400);
    expect(malformed.body).toMatchObject({
      data: null,
      error: { code: 'INVALID_JSON' },
    });
  });
});
