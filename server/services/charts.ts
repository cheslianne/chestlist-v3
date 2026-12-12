/**
 * Philippines Top Songs (Apple Music public feed) with 30s previews from the iTunes lookup API.
 * Cached for 6 hours; returns [] on any failure so it never blocks suggestions.
 */
import {
  parseAppleChartFeed,
  parseItunesLookup,
  type ChartEntry,
  type ItunesLookupInfo,
} from '../../src/domain/charts.ts';

export type TrendingTrack = ChartEntry & ItunesLookupInfo;

const FEED_URL = 'https://rss.marketingtools.apple.com/api/v2/ph/music/most-played/50/songs.json';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

let cached: { tracks: TrendingTrack[]; expiresAt: number } | null = null;
let inFlight: Promise<TrendingTrack[]> | null = null;

async function loadTrending(timeoutMs: number): Promise<TrendingTrack[]> {
  try {
    const feedRes = await fetch(FEED_URL, { signal: AbortSignal.timeout(timeoutMs) });
    if (!feedRes.ok) return [];
    const entries = parseAppleChartFeed(await feedRes.json());
    if (entries.length === 0) return [];

    let previews = new Map<string, ItunesLookupInfo>();
    try {
      const ids = entries.map((e) => e.appleId).join(',');
      const lookupRes = await fetch(
        `https://itunes.apple.com/lookup?country=PH&entity=song&id=${ids}`,
        { signal: AbortSignal.timeout(timeoutMs) }
      );
      if (lookupRes.ok) previews = parseItunesLookup(await lookupRes.json());
    } catch {
      // Chart still works without previews
    }

    return entries.map((e) => ({
      ...e,
      previewUrl: previews.get(e.appleId)?.previewUrl ?? null,
      durationMs: previews.get(e.appleId)?.durationMs ?? null,
      album: previews.get(e.appleId)?.album ?? null,
    }));
  } catch {
    return [];
  }
}

export async function getTrendingPh(timeoutMs = 2500): Promise<TrendingTrack[]> {
  if (cached && cached.expiresAt > Date.now()) return cached.tracks;
  if (!inFlight) {
    inFlight = loadTrending(timeoutMs).finally(() => {
      inFlight = null;
    });
  }
  const tracks = await inFlight;
  // Only cache real data, so a temporary outage is retried on the next request.
  if (tracks.length > 0) cached = { tracks, expiresAt: Date.now() + CACHE_TTL_MS };
  return tracks;
}
