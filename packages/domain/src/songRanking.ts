/**
 * Song recommendation ranking. Pure functions, zero I/O.
 *
 * Accuracy comes from three signals combined, no model training needed:
 * - how highly the AI ranked the song for this diary entry,
 * - whether the song also appears in real listening data (Last.fm pool),
 * - your own history: artists you liked, attached, skipped or disliked,
 *   with extra weight when it happened under the same mood.
 */
import type { DiaryMood, SongEnergy } from './types.ts';
import { normalizeTrackText } from './songs';

export interface SongSignalInput {
  title: string;
  artist: string;
  mood?: string;
}

export interface TasteSignals {
  likedArtists: Map<string, number>;
  dislikedArtists: Map<string, number>;
  dislikedSongs: Set<string>;
}

export type CandidateOrigin = 'ai' | 'curated';

export interface RankableSong {
  title: string;
  artist: string;
  origin: CandidateOrigin;
  /** 0-based position in the AI's list (0 = best fit). */
  aiRank?: number;
  /** The AI picked it from the real listening-data pool. */
  fromListeningPool?: boolean;
  /** On this week's Philippines Top Songs chart (Instagram also favours popular audio). */
  isTrending?: boolean;
  hasPreview?: boolean;
}

export interface RankOptions {
  limit?: number;
  maxPerArtist?: number;
}

const LIKE_WEIGHT = 1;
const SAME_MOOD_LIKE_BONUS = 0.75;
const FAVORITE_ARTIST_WEIGHT = 0.6;
const DISLIKE_WEIGHT = 1;
const SKIP_WEIGHT = 0.25;
const TOP_LISTENED_ARTIST_WEIGHT = 1.2;
const OTHER_LISTENED_ARTIST_WEIGHT = 0.45;
const TOP_TRACK_ARTIST_WEIGHT = 0.3;
/** Trending no longer boosts diary matches (it pulled love songs into unrelated entries). */
const TRENDING_BONUS = 0;

/** Lowercase primary artist without "feat." guests, so "IV of Spades ft. X" == "IV of Spades". */
export function artistKey(artist: string): string {
  const primary = artist
    .replace(/\s+/g, ' ')
    .split(/,|\b(?:feat|ft|featuring)\.?| (?:&|x|with) /i)[0];
  return normalizeTrackText(primary || artist);
}

export function songKey(title: string, artist: string): string {
  return `${normalizeTrackText(title)}::${artistKey(artist)}`;
}

function bump(map: Map<string, number>, key: string, amount: number) {
  if (!key) return;
  map.set(key, (map.get(key) ?? 0) + amount);
}

/** Turns your saved reactions into per-artist weights for the current mood. */
export function buildTasteSignals(input: {
  mood: DiaryMood | string;
  likedSongs?: readonly SongSignalInput[];
  dislikedSongs?: readonly SongSignalInput[];
  skippedSongs?: readonly SongSignalInput[];
  favoriteArtists?: readonly string[];
  /** From your Spotify: top artists (most-played first) and top/recent tracks. */
  listening?: { topArtists?: readonly string[]; topTracks?: readonly SongSignalInput[] };
}): TasteSignals {
  const likedArtists = new Map<string, number>();
  const dislikedArtists = new Map<string, number>();
  const dislikedSongs = new Set<string>();

  for (const s of input.likedSongs ?? []) {
    const sameMood = s.mood && s.mood.toLowerCase() === String(input.mood).toLowerCase();
    bump(likedArtists, artistKey(s.artist), LIKE_WEIGHT + (sameMood ? SAME_MOOD_LIKE_BONUS : 0));
  }
  for (const a of input.favoriteArtists ?? []) {
    bump(likedArtists, artistKey(a), FAVORITE_ARTIST_WEIGHT);
  }
  (input.listening?.topArtists ?? []).forEach((a, idx) => {
    bump(
      likedArtists,
      artistKey(a),
      idx < 10 ? TOP_LISTENED_ARTIST_WEIGHT : OTHER_LISTENED_ARTIST_WEIGHT
    );
  });
  for (const t of input.listening?.topTracks ?? []) {
    bump(likedArtists, artistKey(t.artist), TOP_TRACK_ARTIST_WEIGHT);
  }
  for (const s of input.dislikedSongs ?? []) {
    bump(dislikedArtists, artistKey(s.artist), DISLIKE_WEIGHT);
    dislikedSongs.add(songKey(s.title, s.artist));
  }
  for (const s of input.skippedSongs ?? []) {
    bump(dislikedArtists, artistKey(s.artist), SKIP_WEIGHT);
  }
  return { likedArtists, dislikedArtists, dislikedSongs };
}

export function scoreSong(song: RankableSong, signals: TasteSignals): number {
  if (signals.dislikedSongs.has(songKey(song.title, song.artist))) return -Infinity;

  let score: number;
  if (song.origin === 'ai') {
    score = 10 - Math.min(song.aiRank ?? 11, 11) * 0.6;
    if (song.fromListeningPool) score += 1.5;
  } else {
    score = 3;
  }

  const key = artistKey(song.artist);
  const liked = signals.likedArtists.get(key) ?? 0;
  const disliked = signals.dislikedArtists.get(key) ?? 0;
  // Taste nudges a song up about one place at most; it never outranks a clearly better diary match.
  score += Math.min(1, liked * 0.5);
  score -= Math.min(6, disliked * 2.5);
  if (song.isTrending) score += TRENDING_BONUS;
  if (song.hasPreview) score += 0.4;
  return score;
}

