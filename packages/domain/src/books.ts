/**
 * Book search, genres and reading helpers (ADR-065). Pure: the API fetches Open Library,
 * this file turns its answer into something the Library can show.
 */
import { MAX_PAGES, type Book, type ReadingLog } from './pursuits.ts';

export type BookGenre =
  | 'romance'
  | 'fantasy'
  | 'sci_fi'
  | 'mystery'
  | 'horror'
  | 'historical'
  | 'young_adult'
  | 'classics'
  | 'poetry'
  | 'comics'
  | 'self_help'
  | 'biography'
  | 'business'
  | 'faith'
  | 'study'
  | 'other_fiction'
  | 'other_nonfiction';

export const BOOK_GENRE_LABEL: Record<BookGenre, string> = {
  romance: 'Romance',
  fantasy: 'Fantasy',
  sci_fi: 'Sci-fi',
  mystery: 'Mystery and thriller',
  horror: 'Horror',
  historical: 'Historical',
  young_adult: 'Young adult',
  classics: 'Classics',
  poetry: 'Poetry',
  comics: 'Comics and manga',
  self_help: 'Self-help',
  biography: 'Biography',
  business: 'Business and money',
  faith: 'Faith',
  study: 'Study and tech',
  other_fiction: 'Other fiction',
  other_nonfiction: 'Other non-fiction',
};
export const BOOK_GENRES = Object.keys(BOOK_GENRE_LABEL) as BookGenre[];
/** Most genres one book can carry. */
export const MAX_BOOK_GENRES = 5;
/** Most genres the search suggests by itself. */
const MAX_SUGGESTED_GENRES = 3;
export const MAX_REVIEW_LENGTH = 300;

/** Open Library subjects are free text, so each genre looks for the words people really use. */
const GENRE_RULES: [BookGenre, RegExp][] = [
  ['romance', /\bromance\b|\blove stor(y|ies)\b|man-woman relationships/],
  ['fantasy', /\bfantasy\b|\bfantastic fiction\b|\bwizards?\b|\bmagic\b|\bdragons?\b/],
  ['sci_fi', /\bscience[- ]fiction\b|\bsci-?fi\b|\bdystopias?\b|\bdystopian\b|\bspace opera\b|\btime travel\b/],
  ['mystery', /\bmystery\b|\bthrillers?\b|\bdetectives?\b|\bsuspense\b|\bcrime fiction\b|\bmurder\b/],
  ['horror', /\bhorror\b|\bghost stories\b/],
  ['historical', /\bhistorical\b|\bworld history\b|^history$/],
  ['young_adult', /\byoung adult\b|\bjuvenile (fiction|literature)\b|\bteen(age)? fiction\b/],
  ['classics', /\bclassics?\b|\bclassic literature\b/],
  ['poetry', /\bpoetry\b|\bpoems\b/],
  ['comics', /\bcomics?\b|\bgraphic novels?\b|\bmanga\b|\bwebtoons?\b/],
  ['self_help', /\bself[- ]help\b|\bself-actualization\b|\bself[- ]improvement\b|\bpersonal (growth|development)\b|\bhabits?\b/],
  ['biography', /\bbiograph(y|ies|ical)\b|\bautobiograph(y|ies|ical)\b|\bmemoirs?\b/],
  ['business', /\bbusiness\b|\bpersonal finance\b|\bfinance, personal\b|\binvest(ing|ments?)\b|\bentrepreneurs?(hip)?\b|\beconomics\b/],
  ['faith', /\bchristian(ity)?\b|\bbible\b|\bspiritual(ity)?\b|\bdevotional\b|\bprayers?\b|\btheology\b/],
  ['study', /\bcomputers?\b|\bprogramming\b|\bsoftware\b|\bmathematics\b|\btextbooks?\b|\bengineering\b|\bdata science\b/],
];

