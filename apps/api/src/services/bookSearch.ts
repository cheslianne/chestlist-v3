/**
 * Books from Open Library (ADR-065): free, no key. Only the words she typed, or the number of a
 * book she added, are sent. Answers are kept for a day and calls are spaced to stay under Open
 * Library's one per second.
 */
import { WORK_KEY_RE, parseOpenLibrarySearch, parseWorkDescription, type BookSearchResult } from '@chestlist/domain/books';

export interface BookCatalog {
  search(query: string): Promise<BookSearchResult[]>;
  /** What the book is about, or null when Open Library has no description. */
  describe(workKey: string): Promise<string | null>;
}

export class BookSearchUnavailableError extends Error {
  constructor() {
    super('Book search is not available right now. You can still type the book in.');
    this.name = 'BookSearchUnavailableError';
  }
}

const BASE_URL = 'https://openlibrary.org';
const FIELDS = 'key,title,author_name,first_publish_year,number_of_pages_median,cover_i,subject';
const MAX_RESULTS = 8;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 300;

export function createOpenLibrary(options: {
  /** Named in the User-Agent, as Open Library asks. */
  appUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  spacingMs?: number;
  maxWaitMs?: number;
}): BookCatalog {
  const { appUrl, timeoutMs = 8000, spacingMs = 1100, maxWaitMs = 4000 } = options;
  let nextSlot = 0;

  const getJson = async (path: string): Promise<unknown> => {
    const wait = Math.max(0, nextSlot - Date.now());
    if (wait > maxWaitMs) throw new BookSearchUnavailableError();
    nextSlot = Date.now() + wait + spacingMs;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      const res = await (options.fetchImpl ?? fetch)(`${BASE_URL}${path}`, {
        headers: { Accept: 'application/json', 'User-Agent': `Chestlist (${appUrl})` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`Open Library answered ${res.status}`);
      return await res.json();
    } catch {
      throw new BookSearchUnavailableError();
    }
  };

  /** Keeps answers for a day and lets identical requests share one call. Failures are not kept. */
  const remembered = <T>(load: (key: string) => Promise<T>) => {
    const cache = new Map<string, { value: T; expiresAt: number }>();
    const inFlight = new Map<string, Promise<T>>();
    return (key: string): Promise<T> => {
      const hit = cache.get(key);
      if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.value);
      const running = inFlight.get(key);
      if (running) return running;
      const job = load(key)
        .then((value) => {
          if (cache.size >= CACHE_MAX) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
          }
          cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
          return value;
        })
        .finally(() => inFlight.delete(key));
      inFlight.set(key, job);
      return job;
    };
  };

  const search = remembered(async (query) => {
    const params = new URLSearchParams({ q: query, fields: FIELDS, limit: String(MAX_RESULTS) });
    return parseOpenLibrarySearch(await getJson(`/search.json?${params.toString()}`)).slice(0, MAX_RESULTS);
  });
  const describe = remembered(async (workKey) => parseWorkDescription(await getJson(`${workKey}.json`)));

  return {
    search: (raw) => search(raw.trim().replace(/\s+/g, ' ').toLowerCase()),
    describe: (workKey) => (WORK_KEY_RE.test(workKey) ? describe(workKey) : Promise.resolve(null)),
  };
}
