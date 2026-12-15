import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';

describe('Integration: Hono Native Security, CORS & Rate-Limit Parity (Phase 2C)', () => {
  it('applies production CSP, HSTS, COOP, and strict CORS allowlist while preserving Scalar /api/docs CSP', async () => {
    const prodConfig = {
      ...loadServerConfig(),
      nodeEnv: 'production' as const,
      isProd: true,
      allowedOrigins: ['https://chestlist.onrender.com'],
    };
    const { app } = createApp({
      config: prodConfig,
      enableRateLimits: false,
      checkDatabase: async () => true,
    });

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.headers['x-powered-by']).toBeUndefined();
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-frame-options']).toBe('DENY');
    expect(health.headers['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
    expect(health.headers['strict-transport-security']).toContain('max-age=31536000');
    expect(health.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(health.headers['content-security-policy']).toContain('https://sdk.scdn.co');

    // Scalar docs gets its dedicated CSP override allowing cdn.jsdelivr.net
    const docs = await request(app).get('/api/docs');
    expect(docs.status).toBe(200);
    expect(docs.headers['content-security-policy']).toContain('https://cdn.jsdelivr.net');

    // Disallowed Origin is blocked with 403 CORS_FORBIDDEN JSON envelope
    const blockedCors = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(blockedCors.status).toBe(403);
    expect(blockedCors.body).toMatchObject({
      data: null,
      error: { code: 'CORS_FORBIDDEN' },
    });

    // Allowed Origin succeeds and receives credentials + preflight 204
    const preflight = await request(app)
      .options('/api/v1/finances/snapshot')
      .set('Origin', 'https://chestlist.onrender.com');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://chestlist.onrender.com');
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');
  });

  it('enforces AI rate limit with draft-7 RateLimit headers and resists X-Forwarded-For left-spoofing', async () => {
    const { app } = createApp({
      config: { ...loadServerConfig(), isProd: true, nodeEnv: 'production' },
      enableRateLimits: true,
      enforceAiAuth: false,
    });

    // Hit /api/v1/ai/search-songs 20 times with varying spoofed left XFF prefixes but same Render proxy rightmost IP
    for (let i = 0; i < 20; i++) {
      const res = await request(app)
        .get('/api/v1/ai/search-songs')
        .set('X-Forwarded-For', `198.51.100.${i}, 203.0.113.42`);
      expect(res.status).toBe(200);
      expect(res.headers['ratelimit']).toBeDefined();
      expect(res.headers['ratelimit-policy']).toBeDefined();
    }

    // 21st request from the same rightmost client IP must be rejected with 429 AI_RATE_LIMITED
    const blocked = await request(app)
      .get('/api/v1/ai/search-songs')
      .set('X-Forwarded-For', '198.51.100.250, 203.0.113.42');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.body).toMatchObject({
      data: null,
      error: { code: 'AI_RATE_LIMITED' },
    });
  });
});
