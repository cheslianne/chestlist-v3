import crypto from 'node:crypto';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';

/**
 * Gemini is not configured here, so every AI call must go to the backup
 * OpenAI-compatible provider. Its HTTP endpoint is faked with a stubbed fetch.
 */
describe('Integration: backup AI provider, personal examples and diary privacy', () => {
  const config = loadServerConfig({
    NODE_ENV: 'test',
    DIARY_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
    FALLBACK_LLM_BASE_URL: 'https://llm.example.test/v1',
    FALLBACK_LLM_API_KEY: 'test-key',
    FALLBACK_LLM_MODELS: 'broken/model,good/model',
  });

  const { app } = createApp({
    config,
    enableRateLimits: false,
    enforceAiAuth: true,
    verifyToken: async (token) =>
      token === 'valid-jwt' ? { id: 'user-1', email: 'test@example.com' } : null,
  });

  type ChatBody = { model: string; messages: Array<{ role: string; content: string }> };
  const realFetch = globalThis.fetch;

  function stubProvider(reply: (body: ChatBody) => unknown) {
    const calls: ChatBody[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith('https://llm.example.test/')) return realFetch(input, init);
      const body = JSON.parse(String(init?.body)) as ChatBody;
      calls.push(body);
      if (body.model === 'broken/model') return new Response('overloaded', { status: 503 });
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply(body)) } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    return calls;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('categorizes with the backup provider, trying the next model and sending personal examples', async () => {
    const calls = stubProvider(() => ({
      category: 'treats',
      category_confidence: 0.91,
      subcategory: 'coffee',
      subcategory_confidence: 0.88,
    }));

    const res = await request(app)
      .post('/api/categorize-expense')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        description: 'Starbucks cold brew',
        examples: [
          { description: 'Starbucks latte', categoryKey: 'treats', subcategoryKey: 'coffee' },
          { description: 'Deleted category item', categoryKey: 'no_longer_exists' },
        ],
        categories: [
          { key: 'food', label: 'Food', subcategories: [] },
          { key: 'treats', label: 'Treats', subcategories: [{ key: 'coffee', label: 'Coffee' }] },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      category: 'treats',
      subcategory: 'coffee',
      source: 'fallback_ai',
    });
    expect(calls.map((c) => c.model)).toEqual(['broken/model', 'good/model']);
    const userPrompt = calls[1].messages.find((m) => m.role === 'user')?.content ?? '';
    expect(userPrompt).toContain('"Starbucks latte" -> treats / coffee');
    expect(userPrompt).not.toContain('Deleted category item');
  });

  it('rejects a backup reply with an invented category and falls back to local rules', async () => {
    stubProvider(() => ({ category: 'made_up', category_confidence: 0.99 }));
    const res = await request(app)
      .post('/api/categorize-expense')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        description: 'Angkas papuntang school',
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
    expect(res.body).toMatchObject({ category: 'transport', source: 'smart_local' });
  });

  it('recommends songs via the backup provider without ever sending the raw diary text', async () => {
    const calls = stubProvider(() => ({
      summary: 'Soft songs for missing someone.',
      songs: [
        { title: 'Pagsamo', artist: 'Arthur Nery', language: 'OPM', whyItFits: 'Longing, gently.' },
        { title: 'Lover', artist: 'Taylor Swift', language: 'Western', whyItFits: 'disliked' },
        { title: 'Tahanan', artist: 'Adie', language: 'OPM', whyItFits: 'Home is a person.' },
      ],
    }));

    const secret = 'namimiss ko na si sealtiel sa may Katipunan';
    const res = await request(app)
      .post('/api/recommend-songs')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        content: secret,
        summary: 'Missing someone dear.',
        mood: 'Yearning',
        energy: 'low',
        themes: ['longing'],
        songLanguagePreference: 'Mixed',
        dislikedSongs: [{ title: 'Lover', artist: 'Taylor Swift' }],
        skippedSongs: [{ title: 'Something', artist: 'Adie' }],
      });

    expect(res.status).toBe(200);
    expect(res.body.source).toBe('fallback_ai');
    expect(res.body.songs).toHaveLength(6);
    const titles = res.body.songs.map((s: { title: string }) => s.title);
    expect(titles[0]).toBe('Pagsamo');
    expect(titles).toContain('Tahanan');
    expect(titles).not.toContain('Lover');

    const sent = JSON.stringify(calls);
    expect(sent).not.toContain('sealtiel');
    expect(sent).not.toContain('Katipunan');
    expect(sent).toContain('Missing someone dear.');
  });

  it('uses Spotify listening history as a taste hint for the AI', async () => {
    const calls = stubProvider(() => ({ summary: 'ok', songs: [] }));
    const res = await request(app)
      .post('/api/recommend-songs')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        summary: 'Calm evening.',
        mood: 'Calm',
        songLanguagePreference: 'OPM',
        listeningTaste: {
          topArtists: ['Adie', 'Arthur Nery'],
          topTracks: [{ title: 'Tahanan', artist: 'Adie' }],
        },
      });
    expect(res.status).toBe(200);
    expect(res.body.songs).toHaveLength(6);
    const prompt = calls[calls.length - 1].messages.find((m) => m.role === 'user')?.content ?? '';
    expect(prompt).toContain('What this user actually plays on Spotify lately');
    expect(prompt).toContain('Tahanan - Adie');
  });

  it('serves the trending endpoint (empty in tests, no network)', async () => {
    const res = await request(app)
      .get('/api/trending-songs')
      .set('Authorization', 'Bearer valid-jwt');
    expect(res.status).toBe(200);
    expect(res.body.songs).toEqual([]);
    const unauth = await request(app).get('/api/trending-songs');
    expect(unauth.status).toBe(401);
  });
});
