import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryUsageStore } from '../../apps/api/src/services/usageStore';

describe('Integration: per-account daily AI limit (ADR-059)', () => {
  const config = loadServerConfig({
    NODE_ENV: 'test',
    DIARY_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
  });
  const { app } = createApp({
    config,
    enableRateLimits: false,
    enforceAiAuth: true,
    usageStore: new InMemoryUsageStore(),
    aiDailyLimit: 2,
    verifyToken: async (token) =>
      token === 'jwt-a'
        ? { id: 'user-a', email: 'a@example.com' }
        : token === 'jwt-b'
          ? { id: 'user-b', email: 'b@example.com' }
          : null,
  });

  const categorize = (token: string) =>
    request(app)
      .post('/api/categorize-expense')
      .set('Authorization', `Bearer ${token}`)
      .send({ description: 'Jollibee', categories: [{ key: 'food', label: 'Food' }] });

  it('counts by the signed-in account, not by device, and stops at the limit', async () => {
    expect((await categorize('jwt-a')).status).toBe(200);
    expect((await categorize('jwt-a')).status).toBe(200);
    const third = await categorize('jwt-a');
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('AI_DAILY_LIMIT');

    // Same machine, different account: untouched.
    expect((await categorize('jwt-b')).status).toBe(200);
  });

  it('does not count song searches, which never call the model', async () => {
    const res = await request(app)
      .get('/api/search-songs?q=leaves')
      .set('Authorization', 'Bearer jwt-b');
    expect(res.status).not.toBe(429);
  });

  it('still requires sign-in first', async () => {
    const res = await request(app)
      .post('/api/categorize-expense')
      .send({ description: 'Jollibee', categories: [{ key: 'food', label: 'Food' }] });
    expect(res.status).toBe(401);
  });
});
