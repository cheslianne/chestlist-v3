/**
 * Book search and descriptions (ADR-065, ADR-066) from Open Library (free, no key) and, with a
 * token, Hardcover, which also has many Filipino books. Only the words she typed, or the number of
 * a book she added, are sent. Answers are kept for a day.
 */
import {
  FILIPINO_LANGUAGE_CODES,
  WORK_KEY_RE,
  mergeBookResults,
  parseHardcoverSearch,
  parseOpenLibrarySearch,
  parseWorkDescription,
  type BookSearchResult,
} from '@chestlist/domain/books';

export type BookSource = 'Open Library' | 'Hardcover';
export interface BookCatalog {
  search(query: string): Promise<BookSearchResult[]>;
  /** What the book is about and who says so, or null when neither has a description. */
  describe(book: { workKey: string | null; hardcoverId: number | null }): Promise<{ text: string; source: BookSource } | null>;
}
interface Source<Id> {
  search(query: string): Promise<BookSearchResult[]>;
  describe(id: Id): Promise<string | null>;
}

export class BookSearchUnavailableError extends Error {
  constructor() {
    super('Book search is not available right now. You can still type the book in.');
    this.name = 'BookSearchUnavailableError';
  }
}

const BASE_URL = 'https://openlibrary.org';
const FIELDS = 'key,title,author_name,first_publish_year,number_of_pages_median,cover_i,subject,language';
const MAX_RESULTS = 15;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 300;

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

const tidy = (query: string) => query.trim().replace(/\s+/g, ' ').toLowerCase();

export function createOpenLibrary(options: {
  /** Named in the User-Agent, as Open Library asks. */
  appUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  spacingMs?: number;
  maxWaitMs?: number;
}): Source<string> {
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

  const search = remembered(async (query) => {
    const params = new URLSearchParams({ q: query, fields: FIELDS, limit: String(MAX_RESULTS) });
    return parseOpenLibrarySearch(await getJson(`/search.json?${params.toString()}`)).slice(0, MAX_RESULTS);
  });
  const describe = remembered(async (workKey) => parseWorkDescription(await getJson(`${workKey}.json`)));

  return {
    search: (raw) => search(tidy(raw)),
    describe: (workKey) => (WORK_KEY_RE.test(workKey) ? describe(workKey) : Promise.resolve(null)),
  };
}

const HARDCOVER_URL = 'https://api.hardcover.app/v1/graphql';
const SEARCH_QUERY = 'query Search($q: String!) { search(query: $q, query_type: "Book", per_page: 25, page: 1) { results } }';
const TAGALOG_QUERY = `query Tagalog($ids: [Int!]!, $codes: [String!]!) {
  editions(
    where: { book_id: { _in: $ids }, language: { _or: [{ code2: { _in: $codes } }, { code3: { _in: $codes } }] } }
    limit: 200
  ) { book_id }
}`;
const DESCRIPTION_QUERY = 'query About($id: Int!) { books(where: { id: { _eq: $id } }, limit: 1) { description } }';

/** Hardcover (ADR-066). The token needs only the `read:catalog` permission. */
export function createHardcover(options: {
  token: string;
  appUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Source<number> {
  // Hardcover's page copies the key with "Bearer " in front; accept it either way.
  const token = options.token.trim().replace(/^bearer\s+/i, '');
  const ask = async (query: string, variables: Record<string, unknown>, timeoutMs = options.timeoutMs ?? 6000): Promise<unknown> => {
    try {
      const res = await (options.fetchImpl ?? fetch)(HARDCOVER_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'User-Agent': `Chestlist (${options.appUrl})`,
        },
        body: JSON.stringify({ query, variables }),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        // 401 or 403 means the key expired or lacks read:catalog; the status alone is safe to log.
        console.warn(`[books] Hardcover answered ${res.status}`);
        throw new Error('Hardcover refused');
      }
      const body = (await res.json()) as { errors?: unknown };
      if (body?.errors) {
        console.warn('[books] Hardcover could not run the query');
        throw new Error('Hardcover error');
      }
      return body;
    } catch {
      throw new BookSearchUnavailableError();
    }
  };
  /** Marks books with a Tagalog edition. Only a hint for the order, so any problem is ignored. */
  const markTagalog = async (books: BookSearchResult[]): Promise<BookSearchResult[]> => {
    const ids = books.filter((b) => !b.filipino).map((b) => b.hardcoverId);
    if (ids.length === 0) return books;
    try {
      const body = (await ask(TAGALOG_QUERY, { ids, codes: FILIPINO_LANGUAGE_CODES }, 2000)) as {
        data?: { editions?: { book_id?: unknown }[] };
      };
      const tagalog = new Set((body.data?.editions ?? []).map((e) => e.book_id));
      return books.map((b) => (tagalog.has(b.hardcoverId) ? { ...b, filipino: true } : b));
    } catch {
      return books;
    }
  };
  const search = remembered(async (q) => markTagalog(parseHardcoverSearch(await ask(SEARCH_QUERY, { q }))));
  const describe = remembered(async (id) => {
    const body = (await ask(DESCRIPTION_QUERY, { id: Number(id) })) as { data?: { books?: unknown[] } };
    return parseWorkDescription(body.data?.books?.[0]);
  });
  return { search: (raw) => search(tidy(raw)), describe: (id) => describe(String(id)) };
}

/** Both catalogues as one. Either may be down or missing; only both failing is an error. */
export function createBookCatalog(openLibrary: Source<string>, hardcover: Source<number> | null): BookCatalog {
  return {
    async search(query) {
      const [ol, hc] = await Promise.allSettled([openLibrary.search(query), hardcover ? hardcover.search(query) : Promise.resolve([])]);
      if (ol.status === 'rejected' && (!hardcover || hc.status === 'rejected')) throw new BookSearchUnavailableError();
      return mergeBookResults(query, ol.status === 'fulfilled' ? ol.value : [], hc.status === 'fulfilled' ? hc.value : []);
    },
    async describe({ workKey, hardcoverId }) {
      let failed = false;
      const attempt = async (job: Promise<string | null>) => {
        try {
          return await job;
        } catch {
          failed = true;
          return null;
        }
      };
      const fromOpenLibrary = workKey ? await attempt(openLibrary.describe(workKey)) : null;
      if (fromOpenLibrary) return { text: fromOpenLibrary, source: 'Open Library' };
      const fromHardcover = hardcoverId && hardcover ? await attempt(hardcover.describe(hardcoverId)) : null;
      if (fromHardcover) return { text: fromHardcover, source: 'Hardcover' };
      if (failed) throw new BookSearchUnavailableError();
      return null;
    },
  };
}
