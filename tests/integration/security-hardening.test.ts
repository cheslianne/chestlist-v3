import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/app';
import { loadServerConfig } from '../../server/config';

const CLIENT_ID = 'abcdef0123456789abcdef0123456789';
const HANDOFF = 'attackerChosenHandoff123';

function startUrl(returnOrigin: string) {
  return `/api/spotify/start?clientId=${CLIENT_ID}&returnOrigin=${encodeURIComponent(
    returnOrigin
  )}&handoffId=${HANDOFF}`;
}

describe('Integration: security hardening', () => {
  const prodLike = loadServerConfig({
    NODE_ENV: 'test',
    APP_URL: 'https://chestlist.example',
    ALLOWED_ORIGINS: 'https://chestlist.example',
  });
  const { app } = createApp({ config: prodLike, enableRateLimits: false });

  it('rejects Spotify sign-in started from a cross-site link (handoff hijack)', async () => {
    const res = await request(app)
      .get(startUrl('https://chestlist.example'))
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Referer', 'https://evil.example/');
    expect(res.status).toBe(403);

    const noReferer = await request(app)
      .get(startUrl('https://chestlist.example'))
      .set('Sec-Fetch-Site', 'cross-site');
    expect(noReferer.status).toBe(403);
  });

  it('allows Spotify sign-in started from the Chestlist tab', async () => {
    const sameOrigin = await request(app)
      .get(startUrl('https://chestlist.example'))
      .set('Sec-Fetch-Site', 'same-origin');
    expect(sameOrigin.status).toBe(302);
    expect(sameOrigin.headers.location).toContain('https://accounts.spotify.com/authorize');

    // Browsers without Sec-Fetch-Site fall back to the Referer origin
    const viaReferer = await request(app)
      .get(startUrl('https://chestlist.example'))
      .set('Referer', 'https://chestlist.example/diary');
    expect(viaReferer.status).toBe(302);
  });

  it('sends a referrer policy that keeps the origin for the Spotify check', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });

  it('rejects placeholder encryption keys in production', () => {
    const base = {
      NODE_ENV: 'production',
      SUPABASE_URL: 'https://x.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role',
    };
    expect(() => loadServerConfig({ ...base, DIARY_ENCRYPTION_KEY: '0'.repeat(64) })).toThrow(
      /placeholder/
    );
    expect(() =>
      loadServerConfig({ ...base, DIARY_ENCRYPTION_KEY: 'ab'.repeat(32) })
    ).not.toThrow();
  });

  it('trusts one proxy hop in production by default and honours TRUST_PROXY', () => {
    const base = {
      NODE_ENV: 'production',
      SUPABASE_URL: 'https://x.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role',
      DIARY_ENCRYPTION_KEY: 'ab'.repeat(32),
    };
    expect(loadServerConfig(base).trustProxy).toBe(1);
    expect(loadServerConfig({ ...base, TRUST_PROXY: '0' }).trustProxy).toBe(0);
    expect(loadServerConfig({ NODE_ENV: 'test' }).trustProxy).toBe(false);
  });
});
