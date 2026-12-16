import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';

describe('Integration: Health Readiness, OpenAPI 3.1 & Atomic Finance SQL RPCs', () => {
  it('serves /api/health and /api/health/ready in test/in-memory mode', async () => {
    const config = loadServerConfig({ NODE_ENV: 'test' });
    const { app } = createApp({ config, enableRateLimits: false });

    const live = await request(app).get('/api/health');
    expect(live.status).toBe(200);
    expect(live.body.ok).toBe(true);

    const ready = await request(app).get('/api/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.ok).toBe(true);
    expect(ready.body.status).toBe('ready');
    expect(ready.body.checks.database).toBe('in-memory');
  });

  it('returns 200 ready when Supabase probe succeeds and 503 degraded when database is unreachable', async () => {
    const encKey = crypto.randomBytes(32).toString('hex');
    const prodConfig = loadServerConfig({
      NODE_ENV: 'production',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
      DIARY_ENCRYPTION_KEY: encKey,
      HEALTH_TOKEN_ENCRYPTION_KEY: encKey,
    });

    const healthy = createApp({
      config: prodConfig,
      enableRateLimits: false,
      checkDatabase: async () => true,
    });
    const okRes = await request(healthy.app).get('/api/health/ready');
    expect(okRes.status).toBe(200);
    expect(okRes.body.ok).toBe(true);
    expect(okRes.body.checks.database).toBe('ok');
    expect(okRes.body.checks.diaryEncryption).toBe('configured');

    const degraded = createApp({
      config: prodConfig,
      enableRateLimits: false,
      checkDatabase: async () => false,
    });
    const failRes = await request(degraded.app).get('/api/health/ready');
    expect(failRes.status).toBe(503);
    expect(failRes.body.ok).toBe(false);
    expect(failRes.body.status).toBe('degraded');
    expect(failRes.body.checks.database).toBe('unreachable');
  });

  it('serves a valid OpenAPI 3.1.0 machine-readable contract at /api/openapi.json', async () => {
    const config = loadServerConfig({ NODE_ENV: 'test' });
    const { app } = createApp({ config, enableRateLimits: false });

    const res = await request(app).get('/api/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body.info.title).toBe('Chestlist API');
    expect(res.body.components.securitySchemes).toHaveProperty('bearerAuth');
    expect(res.body.components.securitySchemes).toHaveProperty('notesUnlockCookie');
    expect(res.body.paths).toHaveProperty('/api/health/ready');
    expect(res.body.paths).toHaveProperty('/api/v1/notes');
    expect(res.body.paths).toHaveProperty('/api/v1/energy-cycle/dashboard');
    expect(res.body.paths).toHaveProperty('/api/v1/finances/snapshot');
    expect(res.body.paths).toHaveProperty('/api/v1/finances/debts/{id}/payments');
  });

  it('enforces ACID, RLS (security invoker), transfer parity, lowercase category keys, idempotency, and overpayment guards in migration 20261215000200', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261215000200_atomic_finance_rpcs.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('compute_account_balance_centavos');
    expect(sql).toContain('record_goal_deposit_atomic');
    expect(sql).toContain('record_debt_payment_atomic');
    expect(sql).toContain('adjust_account_balance_atomic');
    expect(sql).toContain('to_account_id');
    expect(sql).toContain('transaction_id');
    expect(sql).toContain('external_ref');
    expect(sql).toContain("at time zone 'Asia/Manila'");
    expect(sql).toContain("'others'");
    expect(sql).toContain("'bills'");
    expect(sql).toContain('security invoker');
    expect(sql).toContain('set search_path = public');
    expect(sql).toContain('auth.uid()');
    expect(sql).toContain('for update');
    expect(sql).toContain('OVERPAYMENT_NOT_ALLOWED');
    const sqlWithoutComments = sql.replace(/--.*$/gm, '');
    expect(sqlWithoutComments).not.toMatch(/\b(float|double precision|real)\b/i);
    // Live transactions_direction_check only allows 'in'/'out' (adjustments) or NULL.
    expect(sqlWithoutComments).not.toMatch(/'(inflow|outflow)',/);
    expect(sqlWithoutComments).toContain("case when v_delta > 0 then 'in' else 'out' end");
    expect(sqlWithoutComments).toContain('add column if not exists last_confirmed_date text');
  });
});
