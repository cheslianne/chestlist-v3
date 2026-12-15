import crypto from 'node:crypto';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';

/**
 * Groq is the main AI for diary features. Gemini is not configured here, and
 * both Groq and the generic backup provider are faked with a stubbed fetch.
 */
describe('Integration: Groq as the main diary AI', () => {
  const config = loadServerConfig({
    NODE_ENV: 'test',
    DIARY_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
    GROQ_API_KEY: 'groq-test-key',
    FALLBACK_LLM_BASE_URL: 'https://llm.example.test/v1',
    FALLBACK_LLM_API_KEY: 'test-key',
    FALLBACK_LLM_MODELS: 'good/model',
  });

  const { app } = createApp({
    config,
    enableRateLimits: false,
    enforceAiAuth: true,
    verifyToken: async (token) =>
      token === 'valid-jwt' ? { id: 'user-1', email: 'test@example.com' } : null,
  });

  type ChatBody = {
    model: string;
    reasoning_effort?: string;
    messages: Array<{ role: string; content: string }>;
  };
  type Call = { host: 'groq' | 'backup'; body: ChatBody; auth: string };
  const realFetch = globalThis.fetch;

  function stubProviders(opts: {
    groq: (body: ChatBody) => unknown | Response;
    backup?: (body: ChatBody) => unknown;
  }) {
    const calls: Call[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const host = url.startsWith('https://api.groq.com/')
        ? 'groq'
        : url.startsWith('https://llm.example.test/')
          ? 'backup'
          : null;
      if (!host) return realFetch(input, init);
      const body = JSON.parse(String(init?.body)) as ChatBody;
      const auth = new Headers(init?.headers).get('Authorization') ?? '';
      calls.push({ host, body, auth });
      const reply = host === 'groq' ? opts.groq(body) : (opts.backup?.(body) ?? {});
      if (reply instanceof Response) return reply;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    return calls;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const entry = 'Natuwa ako kasi mabait si Sir Ramon about my DTR, last month ko na sa OJT!';

  it('reads the diary mood with Groq, sending the entry only to Groq', async () => {
    const calls = stubProviders({
      groq: () => ({
        mood: 'Grateful',
        language: 'Taglish',
        summary: 'Relief and pride as your OJT nears its end.',
        energy: 'medium',
        themes: ['relief', 'work'],
      }),
    });

    const res = await request(app)
      .post('/api/analyze-note')
      .set('Authorization', 'Bearer valid-jwt')
      .send({ content: entry });

    expect(res.status).toBe(200);
    expect(res.body.language).toBe('Taglish');
    expect(res.body.themes).toEqual(['relief', 'work']);
    expect(calls.every((c) => c.host === 'groq')).toBe(true);
    expect(calls[0].auth).toBe('Bearer groq-test-key');
    expect(calls[0].body.model).toBe('openai/gpt-oss-120b');
    expect(calls[0].body.reasoning_effort).toBe('low');
    expect(JSON.stringify(calls[0].body)).toContain('Sir Ramon');
  });

  it('picks songs with Groq, moving to the Llama model when gpt-oss is busy', async () => {
    const calls = stubProviders({
      groq: (body) =>
        body.model === 'openai/gpt-oss-120b'
          ? new Response('rate limited', { status: 429 })
          : {
              summary: 'Songs for relief and finishing strong.',
              songs: [
                {
                  title: 'Tadhana',
                  artist: 'Up Dharma Down',
                  language: 'OPM',
                  whyItFits: 'A chapter closing.',
                },
                {
                  title: 'Rise Up',
                  artist: 'Andra Day',
                  language: 'Western',
                  whyItFits: 'Pride in getting through.',
                },
              ],
            },
    });

    const res = await request(app)
      .post('/api/recommend-songs')
      .set('Authorization', 'Bearer valid-jwt')
      .send({ content: entry, mood: 'Grateful', songLanguagePreference: 'Mixed' });

    expect(res.status).toBe(200);
    expect(res.body.source).toBe('groq');
    const titles = res.body.songs.map((s: { title: string }) => s.title);
    expect(titles).toContain('Tadhana');
    expect(titles).toContain('Rise Up');

    const groqModels = calls.filter((c) => c.host === 'groq').map((c) => c.body.model);
    expect(groqModels).toEqual(['openai/gpt-oss-120b', 'llama-3.3-70b-versatile']);
    const llama = calls.find((c) => c.body.model === 'llama-3.3-70b-versatile');
    expect(llama?.body.reasoning_effort).toBeUndefined();
    expect(JSON.stringify(llama?.body)).toContain('Sir Ramon');
    expect(calls.some((c) => c.host === 'backup')).toBe(false);
  });

  it('when Groq is down, the generic backup still never sees the diary text', async () => {
    const calls = stubProviders({
      groq: () => new Response('down', { status: 503 }),
      backup: () => ({
        summary: 'Songs for relief.',
        songs: [
          { title: 'Tadhana', artist: 'Up Dharma Down', language: 'OPM', whyItFits: 'Relief.' },
        ],
      }),
    });

    const res = await request(app)
      .post('/api/recommend-songs')
      .set('Authorization', 'Bearer valid-jwt')
      .send({
        content: entry,
        summary: 'Relief at work, last OJT month.',
        mood: 'Grateful',
        songLanguagePreference: 'Mixed',
      });

    expect(res.status).toBe(200);
    expect(res.body.source).toBe('fallback_ai');
    const backupSent = JSON.stringify(calls.filter((c) => c.host === 'backup'));
    expect(backupSent).not.toContain('Sir Ramon');
    expect(backupSent).toContain('Relief at work, last OJT month.');
  });

  // A real 1x1 PNG: the server checks the file's magic bytes before reading it.
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  it('reads a Huawei sleep screenshot with the Groq vision model', async () => {
    const calls = stubProviders({
      groq: () => ({
        readable: true,
        sleepMinutes: 452,
        bedtime: '23:41',
        wakeTime: '07:13',
        sleepScore: 81,
        deepMin: 90,
        confidence: 0.92,
        summary: 'About 7.5 hours of sleep.',
      }),
    });
    const res = await request(app)
      .post('/api/v1/energy-cycle/import-huawei-screenshot')
      .set('Authorization', 'Bearer valid-jwt')
      .send({ imageBase64: `data:image/png;base64,${png}` });

    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body.data)).toContain('452');
    const sent = calls.find((c) => c.host === 'groq')!.body as unknown as {
      model: string;
      reasoning_format?: string;
      messages: Array<{ content: unknown }>;
    };
    expect(sent.model).toBe('qwen/qwen3.8-27b');
    expect(sent.reasoning_format).toBe('hidden');
    expect(JSON.stringify(sent.messages[1].content)).toContain('data:image/png;base64,');
  });

  it('plans the day with Groq first', async () => {
    stubProviders({
      groq: () => ({ summary: 'A gentle, steady day.', gentleHabitFocus: 'Drink water first.' }),
    });
    const res = await request(app)
      .post('/api/v1/energy-cycle/day-plan')
      .set('Authorization', 'Bearer valid-jwt')
      .send({});
    expect(res.status).toBe(200);
    const plan = JSON.stringify(res.body.data);
    expect(plan).toContain('A gentle, steady day.');
    expect(plan).toContain('"source":"groq"');
  });
});
