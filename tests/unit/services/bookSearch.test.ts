import { describe, expect, it, vi } from 'vitest';
import { BookSearchUnavailableError, createOpenLibrary } from '../../../apps/api/src/services/bookSearch';

const ok = () => new Response(JSON.stringify({ docs: [{ key: '/works/OL1W', title: 'Dune', subject: ['Science fiction'] }] }));
const make = (fetchImpl: typeof fetch, extra = {}) =>
  createOpenLibrary({ appUrl: 'https://chestlist.example', fetchImpl, spacingMs: 0, ...extra }).search;

describe('Open Library search (ADR-065)', () => {
  it('sends only the words, names the app, and remembers the answer', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => ok());
    const search = make(fetchImpl as typeof fetch);
    expect((await search('  Dune '))[0]).toMatchObject({ title: 'Dune', genres: ['sci_fi'] });
    await search('dune');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    const sent = new URL(String(url));
    expect(sent.origin + sent.pathname).toBe('https://openlibrary.org/search.json');
    expect([...sent.searchParams.keys()].sort()).toEqual(['fields', 'limit', 'q']);
    expect(init?.headers).toMatchObject({ 'User-Agent': 'Chestlist (https://chestlist.example)' });
  });

  it('shares one call between identical searches at the same time', async () => {
    const fetchImpl = vi.fn(async () => ok());
    const search = make(fetchImpl as unknown as typeof fetch);
    await Promise.all([search('dune'), search('dune')]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports failures plainly and tries again next time', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response('busy', { status: 503 })).mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(ok());
    const search = make(fetchImpl as unknown as typeof fetch);
    await expect(search('dune')).rejects.toBeInstanceOf(BookSearchUnavailableError);
    await expect(search('dune')).rejects.toBeInstanceOf(BookSearchUnavailableError);
    expect(await search('dune')).toHaveLength(1);
  });

  it('spaces calls out and gives up when the line is too long', async () => {
    const at: number[] = [];
    const fetchImpl = (async () => (at.push(Date.now()), ok())) as unknown as typeof fetch;
    const search = make(fetchImpl, { spacingMs: 60, maxWaitMs: 100 });
    const all = await Promise.allSettled([search('a1'), search('b2'), search('c3'), search('d4')]);
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(50);
    expect(all.at(-1)!.status).toBe('rejected');
  });

  it('asks for a description once and never with an odd key', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request) => new Response(JSON.stringify({ description: { value: 'Spice.' } })));
    const books = createOpenLibrary({ appUrl: 'https://chestlist.example', fetchImpl: fetchImpl as typeof fetch, spacingMs: 0 });
    expect(await books.describe('/works/OL1W')).toBe('Spice.');
    await books.describe('/works/OL1W');
    expect(await books.describe('/../secret')).toBeNull();
    expect(fetchImpl.mock.calls.map((c) => String(c[0]))).toEqual(['https://openlibrary.org/works/OL1W.json']);
  });
});
