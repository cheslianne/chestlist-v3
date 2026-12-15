import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { PassThrough } from 'node:stream';
import { Hono } from 'hono';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import {
  createWindowLimiter,
  extractClientIp,
  isTrustedProxyPeer,
  normalizeRateLimitIpKey,
} from '../../apps/api/src/hono/rateLimit';
import {
  createHttpRequestHandler,
  parseIncomingRequestUrl,
  serveStaticFile,
} from '../../apps/api/src/httpListener';

describe('Integration: Hono Native Security, CORS & Rate-Limit Parity (Phase 2C)', () => {
  it('applies production CSP, HSTS, COOP, and strict CORS allowlist while preserving Scalar /api/docs CSP', async () => {
    const prodConfig = {
      ...loadServerConfig({ NODE_ENV: 'test' }),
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

  it('enforces AI rate limit behind trusted Render proxy and resists X-Forwarded-For left-spoofing', async () => {
    const { app } = createApp({
      config: {
        ...loadServerConfig({ NODE_ENV: 'test' }),
        isProd: true,
        trustProxy: true,
        nodeEnv: 'production',
      },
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

  it('ignores X-Forwarded-For and X-Real-IP on direct untrusted connections', async () => {
    const { app } = createApp({
      config: {
        ...loadServerConfig({ NODE_ENV: 'test' }),
        isProd: true,
        trustProxy: false,
        nodeEnv: 'production',
      },
      enableRateLimits: true,
      enforceAiAuth: false,
    });

    // Rotating forged X-Forwarded-For and X-Real-IP headers must NOT create fresh buckets on direct connections
    for (let i = 0; i < 20; i++) {
      const res = await request(app)
        .get('/api/v1/ai/search-songs')
        .set('X-Forwarded-For', `203.0.113.${i + 1}`)
        .set('X-Real-IP', `198.51.100.${i + 1}`);
      expect(res.status).toBe(200);
    }

    const blocked = await request(app)
      .get('/api/v1/ai/search-songs')
      .set('X-Forwarded-For', '203.0.113.200')
      .set('X-Real-IP', '198.51.100.200');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('AI_RATE_LIMITED');
  });

  it('groups IPv6 addresses by /56 subnet, unwraps IPv4-mapped IPv6, and checks trusted proxy peers', async () => {
    expect(normalizeRateLimitIpKey('2001:db8:abcd:1234::1')).toBe('v6:2001:0db8:abcd:1200::/56');
    expect(normalizeRateLimitIpKey('2001:db8:abcd:12ff:ffff::99')).toBe(
      'v6:2001:0db8:abcd:1200::/56'
    );
    expect(normalizeRateLimitIpKey('2001:db8:abcd:1300::1')).toBe('v6:2001:0db8:abcd:1300::/56');
    expect(normalizeRateLimitIpKey('::ffff:198.51.100.7')).toBe('198.51.100.7');
    expect(isTrustedProxyPeer('127.0.0.1')).toBe(true);
    expect(isTrustedProxyPeer('100.64.12.5')).toBe(true);
    expect(isTrustedProxyPeer('10.0.0.4')).toBe(true);
    expect(isTrustedProxyPeer('203.0.113.50')).toBe(false);

    // Even when trustProxy is true, a public non-proxy socket peer cannot spoof X-Forwarded-For
    const miniApp = new Hono();
    miniApp.get('/ip', (c) => c.text(extractClientIp(c, true)));

    const publicPeerRes = await miniApp.request(
      '/ip',
      {
        headers: {
          'X-Forwarded-For': '198.51.100.9',
          'X-Real-IP': '198.51.100.10',
        },
      },
      { incoming: { socket: { remoteAddress: '203.0.113.50' } } }
    );
    expect(await publicPeerRes.text()).toBe('203.0.113.50');

    // Trusted Render proxy peer using IPv6 clients in the same /56 share one bucket
    const { app } = createApp({
      config: {
        ...loadServerConfig({ NODE_ENV: 'test' }),
        isProd: true,
        trustProxy: true,
        nodeEnv: 'production',
      },
      enableRateLimits: true,
      enforceAiAuth: false,
    });

    for (let i = 0; i < 20; i++) {
      const res = await request(app)
        .get('/api/v1/ai/search-songs')
        .set('X-Forwarded-For', `2001:db8:abcd:12${i.toString(16).padStart(2, '0')}::${i + 1}`);
      expect(res.status).toBe(200);
    }

    const ipv6Blocked = await request(app)
      .get('/api/v1/ai/search-songs')
      .set('X-Forwarded-For', '2001:db8:abcd:12ff:beef::42');
    expect(ipv6Blocked.status).toBe(429);
    expect(ipv6Blocked.body.error.code).toBe('AI_RATE_LIMITED');
  });

  it('preserves active client quota counters when tracked buckets reach capacity', async () => {
    const limiter = createWindowLimiter({
      enabled: true,
      trustProxy: true,
      windowMs: 60_000,
      limit: 1,
      maxTrackedKeys: 2,
      code: 'RATE_LIMITED',
      message: 'Too many requests',
    });

    const app = new Hono();
    app.use('*', limiter);
    app.get('/ping', (c) => c.json({ ok: true }));

    // Fill both tracked slots: client A uses its 1 request, client B uses its 1 request
    expect(
      (await app.request('/ping', { headers: { 'X-Forwarded-For': '198.51.100.1' } })).status
    ).toBe(200);
    expect(
      (await app.request('/ping', { headers: { 'X-Forwarded-For': '198.51.100.2' } })).status
    ).toBe(200);

    // Flood with new distinct keys that must spill into the bounded overflow bucket
    const overflow1 = await app.request('/ping', {
      headers: { 'X-Forwarded-For': '198.51.100.3' },
    });
    expect(overflow1.status).toBe(200);
    const overflow2 = await app.request('/ping', {
      headers: { 'X-Forwarded-For': '198.51.100.4' },
    });
    expect(overflow2.status).toBe(429);

    // Client A's active bucket MUST still be tracked and return 429 (not evicted back to count 1)
    const clientAAgain = await app.request('/ping', {
      headers: { 'X-Forwarded-For': '198.51.100.1' },
    });
    expect(clientAAgain.status).toBe(429);
  });

  it('rejects malformed JSON on optional-body routes with 400 INVALID_JSON instead of coercing to defaults', async () => {
    const { app } = createApp({
      config: loadServerConfig({ NODE_ENV: 'test' }),
      enableRateLimits: false,
      enforceAiAuth: false,
      verifyToken: async (token) =>
        token === 'valid-token' ? { id: 'user-a', email: 'a@chestlist.test' } : null,
    });
    const auth = { Authorization: 'Bearer valid-token' };

    const badReset = await request(app)
      .post('/api/v1/reviews/sunday-reset/complete')
      .set(auth)
      .set('Content-Type', 'application/json')
      .send('{');
    expect(badReset.status).toBe(400);
    expect(badReset.body.error.code).toBe('INVALID_JSON');

    const badBookshelf = await request(app)
      .put('/api/v1/bookshelf/books/2026/12')
      .set(auth)
      .set('Content-Type', 'application/json')
      .send('{"title":');
    expect(badBookshelf.status).toBe(400);
    expect(badBookshelf.body.error.code).toBe('INVALID_JSON');

    const badSongs = await request(app)
      .post('/api/v1/ai/recommend-songs')
      .set('Content-Type', 'application/json')
      .send('{bad');
    expect(badSongs.status).toBe(400);
    expect(badSongs.body.error.code).toBe('INVALID_JSON');

    // Blank body still works cleanly on optional-body routes
    const okEmptyReset = await request(app)
      .post('/api/v1/reviews/sunday-reset/complete')
      .set(auth)
      .send('');
    expect(okEmptyReset.status).toBe(200);
  });

  it('rejects invalid Host headers cleanly at the Node HTTP listener and destroys static responses on mid-stream read errors', async () => {
    expect(parseIncomingRequestUrl({ url: '/api/health', headers: { host: 'bad host:99999' } })).toBeNull();
    expect(parseIncomingRequestUrl({ url: '/api/health', headers: { host: 'evil.com/path' } })).toBeNull();
    expect(parseIncomingRequestUrl({ url: '//evil.com/api/health', headers: { host: 'localhost:3000' } })).toBeNull();
    expect(
      parseIncomingRequestUrl({ url: '/api/health?x=1', headers: { host: 'chestlist.onrender.com' } })?.pathname
    ).toBe('/api/health');

    const config = loadServerConfig({ NODE_ENV: 'test' });
    const { app: honoListener, honoApp } = createApp({ config, enableRateLimits: false });
    const handler = createHttpRequestHandler({ honoListener, honoApp, config });

    let capturedStatus = 0;
    let capturedBody = '';
    const mockRes = {
      headersSent: false,
      destroyed: false,
      statusCode: 200,
      setHeader: () => mockRes,
      end: (chunk?: string) => {
        capturedStatus = mockRes.statusCode;
        capturedBody = chunk ? String(chunk) : '';
      },
      destroy: () => {
        mockRes.destroyed = true;
      },
    } as unknown as ServerResponse;

    // Must not throw synchronously on malformed Host header
    expect(() =>
      handler(
        {
          url: '/api/health',
          method: 'GET',
          headers: { host: 'invalid host:99999' },
        } as IncomingMessage,
        mockRes
      )
    ).not.toThrow();
    expect(capturedStatus).toBe(400);
    expect(JSON.parse(capturedBody)).toMatchObject({
      data: null,
      error: { code: 'INVALID_REQUEST' },
    });

    // Mid-stream static file read failure after headers are sent must destroy the response
    const source = new PassThrough();
    let resDestroyed = false;
    const rawStreamRes = Object.assign(new EventEmitter(), {
      headersSent: false,
      destroyed: false,
      writableEnded: false,
      statusCode: 200,
      setHeader: () => rawStreamRes,
      write: () => {
        rawStreamRes.headersSent = true;
        return true;
      },
      end: () => {
        rawStreamRes.writableEnded = true;
      },
      destroy: () => {
        resDestroyed = true;
        rawStreamRes.destroyed = true;
      },
    });

    serveStaticFile(
      { method: 'GET' },
      rawStreamRes as unknown as ServerResponse,
      '/tmp/app.js',
      config,
      () => source
    );
    source.write(Buffer.from('console.log(1);'));
    source.emit('error', new Error('EIO'));

    expect(rawStreamRes.headersSent).toBe(true);
    expect(resDestroyed).toBe(true);
  });
});
