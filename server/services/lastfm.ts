/**
 * Real listening-data candidates from Last.fm (free API key, read-only, no user login).
 * Returns [] on any problem so song suggestions never wait on or fail because of it.
 */
import { parseLastfmTracks, type PoolTrack } from '../../src/domain/songRanking.ts';

const LASTFM_URL = 'https://ws.audioscrobbler.com/2.0/';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 300;

const cache = new Map<string, { tracks: PoolTrack[]; expiresAt: number }>();

function remember(key: string, tracks: PoolTrack[]) {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { tracks, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function callLastfm(
  apiKey: string,
  params: Record<string, string>,
  timeoutMs: number
): Promise<PoolTrack[]> {
  const cacheKey = JSON.stringify(params);
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.tracks;

  const query = new URLSearchParams({ ...params, api_key: apiKey, format: 'json' });
  try {
    const res = await fetch(`${LASTFM_URL}?${query.toString()}`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return [];
    const tracks = parseLastfmTracks(await res.json());
    remember(cacheKey, tracks);
    return tracks;
  } catch {
    return [];
  }
}

export function fetchTagTopTracks(
  apiKey: string,
  tag: string,
  limit = 30,
  timeoutMs = 1200
): Promise<PoolTrack[]> {
  return callLastfm(apiKey, { method: 'tag.gettoptracks', tag, limit: String(limit) }, timeoutMs);
}

export function fetchSimilarTracks(
  apiKey: string,
  seed: PoolTrack,
  limit = 15,
  timeoutMs = 1200
): Promise<PoolTrack[]> {
  return callLastfm(
    apiKey,
    {
      method: 'track.getsimilar',
      track: seed.title,
      artist: seed.artist,
      autocorrect: '1',
      limit: String(limit),
    },
    timeoutMs
  );
}
