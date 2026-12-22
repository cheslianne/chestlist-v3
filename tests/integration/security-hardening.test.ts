import crypto from 'node:crypto';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { createHttpRequestHandler } from '../../apps/api/src/httpListener';
import { isPushServiceUrl } from '../../apps/api/src/hono/routes/reminders';
import { InMemoryNotesStore } from '../../apps/api/src/services/notesStore';

const setup = () => {
  const key = crypto.randomBytes(32).toString('hex');
  const config = loadServerConfig({ NODE_ENV: 'test', DIARY_ENCRYPTION_KEY: key });
  const created = createApp({
    config,
    notesStore: new InMemoryNotesStore(key),
    enableRateLimits: false,
    verifyToken: async () => ({ id: 'user-a', email: 'ches@example.com' }),
  });
  // The same handler the live server uses, so cookies must survive it too.
  return createHttpRequestHandler({ honoListener: created.app, honoApp: created.honoApp, config });
};

describe('Spotify sign-in belongs to the browser that started it (ADR-067)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const start = (origin: string) =>
    `/api/spotify/start?clientId=testclientid1234567890abcdef1234&returnOrigin=${origin}&handoffId=chosen-by-attacker`;
  const stubSpotify = () =>
    vi.stubGlobal('fetch', async (url: string) =>
      new Response(JSON.stringify(String(url).includes('/api/token') ? { access_token: 'secret-token', refresh_token: 'r' } : { product: 'premium' }))
    );
  const stateOf = (res: request.Response) => new URL(res.headers.location!).searchParams.get('state')!;

  it('gives the result to that browser only, even when someone else knows the handoff id', async () => {
    stubSpotify();
    const app = setup();
    const herBrowser = request.agent(app);
    const started = await herBrowser.get(start('http://127.0.0.1:3000'));
    expect(started.headers['set-cookie']![0]).toMatch(/HttpOnly/);
    const done = await herBrowser.get(`/spotify-callback?code=c&state=${stateOf(started)}`);
    expect(done.text).toContain('Spotify Premium Connected');

    const attacker = await request(app).get('/api/spotify/result?handoffId=chosen-by-attacker');
    expect(attacker.body).toEqual({ ready: false });
    const hers = await herBrowser.get('/api/spotify/result?handoffId=chosen-by-attacker');
    expect(hers.body.session.accessToken).toBe('secret-token');
  });

  it('does not finish a sign-in started in another browser', async () => {
    stubSpotify();
    const app = setup();
    const started = await request(app).get(start('http://127.0.0.1:3000'));
    const other = await request(app).get(`/spotify-callback?code=c&state=${stateOf(started)}`);
    expect(other.text).not.toContain('Connected');
  });

  it('still works in local development, where the popup and the app use different hosts', async () => {
    stubSpotify();
    const app = setup();
    const popup = request.agent(app);
    const started = await popup.get(start('http://localhost:3000'));
    await popup.get(`/spotify-callback?code=c&state=${stateOf(started)}`);
    const parent = await request(app).get('/api/spotify/result?handoffId=chosen-by-attacker');
    expect(parent.body.ready).toBe(true);
  });
});

describe('Diary PIN lockout (ADR-067)', () => {
  it('counts guesses sent at the same moment one by one', async () => {
    const app = setup();
    const post = (path: string, pin: string) =>
      request(app).post(`/api/v1/notes${path}`).set('Authorization', 'Bearer t').send({ pin });
    await post('/pin/set', '4821');
    const guesses = await Promise.all(Array.from({ length: 12 }, (_, i) => post('/unlock', String(1000 + i))));
    const statuses = guesses.map((r) => r.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(4);
    expect(statuses.filter((s) => s === 429)).toHaveLength(8);
    expect((await post('/unlock', '4821')).status).toBe(429);
  });
});

describe('Reminders only go to real notification services (ADR-067)', () => {
  it('accepts the browsers’ own services and refuses anything else', () => {
    for (const ok of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://wns2-sg2p.notify.windows.com/w/?token=abc',
    ]) expect(isPushServiceUrl(ok), ok).toBe(true);
    for (const bad of [
      'https://example.com/fcm.googleapis.com',
      'https://evilgoogleapis.com/x',
      'https://fcm.googleapis.com.evil.com/x',
      'https://fcm.googleapis.com@evil.com/x',
      'https://fcm.googleapis.com:8443/x',
      'http://fcm.googleapis.com/x',
      'https://169.254.169.254/latest',
      'nope',
    ]) expect(isPushServiceUrl(bad), bad).toBe(false);
  });

  it('refuses to save another address', async () => {
    const res = await request(setup())
      .post('/api/v1/reminders/subscribe')
      .set('Authorization', 'Bearer t')
      .send({ endpoint: 'https://internal.example/x', keys: { p256dh: 'p'.repeat(40), auth: 'a'.repeat(16) } });
    expect(res.status).toBe(400);
  });
});

it('the API docs page loads one fixed version of its script, with a checksum', async () => {
  const { text } = await request(setup()).get('/api/docs');
  expect(text).toMatch(/api-reference@\d+\.\d+\.\d+\//);
  expect(text).toMatch(/integrity="sha384-[A-Za-z0-9+/]{64}"/);
});
