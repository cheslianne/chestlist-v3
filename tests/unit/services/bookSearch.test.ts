import { describe, expect, it, vi } from 'vitest';
import { BookSearchUnavailableError, createBookCatalog, createHardcover, createOpenLibrary } from '../../../apps/api/src/services/bookSearch';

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

describe('Hardcover and both catalogues together (ADR-066)', () => {
  const hit = (id: number, title: string, extra = {}) => ({
    document: { id: String(id), title, author_names: ['Jonaxx'], pages: 297, genres: ['Young Adult'], image: { url: 'https://assets.hardcover.app/x/1.jpeg' }, ...extra },
  });
  const answer = (hits: unknown[]) => new Response(JSON.stringify({ data: { search: { results: { found: hits.length, hits } } } }));
  const hardcover = (fetchImpl: unknown, token = 'Bearer abc') => createHardcover({ token, appUrl: 'https://chestlist.example', fetchImpl: fetchImpl as typeof fetch });
  const openLibrary = (docs: unknown[] | null) => createOpenLibrary({ appUrl: 'x', spacingMs: 0, fetchImpl: (async () => (docs ? new Response(JSON.stringify({ docs })) : new Response('', { status: 500 }))) as unknown as typeof fetch });

  it('finds a Filipino book Open Library does not have', async () => {
    const fetchImpl = vi.fn(async (_url: string, _init: RequestInit) => answer([hit(1414940, 'Mapapansin Kaya?')]));
    const found = await createBookCatalog(openLibrary([]), hardcover(fetchImpl)).search('Mapapansin kaya');
    expect(found).toEqual([
      { key: 'hardcover:1414940', title: 'Mapapansin Kaya?', author: 'Jonaxx', year: null, totalPages: 297, coverId: null, hardcoverId: 1414940, coverUrl: 'https://assets.hardcover.app/x/1.jpeg', genres: ['young_adult'] },
    ]);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://api.hardcover.app/v1/graphql');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer abc' });
    expect(JSON.parse(String(init.body)).variables).toEqual({ q: 'mapapansin kaya' });
  });

  it('shows the same book once, fills the gaps, and puts real matches first', async () => {
    const found = await createBookCatalog(
      openLibrary([{ key: '/works/OL1W', title: 'Something else' }, { key: '/works/OL2W', title: 'Heartless', author_name: ['Jonaxx'], cover_i: 9 }]),
      hardcover(async () => answer([hit(5, 'Heartless')]))
    ).search('heartless');
    expect(found.map((b) => b.title)).toEqual(['Heartless', 'Something else']);
    expect(found[0]).toMatchObject({ key: '/works/OL2W', coverId: 9, totalPages: 297, hardcoverId: 5, genres: ['young_adult'] });
  });

  it('works when one is down, and only fails when both are', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const expired = hardcover(async () => new Response('{}', { status: 401 }));
    const docs = [{ key: '/works/OL1W', title: 'Dune' }];
    expect(await createBookCatalog(openLibrary(docs), expired).search('dune')).toHaveLength(1);
    expect(await createBookCatalog(openLibrary(null), hardcover(async () => answer([hit(1, 'Dune')]))).search('dune')).toHaveLength(1);
    await expect(createBookCatalog(openLibrary(null), expired).search('dune')).rejects.toBeInstanceOf(BookSearchUnavailableError);
    await expect(createBookCatalog(openLibrary(null), null).search('dune')).rejects.toBeInstanceOf(BookSearchUnavailableError);
    expect(warn.mock.calls.flat().join(' ')).not.toContain('abc');
    warn.mockRestore();
  });

  it('drops covers from other places and asks Hardcover for a description last', async () => {
    const bad = hardcover(async () => answer([hit(1, 'X', { image: { url: 'https://evil.example/a.jpg' } }), hit(0, 'No id'), null]));
    const found = await bad.search('x');
    expect(found).toHaveLength(1);
    expect(found[0]!.coverUrl).toBeNull();
    const about = hardcover(async () => new Response(JSON.stringify({ data: { books: [{ description: 'Hi **there**.' }] } })));
    expect(await createBookCatalog(openLibrary([]), about).describe({ workKey: null, hardcoverId: 5 })).toEqual({ text: 'Hi there.', source: 'Hardcover' });
  });
});
