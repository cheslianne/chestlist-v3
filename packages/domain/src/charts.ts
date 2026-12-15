/**
 * "Trending in the Philippines" from Apple Music's public Top Songs feed.
 * Pure parsing helpers, zero I/O.
 */
import type { CatalogSongLanguage } from './types.ts';

export interface ChartEntry {
  rank: number;
  appleId: string;
  title: string;
  artist: string;
  language: CatalogSongLanguage;
  artworkUrl: string | null;
  url: string | null;
}

export interface ItunesLookupInfo {
  previewUrl: string | null;
  durationMs: number | null;
  album: string | null;
}

/** Guesses the language from Apple's genre labels; "Global" when the genre doesn't say. */
export function languageFromAppleGenres(genres: readonly string[]): CatalogSongLanguage {
  const g = genres.map((x) => x.toLowerCase());
  if (g.some((x) => x.includes('opm') || x.includes('pinoy') || x.includes('filipino')))
    return 'OPM';
  if (g.some((x) => x.includes('k-pop') || x.includes('korean'))) return 'Korean';
  if (g.some((x) => x.includes('j-pop') || x.includes('anime') || x.includes('japanese'))) {
    return 'Japanese';
  }
  if (g.some((x) => x.includes('mandopop') || x.includes('c-pop') || x.includes('chinese'))) {
    return 'Chinese';
  }
  return 'Global';
}

/** Parses `rss.marketingtools.apple.com/api/v2/<country>/music/most-played/<n>/songs.json`. */
export function parseAppleChartFeed(json: unknown): ChartEntry[] {
  const results = (json as { feed?: { results?: unknown } } | null)?.feed?.results;
  if (!Array.isArray(results)) return [];
  const out: ChartEntry[] = [];
  for (const raw of results) {
    const r = raw as {
      id?: unknown;
      name?: unknown;
      artistName?: unknown;
      artworkUrl100?: unknown;
      url?: unknown;
      genres?: unknown;
    };
    if (
      typeof r?.id !== 'string' ||
      typeof r.name !== 'string' ||
      typeof r.artistName !== 'string'
    ) {
      continue;
    }
    const genres = Array.isArray(r.genres)
      ? r.genres
          .map((g) => (g as { name?: unknown })?.name)
          .filter((n): n is string => typeof n === 'string')
      : [];
    out.push({
      rank: out.length + 1,
      appleId: r.id,
      title: r.name.trim(),
      artist: r.artistName.trim(),
      language: languageFromAppleGenres(genres),
      artworkUrl: typeof r.artworkUrl100 === 'string' ? r.artworkUrl100 : null,
      url: typeof r.url === 'string' ? r.url : null,
    });
  }
  return out;
}

/** Parses `itunes.apple.com/lookup?id=...` into preview info keyed by Apple id. */
export function parseItunesLookup(json: unknown): Map<string, ItunesLookupInfo> {
  const map = new Map<string, ItunesLookupInfo>();
  const results = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return map;
  for (const raw of results) {
    const r = raw as {
      trackId?: unknown;
      previewUrl?: unknown;
      trackTimeMillis?: unknown;
      collectionName?: unknown;
    };
    if (typeof r?.trackId !== 'number') continue;
    map.set(String(r.trackId), {
      previewUrl: typeof r.previewUrl === 'string' && r.previewUrl ? r.previewUrl : null,
      durationMs: typeof r.trackTimeMillis === 'number' ? r.trackTimeMillis : null,
      album: typeof r.collectionName === 'string' ? r.collectionName : null,
    });
  }
  return map;
}