/** Up to three genres for a book, the ones its subjects mention most first. */
export function genresFromSubjects(subjects: readonly string[]): BookGenre[] {
  const clean = subjects.map((s) => s.toLowerCase());
  const counted = GENRE_RULES.map(([genre, rule], order) => ({
    genre,
    order,
    n: clean.filter((s) => rule.test(s)).length,
  })).filter((g) => g.n > 0);
  if (counted.length > 0) {
    return counted
      .sort((a, b) => b.n - a.n || a.order - b.order)
      .slice(0, MAX_SUGGESTED_GENRES)
      .map((g) => g.genre);
  }
  if (clean.some((s) => /\bnon-?fiction\b/.test(s))) return ['other_nonfiction'];
  if (clean.some((s) => /\bfiction\b/.test(s))) return ['other_fiction'];
  return [];
}

export interface BookSearchResult {
  /** Unique in a result list: an Open Library work key ("/works/OL45804W") or "hardcover:123". */
  key: string;
  title: string;
  author: string | null;
  year: number | null;
  totalPages: number | null;
  coverId: number | null;
  /** Hardcover's book number and cover picture, when the book is there. */
  hardcoverId: number | null;
  coverUrl: string | null;
  genres: BookGenre[];
  /** A Filipino author or a Tagalog edition; these are listed first. */
  filipino?: boolean;
}

const posInt = (v: unknown, max = Number.MAX_SAFE_INTEGER): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= max ? v : null;
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/**
 * Well-known Filipino authors, for the many books neither catalogue marks as Tagalog, often because
 * the title is English ("Worthless" by Jonaxx). Written the way `plain` leaves a name.
 */
const FILIPINO_AUTHORS = new Set([
  'jonaxx',
  'bob ong',
  'lualhati bautista',
  'jose rizal',
  'f sionil jose',
  'ricky lee',
  'ricardo lee',
  'eros s atalia',
  'eros atalia',
  'amado v hernandez',
  'nick joaquin',
  'edgar calabia samar',
  'genoveva edroza matute',
  'liwayway a arceo',
  'liwayway arceo',
  'rogelio sicat',
  'edgardo m reyes',
  'efren abueg',
  'manix abrera',
  'pol medina jr',
  'budjette tan',
  'ambeth r ocampo',
  'ambeth ocampo',
  'marcelo santos iii',
  'maxinejiji',
  'haveyouseenthisgirl',
  'beeyotch',
  '4reuminct',
  'gwy saludes',
  'inksteady',
  'cecelib',
  'mina v esguerra',
  'carlos bulosan',
  'severino reyes',
  'juan miguel severo',
  'beverly w siy',
  'beverly siy',
  'rene o villanueva',
  'virgilio s almario',
  'virgilio almario',
  'ninotchka rosca',
]);
const byFilipino = (authors: string[]) => authors.some((a) => FILIPINO_AUTHORS.has(plain(a)));
/** ISO codes for Tagalog and Filipino. */
export const FILIPINO_LANGUAGE_CODES = ['tl', 'tgl', 'fil'];
/** Open Library lists every edition's language; a long list means a book translated everywhere. */
const inTagalog = (languages: string[]) => languages.length <= 3 && languages.some((l) => FILIPINO_LANGUAGE_CODES.includes(l));

/** Reads Open Library's search.json; anything malformed is skipped. */
export function parseOpenLibrarySearch(payload: unknown): BookSearchResult[] {
  const docs = (payload as { docs?: unknown } | null)?.docs;
  if (!Array.isArray(docs)) return [];
  const out: BookSearchResult[] = [];
  for (const raw of docs) {
    if (!raw || typeof raw !== 'object') continue;
    const d = raw as Record<string, unknown>;
    const title = typeof d.title === 'string' ? d.title.trim().slice(0, 140) : '';
    if (typeof d.key !== 'string' || !title) continue;
    out.push({
      key: d.key,
      title,
      author: strings(d.author_name).slice(0, 2).join(', ').slice(0, 100).trim() || null,
      year: posInt(d.first_publish_year, 9999),
      totalPages: posInt(d.number_of_pages_median, MAX_PAGES),
      coverId: posInt(d.cover_i, 2_147_483_647),
      hardcoverId: null,
      coverUrl: null,
      genres: genresFromSubjects(strings(d.subject)),
      ...(byFilipino(strings(d.author_name)) || inTagalog(strings(d.language)) ? { filipino: true } : {}),
    });
  }
  return out;
}

