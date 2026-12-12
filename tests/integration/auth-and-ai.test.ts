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

  it('categorizes common Philippine student expenses even when GEMINI_API_KEY is not configured', async () => {
    const res = await request(app)
      .post('/api/categorize-expense')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        description: 'Angkas papuntang school',
        useSubcategories: true,
        categories: [
          { key: 'food', label: 'Food', subcategories: [] },
          {
            key: 'transport',
            label: 'Transport',
            subcategories: [{ key: 'motor_taxi', label: 'Motor taxi' }],
          },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.category).toBe('transport');
    expect(res.body.subcategory).toBe('motor_taxi');
    expect(res.body.source).toBe('smart_local');
  });

  it('imports official Huawei Privacy Center JSON exports via /api/v1/energy-cycle/import-huawei-json', async () => {
    const res = await request(app)
      .post('/api/v1/energy-cycle/import-huawei-json')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        exportData: [
          {
            recordDay: 20261209,
            allSleepTime: 460,
            sleepScore: 85,
            steps: 7900,
            restHeartRate: 62,
          },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.data.importedCount).toBe(1);
    expect(res.body.data.latestDate).toBe('2026-12-09');
  });

  it('returns 6 real OPM/Western song recommendations via POST /api/recommend-songs', async () => {
    const res = await request(app)
      .post('/api/recommend-songs')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        content: 'namimiss na ako ni sealtiel',
        mood: 'Yearning',
        energy: 'low',
        language: 'Tagalog',
        songLanguagePreference: 'Mixed',
      });

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.songs)).toBe(true);
    expect(res.body.songs).toHaveLength(6);
    expect(typeof res.body.summary).toBe('string');
    const titles = res.body.songs.map((s: { title: string }) => s.title);
    expect(titles).not.toContain('Rain on Katipunan');
    expect(titles).not.toContain('Quiet Jeepney Ride');
    expect(res.body.songs[0].externalUrl).toMatch(/^https:\/\//);
  });

  it('searches real songs via GET /api/search-songs', async () => {
    const res = await request(app)
      .get('/api/search-songs?q=Cup+of+Joe')
      .set('Authorization', 'Bearer valid-jwt');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.songs)).toBe(true);
    expect(res.body.songs.length).toBeGreaterThanOrEqual(1);
    expect(res.body.songs[0].artist).toMatch(/Cup of Joe/i);
  });

  it('personalizes /api/recommend-songs using tasteProfile and respects dislikedSongs & excludeTitles', async () => {
    const res = await request(app)
      .post('/api/recommend-songs')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        content: 'namimiss na ako ni sealtiel',
        mood: 'Yearning',
        energy: 'low',
        language: 'Tagalog',
        songLanguagePreference: 'Western',
        tasteProfile: {
          favoriteArtists: ['beabadoobee', 'wave to earth'],
          favoriteGenres: ['Bedroom Pop', 'Kilig / Soft Romance'],
          favoriteSongs: ['Glue Song - beabadoobee'],
          avoidVibes: ['breakup'],
          personalContext: 'Keep it warm and sweet',
        },
        dislikedSongs: [{ title: 'Lover', artist: 'Taylor Swift' }],
        excludeTitles: ['BIRDS OF A FEATHER'],
      });

    expect(res.status).toBe(200);
    expect(res.body.personalized).toBe(true);
    const titles = res.body.songs.map((s: { title: string }) => s.title);
    expect(titles).not.toContain('Lover');
    expect(titles).not.toContain('BIRDS OF A FEATHER');
    expect(titles).toContain('Glue Song');
  });

  it('supports Korean, Chinese, and wide Global Mix (All) multilingual discovery in POST /api/recommend-songs', async () => {
    const koreanRes = await request(app)
      .post('/api/recommend-songs')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        content: 'missing someone softly while walking home at dusk',
        mood: 'Yearning',
        energy: 'low',
        songLanguagePreference: 'Korean',
      });
    expect(koreanRes.status).toBe(200);
    expect(koreanRes.body.songs).toHaveLength(6);
    expect(koreanRes.body.songs.every((s: { language: string }) => s.language === 'Korean')).toBe(
      true
    );

    const chineseRes = await request(app)
      .post('/api/recommend-songs')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        content: 'feeling quiet and nostalgic looking at the night sky',
        mood: 'Yearning',
        energy: 'low',
        songLanguagePreference: 'Chinese',
      });
    expect(chineseRes.status).toBe(200);
    expect(chineseRes.body.songs).toHaveLength(6);
    expect(chineseRes.body.songs.every((s: { language: string }) => s.language === 'Chinese')).toBe(
      true
    );

    const globalRes = await request(app)
      .post('/api/recommend-songs')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        content: 'heart feels full and dreamy tonight',
        mood: 'Yearning',
        energy: 'low',
        songLanguagePreference: 'All',
      });
    expect(globalRes.status).toBe(200);
    expect(globalRes.body.songs).toHaveLength(6);
    const languages = new Set(globalRes.body.songs.map((s: { language: string }) => s.language));
    expect(languages.size).toBeGreaterThanOrEqual(4);
  });

  it('validates and serves GET /api/song-lyrics cleanly', async () => {
    const badRes = await request(app)
      .get('/api/song-lyrics?title=Multo')
      .set('Authorization', 'Bearer valid-jwt');
    expect(badRes.status).toBe(400);

    const okRes = await request(app)
      .get('/api/song-lyrics?title=Multo&artist=Cup+of+Joe')
      .set('Authorization', 'Bearer valid-jwt');
    expect(okRes.status).toBe(200);
    expect(Array.isArray(okRes.body.lines)).toBe(true);
    expect(['lrclib', 'none']).toContain(okRes.body.source);
  });

  it('validates and serves GET /api/song-preview cleanly (including featuring artist credits)', async () => {
    const badRes = await request(app)
      .get('/api/song-preview?title=Multo')
      .set('Authorization', 'Bearer valid-jwt');
    expect(badRes.status).toBe(400);

    const okRes = await request(app)
      .get('/api/song-preview?title=Multo&artist=Cup+of+Joe')
      .set('Authorization', 'Bearer valid-jwt');
    expect(okRes.status).toBe(200);
    expect('previewUrl' in okRes.body).toBe(true);
    expect('artworkUrl' in okRes.body).toBe(true);
    expect('externalUrl' in okRes.body).toBe(true);
  });

  it('bridges localhost Spotify PKCE sign-in to 127.0.0.1 redirect URI, exposes handoff polling, and blocks untrusted origins', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.headers['cross-origin-opener-policy']).toBe('same-origin-allow-popups');

    const pendingRes = await request(app).get('/api/spotify/result?handoffId=unknown-ticket-123');
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.ready).toBe(false);

    const evilRes = await request(app).get(
      '/api/spotify/start?clientId=testclientid1234567890abcdef1234&returnOrigin=https://evil.example.com'
    ).set('Sec-Fetch-Site', 'same-origin');
    expect(evilRes.status).toBe(400);

    const okRes = await request(app).get(
      '/api/spotify/start?clientId=testclientid1234567890abcdef1234&returnOrigin=http://localhost:3000&handoffId=handoff-test-12345'
    )
      // What Chrome sends when the localhost tab opens the 127.0.0.1 popup
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Referer', 'http://localhost:3000/');
    expect(okRes.status).toBe(302);
    const location = okRes.headers.location || '';
    expect(location).toContain('https://accounts.spotify.com/authorize');
    expect(location).toContain(
      encodeURIComponent('http://127.0.0.1:3000/spotify-callback')
    );
    expect(location).toContain('code_challenge_method=S256');
  });

  it('exempts Spotify handoff polling from the general API rate limiter', async () => {
    const { app: limitedApp } = createApp({
      config,
      enableRateLimits: true,
    });
    const healthRes = await request(limitedApp).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['ratelimit']).toBeDefined();

    const spotifyRes = await request(limitedApp).get(
      '/api/spotify/result?handoffId=rate-limit-check'
    );
    expect(spotifyRes.status).toBe(200);
    expect(spotifyRes.body.ready).toBe(false);
    expect(spotifyRes.headers['ratelimit']).toBeUndefined();
    expect(spotifyRes.headers['ratelimit-limit']).toBeUndefined();
  });
});




