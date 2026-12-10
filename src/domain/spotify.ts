import { normalizeTrackText } from './songs';

export const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
] as const;

export const SPOTIFY_CALLBACK_PATH = '/spotify-callback';

export interface SpotifyTrackCandidate {
  id: string;
  uri: string;
  name: string;
  artists: Array<{ name: string }>;
  album: {
    name: string;
    images?: Array<{ url: string; width?: number }>;
  };
  duration_ms: number;
  external_urls?: { spotify?: string };
}

export interface ResolvedSpotifyTrack {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  artworkUrl: string | null;
  externalUrl: string;
}

const UNWANTED_VERSION_PATTERN =
  /\b(karaoke|instrumental|tribute|lullaby|piano cover|music box|8-bit|ringtone|parody|sped up|slowed|reverb|nightcore|lo-?fi cover)\b/i;

export function getSpotifyRedirectUri(origin: string): string {
  return `${origin.replace(/\/+$/, '')}${SPOTIFY_CALLBACK_PATH}`;
}

/**
 * Spotify deprecated `localhost` redirect URIs in Nov 2025 — local development
 * must use the explicit IPv4 loopback `http://127.0.0.1:<port>/spotify-callback`.
 */
export function isLocalhostAlias(hostname: string): boolean {
  return hostname.toLowerCase() === 'localhost';
}

export function toLoopbackUrl(href: string): string {
  try {
    const url = new URL(href);
    if (url.hostname.toLowerCase() === 'localhost') {
      url.hostname = '127.0.0.1';
    }
    return url.toString();
  } catch {
    return href.replace('://localhost', '://127.0.0.1');
  }
}

export function buildSpotifyAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
}): string {
  const qs = new URLSearchParams({
    response_type: 'code',
    client_id: params.clientId.trim(),
    scope: SPOTIFY_SCOPES.join(' '),
    redirect_uri: params.redirectUri,
    state: params.state,
    code_challenge_method: 'S256',
    code_challenge: params.codeChallenge,
  });
  return `https://accounts.spotify.com/authorize?${qs.toString()}`;
}

export function getPrimarySpotifyArtist(artist: string): string {
  return (
    artist
      .replace(/\s*(?:feat\.?|ft\.?|featuring|with|&|,|x)\s+.*/i, '')
      .trim() || artist.trim()
  );
}

export function scoreSpotifyTrackMatch(
  targetTitle: string,
  targetArtist: string,
  candidate: SpotifyTrackCandidate
): number {
  const normTargetTitle = normalizeTrackText(targetTitle);
  const normTargetArtist = normalizeTrackText(getPrimarySpotifyArtist(targetArtist));
  const normCandTitle = normalizeTrackText(candidate.name || '');
  const candArtistsJoined = (candidate.artists || []).map((a) => a.name).join(' ');
  const normCandArtist = normalizeTrackText(candArtistsJoined);

  let score = 0;

  if (normTargetTitle && normCandTitle === normTargetTitle) {
    score += 55;
  } else if (
    normTargetTitle &&
    (normCandTitle.includes(normTargetTitle) || normTargetTitle.includes(normCandTitle))
  ) {
    score += 32;
  }

  if (normTargetArtist) {
    const exactArtistHit = (candidate.artists || []).some(
      (a) => normalizeTrackText(a.name) === normTargetArtist
    );
    if (exactArtistHit) {
      score += 45;
    } else if (
      normCandArtist.includes(normTargetArtist) ||
      normTargetArtist.includes(normCandArtist)
    ) {
      score += 28;
    }
  }

  if (
    UNWANTED_VERSION_PATTERN.test(candidate.name || '') ||
    UNWANTED_VERSION_PATTERN.test(candArtistsJoined) ||
    UNWANTED_VERSION_PATTERN.test(candidate.album?.name || '')
  ) {
    score -= 60;
  }

  if (candidate.duration_ms >= 60_000) {
    score += 8;
  }

  return score;
}

export function pickBestSpotifyTrack(
  targetTitle: string,
  targetArtist: string,
  candidates: SpotifyTrackCandidate[],
  minScore = 30
): ResolvedSpotifyTrack | null {
  if (!candidates.length) return null;
  let best: SpotifyTrackCandidate | null = null;
  let bestScore = -Infinity;

  for (const item of candidates) {
    if (!item?.uri || !item?.name) continue;
    const score = scoreSpotifyTrackMatch(targetTitle, targetArtist, item);
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  if (!best || bestScore < minScore) return null;

  const images = best.album?.images ?? [];
  const preferredImage =
    images.find((img) => (img.width ?? 0) >= 280 && (img.width ?? 0) <= 400) ||
    images[0] ||
    null;

  return {
    id: best.id,
    uri: best.uri,
    title: best.name,
    artist: (best.artists || []).map((a) => a.name).join(', ') || targetArtist,
    album: best.album?.name || 'Single',
    durationMs: best.duration_ms || 210_000,
    artworkUrl: preferredImage?.url ?? null,
    externalUrl:
      best.external_urls?.spotify || `https://open.spotify.com/track/${encodeURIComponent(best.id)}`,
  };
}

export function clampFullSongClip(
  startSec: number,
  lengthSec: number,
  totalDurationSec: number
): { startSec: number; endSec: number; effectiveLengthSec: number } {
  const safeTotal = Math.max(10, Math.round(totalDurationSec));
  const effectiveLengthSec = Math.min(Math.max(5, Math.round(lengthSec)), safeTotal);
  const maxStart = Math.max(0, safeTotal - effectiveLengthSec);
  const clampedStart = Math.max(0, Math.min(maxStart, Math.round(startSec)));
  return {
    startSec: clampedStart,
    endSec: Math.min(safeTotal, clampedStart + effectiveLengthSec),
    effectiveLengthSec,
  };
}