/** The only shape a work key may take, so it is safe to put in an address. */
export const WORK_KEY_RE = /^\/works\/OL\d{1,12}W$/;
const MAX_DESCRIPTION = 1200;

/**
 * The description from an Open Library work, as plain text. They are written by volunteers in
 * loose Markdown, often with source links and lists of other editions after a dashed line.
 */
export function parseWorkDescription(payload: unknown): string | null {
  const raw = (payload as { description?: unknown } | null)?.description;
  const text = typeof raw === 'string' ? raw : (raw as { value?: unknown } | null | undefined)?.value;
  if (typeof text !== 'string') return null;
  const clean = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*-{4,}/)[0]!
    .replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, '')
    .replace(/\(?\[(source|description|publisher)[^\]]*\](\[[^\]]*\]|\([^)]*\))\)?/gi, '')
    .replace(/\[([^\]]+)\](\[[^\]]*\]|\([^)]*\))/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/(\*\*|__|\*)(?=\S)([^*_\n]+?)\1/g, '$2')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!clean) return null;
  if (clean.length <= MAX_DESCRIPTION) return clean;
  const cut = clean.slice(0, MAX_DESCRIPTION);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > MAX_DESCRIPTION / 2 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** Covers are only ever loaded from Hardcover's own picture hosts. */
export const HARDCOVER_COVER_RE =
  /^https:\/\/(assets\.hardcover\.app|storage\.googleapis\.com\/hardcover)\/[\w\-./%]{1,240}$/;

/** Reads Hardcover's search answer; anything malformed is skipped. */
export function parseHardcoverSearch(payload: unknown): BookSearchResult[] {
  const hits = (payload as { data?: { search?: { results?: { hits?: unknown } } } } | null)?.data?.search?.results?.hits;
  if (!Array.isArray(hits)) return [];
  const out: BookSearchResult[] = [];
  for (const hit of hits) {
    const d = (hit as { document?: Record<string, unknown> } | null)?.document;
    if (!d || typeof d !== 'object') continue;
    const id = posInt(Number(d.id), 2_147_483_647);
    const title = typeof d.title === 'string' ? d.title.trim().slice(0, 140) : '';
    if (!id || !title) continue;
    const cover = (d.image as { url?: unknown } | null | undefined)?.url;
    out.push({
      key: `hardcover:${id}`,
      title,
      author: strings(d.author_names).slice(0, 2).join(', ').slice(0, 100).trim() || null,
      year: posInt(d.release_year, 9999),
      totalPages: posInt(d.pages, MAX_PAGES),
      coverId: null,
      hardcoverId: id,
      coverUrl: typeof cover === 'string' && HARDCOVER_COVER_RE.test(cover) ? cover : null,
      genres: genresFromSubjects(strings(d.genres)),
      ...(byFilipino(strings(d.author_names)) ? { filipino: true } : {}),
    });
  }
  return out;
}

/**
 * One list from both catalogues. Books with every word she typed come first; among those, Filipino
 * books, then exact titles. The same book by the same author is shown once, with each copy filling
 * the other's gaps, and an authorless copy of a title already listed is left out.
 */
export function mergeBookResults(
  query: string,
  openLibrary: readonly BookSearchResult[],
  hardcover: readonly BookSearchResult[],
  max = 10
): BookSearchResult[] {
  const all: BookSearchResult[] = [];
  for (let i = 0; i < Math.max(openLibrary.length, hardcover.length); i++) {
    if (openLibrary[i]) all.push(openLibrary[i]!);
    if (hardcover[i]) all.push(hardcover[i]!);
  }
  const merged: BookSearchResult[] = [];
  for (const b of [...all.filter((x) => x.author), ...all.filter((x) => !x.author)]) {
    const same = findSameBook(merged, b.title, b.author);
    if (!same) {
      merged.push({ ...b });
      continue;
    }
    if (!b.author) continue;
    // Keep an Open Library key when there is one: it is how descriptions are found.
    if (WORK_KEY_RE.test(b.key) && !WORK_KEY_RE.test(same.key)) same.key = b.key;
    same.year ??= b.year;
    same.totalPages ??= b.totalPages;
    same.coverId ??= b.coverId;
    same.hardcoverId ??= b.hardcoverId;
    same.coverUrl ??= b.coverUrl;
    if (same.genres.length === 0) same.genres = b.genres;
    if (b.filipino) same.filipino = true;
  }
  const typed = plain(query);
  const words = typed.split(' ').filter(Boolean);
  const rank = (b: BookSearchResult) => {
    const text = plain(`${b.title} ${b.author ?? ''}`);
    return [
      words.filter((w) => !text.includes(w)).length,
      b.filipino ? 0 : 1,
      plain(b.title) === typed || plainTitle(b.title) === typed ? 0 : 1,
      all.findIndex((x) => x.key === b.key),
    ];
  };
  return merged
    .map((book) => ({ book, rank: rank(book) }))
    .sort((a, b) => a.rank.map((n, i) => n - b.rank[i]!).find((n) => n !== 0) ?? 0)
    .slice(0, max)
    .map((x) => x.book);
}

