import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/app';
import { loadServerConfig } from '../../server/config';

describe('Integration: Security Headers, Health, JWT & AI Input Validation', () => {
  const config = loadServerConfig({
    NODE_ENV: 'test',
    DIARY_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
  });

  const { app } = createApp({
    config,
    enableRateLimits: false,
    enforceAiAuth: true,
    verifyToken: async (token) =>
      token === 'valid-jwt' ? { id: 'user-1', email: 'test@example.com' } : null,
  });

  it('returns health status with Helmet security headers and no x-powered-by', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('enforces JWT authentication on AI routes when enabled', async () => {
    const res = await request(app).post('/api/categorize-expense').send({
      description: 'Jollibee Chickenjoy',
      categories: [{ key: 'food', label: 'Food' }],
    });
    expect(res.status).toBe(401);
  });

  it('rejects invalid payloads via Zod validation with 400', async () => {
    const res = await request(app)
      .post('/api/categorize-expense')
      .set('Authorization', 'Bearer valid-jwt')
      .send({ description: '', categories: [] });
    expect(res.status).toBe(400);

    const noteRes = await request(app)
      .post('/api/analyze-note')
      .set('Authorization', 'Bearer valid-jwt')
      .send({ content: '   ' });
    expect(noteRes.status).toBe(400);
  });
});
