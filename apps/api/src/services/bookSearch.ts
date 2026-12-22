/**
 * Book search through Open Library (ADR-065): free, no key. Only the words she typed are sent.
 * Answers are kept for a day and calls are spaced to stay under Open Library's one per second.
 */
import { parseOpenLibrarySearch, type BookSearchResult } from '@chestlist/domain/books';

export type BookSearcher = (query: string) => Promise<BookSearchResult[]>;

export class BookSearchUnavailableError extends Error {
  constructor() {
    super('Book search is not available right now. You can still type the book in.');
    this.name = 'BookSearchUnavailableError';
  }
}

const SEARCH_URL = 'https://openlibrary.org/search.json';
const FIELDS = 'key,title,author_name,first_publish_year,number_of_pages_median,cover_i,subject';
const MAX_RESULTS = 8;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 300;

export function createOpenLibrarySearcher(options: {
  /** Named in the User-Agent, as Open Library asks. */
  appUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  spacingMs?: number;
  maxWaitMs?: number;
}): BookSearcher {
  const { appUrl, timeoutMs = 8000, spacingMs = 1100, maxWaitMs = 4000 } = options;
  const cache = new Map<string, { results: BookSearchResult[]; expiresAt: number }>();
  const inFlight = new Map<string, Promise<BookSearchResult[]>>();
  let nextSlot = 0;

  const load = async (query: string): Promise<BookSearchResult[]> => {
    const wait = Math.max(0, nextSlot - Date.now());
    if (wait > maxWaitMs) throw new BookSearchUnavailableError();
    nextSlot = Date.now() + wait + spacingMs;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));

    const params = new URLSearchParams({ q: query, fields: FIELDS, limit: String(MAX_RESULTS) });
    let results: BookSearchResult[];
    try {
      const res = await (options.fetchImpl ?? fetch)(`${SEARCH_URL}?${params.toString()}`, {
        headers: { Accept: 'application/json', 'User-Agent': `Chestlist (${appUrl})` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`Open Library answered ${res.status}`);
      results = parseOpenLibrarySearch(await res.json()).slice(0, MAX_RESULTS);
    } catch {
      throw new BookSearchUnavailableError();
    }
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(query, { results, expiresAt: Date.now() + CACHE_TTL_MS });
    return results;
  };

  return (raw) => {
    const query = raw.trim().replace(/\s+/g, ' ').toLowerCase();
    const hit = cache.get(query);
    if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.results);
    const running = inFlight.get(query);
    if (running) return running;
    const job = load(query).finally(() => inFlight.delete(query));
    inFlight.set(query, job);
    return job;
  };
}