export function bookCoverUrl(coverId: number | null, size: 'M' | 'L' = 'M'): string | null {
  return posInt(coverId) ? `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg?default=false` : null;
}

const plain = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
/** Title without its subtitle, so "Atomic Habits: An Easy Way…" matches "Atomic Habits". */
const plainTitle = (t: string) => plain(t.split(':')[0]!) || plain(t);
/** Same title, or one of them just leaves out the subtitle. Numbered subtitles are volumes, so they count. */
const sameTitle = (a: string, b: string) => {
  if (plain(a) === plain(b)) return true;
  if (plainTitle(a) !== plainTitle(b)) return false;
  const subtitles = [a, b].map((t) => plain(t.split(':').slice(1).join(' '))).filter(Boolean);
  return subtitles.length === 1 && !/\d/.test(subtitles[0]!);
};

/** An author's names without initials, unless initials are all there is. */
const authorWords = (author: string | null) => {
  const words = plain(author ?? '').split(' ').filter(Boolean);
  const names = words.filter((w) => w.length > 1);
  return names.length > 0 ? names : words;
};

/** A book already on her shelves with the same title and, when both are known, the same author. */
export function findSameBook<T extends Pick<Book, 'title' | 'author'>>(
  books: readonly T[],
  title: string,
  author: string | null
): T | null {
  if (!plain(title)) return null;
  const words = new Set(authorWords(author));
  return (
    books.find((b) => {
      if (!sameTitle(b.title, title)) return false;
      const theirs = authorWords(b.author);
      return words.size === 0 || theirs.length === 0 || theirs.some((w) => words.has(w));
    }) ?? null
  );
}

const DAY_MS = 86_400_000;
const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
const ESTIMATE_WINDOW_DAYS = 14;
const ESTIMATE_MIN_DAYS = 3;

/**
 * The day she'd finish at her recent pace, or null when there isn't enough to go on (fewer than
 * three reading days in the last two weeks). Uses the middle day's pages, so one big catch-up
 * entry doesn't promise too much, and how often she reads.
 */
export function finishEstimate(
  book: Pick<Book, 'id' | 'status' | 'totalPages' | 'currentPage'>,
  logs: readonly ReadingLog[],
  today: string
): string | null {
  if (book.status !== 'reading' || !book.totalPages || book.currentPage >= book.totalPages) return null;
  const end = toMs(today);
  const from = end - (ESTIMATE_WINDOW_DAYS - 1) * DAY_MS;
  const recent = logs.filter(
    (l) => l.bookId === book.id && l.pages > 0 && toMs(l.date) >= from && toMs(l.date) <= end
  );
  if (recent.length < ESTIMATE_MIN_DAYS) return null;
  const pages = recent.map((l) => l.pages).sort((a, b) => a - b);
  const mid = pages.length >> 1;
  const typical = pages.length % 2 ? pages[mid]! : (pages[mid - 1]! + pages[mid]!) / 2;
  const elapsed = (end - Math.min(...recent.map((l) => toMs(l.date)))) / DAY_MS + 1;
  const perDay = typical * (recent.length / elapsed);
  const days = Math.max(1, Math.ceil((book.totalPages - book.currentPage) / perDay));
  return days > 365 ? null : new Date(end + days * DAY_MS).toISOString().slice(0, 10);
}