/** Highest score first, at most `maxPerArtist` songs per artist so the list stays varied. */
export function rankSongs<T extends RankableSong>(
  songs: readonly T[],
  signals: TasteSignals,
  options: RankOptions = {}
): T[] {
  const limit = options.limit ?? 6;
  const maxPerArtist = options.maxPerArtist ?? 2;

  const scored = songs
    .map((song, idx) => ({ song, idx, score: scoreSong(song, signals) }))
    .filter((s) => Number.isFinite(s.score))
    .sort((a, b) => b.score - a.score || a.idx - b.idx);

  const out: T[] = [];
  const perArtist = new Map<string, number>();
  const seen = new Set<string>();
  const overflow: T[] = [];
  for (const { song } of scored) {
    const key = songKey(song.title, song.artist);
    if (seen.has(key)) continue;
    seen.add(key);
    const artist = artistKey(song.artist);
    if ((perArtist.get(artist) ?? 0) >= maxPerArtist) {
      overflow.push(song);
      continue;
    }
    perArtist.set(artist, (perArtist.get(artist) ?? 0) + 1);
    out.push(song);
    if (out.length >= limit) return out;
  }
  // Only relax the per-artist cap if there is nothing else to show.
  for (const song of overflow) {
    if (out.length >= limit) break;
    out.push(song);
  }
  return out;
}

/** Last.fm tags whose top tracks match each diary mood (real listener tagging). */
const MOOD_TAGS: Record<DiaryMood, string[]> = {
  Happy: ['happy', 'feel good'],
  Calm: ['chill', 'calm'],
  Excited: ['upbeat', 'energetic'],
  Grateful: ['feel good', 'uplifting'],
  Inspired: ['uplifting', 'motivation'],
  Tired: ['mellow', 'sleepy'],
  Anxious: ['calming', 'soothing'],
  Sad: ['sad', 'melancholy'],
  Frustrated: ['angsty', 'cathartic'],
  Yearning: ['longing', 'love songs'],
};

const LANGUAGE_TAGS: Record<string, string[]> = {
  OPM: ['opm', 'filipino'],
  Korean: ['k-indie', 'korean ballad'],
  Chinese: ['mandopop', 'chinese'],
  Japanese: ['j-pop', 'japanese'],
};

/**
 * Which Last.fm tags to pull candidates from. Western/mixed preferences use mood tags;
 * a single-language preference uses that language's tags (the AI then picks the
 * mood-matching songs out of that pool). Low energy nudges toward mellow tags.
 */
export function listeningPoolTags(input: {
  mood: DiaryMood;
  energy?: SongEnergy;
  languagePreference: string;
}): string[] {
  const moodTags = MOOD_TAGS[input.mood] ?? ['chill'];
  const languageTags = LANGUAGE_TAGS[input.languagePreference];
  if (languageTags) return languageTags;

  const tags = [...moodTags];
  if (input.languagePreference === 'All' || input.languagePreference === 'Mixed') {
    tags.push('opm');
  }
  if (input.energy === 'low' && !tags.includes('mellow')) tags.push('mellow');
  return tags.slice(0, 3);
}

export interface PoolTrack {
  title: string;
  artist: string;
}

/** Parses Last.fm `tag.getTopTracks` and `track.getSimilar` JSON into plain tracks. */
export function parseLastfmTracks(json: unknown): PoolTrack[] {
  const root = json as {
    tracks?: { track?: unknown };
    similartracks?: { track?: unknown };
  } | null;
  const raw = root?.tracks?.track ?? root?.similartracks?.track;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: PoolTrack[] = [];
  for (const item of list) {
    const t = item as { name?: unknown; artist?: { name?: unknown } | unknown };
    const title = typeof t?.name === 'string' ? t.name.trim() : '';
    const artistObj = t?.artist as { name?: unknown } | undefined;
    const artist =
      typeof artistObj?.name === 'string'
        ? artistObj.name.trim()
        : typeof t?.artist === 'string'
          ? (t.artist as string).trim()
          : '';
    if (title && artist) out.push({ title, artist });
  }
  return out;
}

/** Merges pools, removes duplicates and anything you disliked or already saw. */
export function buildListeningPool(
  pools: readonly PoolTrack[][],
  blockedSongKeys: ReadonlySet<string>,
  blockedTitles: ReadonlySet<string>,
  maxSize = 45
): PoolTrack[] {
  const out: PoolTrack[] = [];
  const seen = new Set<string>();
  // Interleave pools so every tag/seed contributes near the top.
  const longest = Math.max(0, ...pools.map((p) => p.length));
  for (let i = 0; i < longest && out.length < maxSize; i++) {
    for (const pool of pools) {
      const track = pool[i];
      if (!track) continue;
      const key = songKey(track.title, track.artist);
      if (seen.has(key) || blockedSongKeys.has(key)) continue;
      if (blockedTitles.has(normalizeTrackText(track.title))) continue;
      seen.add(key);
      out.push(track);
      if (out.length >= maxSize) break;
    }
  }
  return out;
}
