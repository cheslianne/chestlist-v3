/**
 * Curated REAL OPM & Western song catalog + mood matching helpers.
 * Zero I/O — used both as offline fallback and as live seed candidates verified against
 * iTunes / Deezer public search APIs for real album art and playable 30-second audio previews.
 */

import type { AiTasteProfile, CatalogSong, DiaryMood, SongEnergy } from './types.ts';

export interface LiveTrackHit {
  provider: 'itunes' | 'deezer';
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  previewUrl: string | null;
  artworkUrl: string | null;
  externalUrl: string | null;
}

export const DEFAULT_AI_TASTE_PROFILE: AiTasteProfile = {
  favoriteArtists: [],
  favoriteGenres: [],
  favoriteSongs: [],
  avoidVibes: [],
  personalContext: '',
  updatedAt: 0,
};

export const CURATED_ARTIST_SUGGESTIONS: readonly string[] = [
  'Cup of Joe',
  'Maki',
  'Dionela',
  'Ben&Ben',
  'Arthur Nery',
  'TJ Monterde',
  'BINI',
  'Over October',
  'Lola Amour',
  'Laufey',
  'NIKI',
  'Taylor Swift',
  'Billie Eilish',
  'beabadoobee',
  'SZA',
  'Daniel Caesar',
  'keshi',
  'Sabrina Carpenter',
  'IU',
  'NewJeans',
  'wave to earth',
  'SEVENTEEN',
  'DAY6',
  '10CM',
  'DEAN',
  'Colde',
  'Jay Chou',
  'Eric Chou',
  'Accusefive',
  'Sunset Rollercoaster',
  'JJ Lin',
  'Zhou Shen',
  'Fujii Kaze',
  'YOASOBI',
];

export const CURATED_GENRE_SUGGESTIONS: readonly string[] = [
  'OPM Indie',
  'Kilig / Soft Romance',
  'Pinoy R&B',
  'K-Pop',
  'K-R&B / K-Indie',
  'K-Drama OST',
  'Mandopop / C-Pop',
  'C-Indie / Taiwanese Indie',
  'J-Pop / City Pop',
  'Bedroom Pop',
  'Sad-Girl Indie',
  'Cozy Acoustic',
  'Alternative R&B',
  'Dream Pop',
  'Late-Night Lo-Fi',
];

export function buildSpotifySearchUrl(title: string, artist: string): string {
  const query = encodeURIComponent(`${title} ${artist}`.trim());
  return `https://open.spotify.com/search/${query}`;
}

export function normalizeTrackText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\((?:feat\.?|ft\.?|featuring|with|remastered|official|single|version|deluxe)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(?:feat\.?|ft\.?|featuring)\b.*/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BOOTLEG_NOISE_RE =
  /\b(karaoke|instrumental|lullaby|music box|piano cover|acoustic cover|guitar cover|tribute|8-?bit|ringtone|in the style of|originally performed|made famous by|sped up|slowed|reverb|nightcore|cover version|backing track)\b/i;

export function scoreLiveTrackMatch(
  candidateTitle: string,
  candidateArtist: string,
  hit: Pick<LiveTrackHit, 'title' | 'artist' | 'album' | 'previewUrl'>
): number {
  const wantTitle = normalizeTrackText(candidateTitle);
  const wantArtist = normalizeTrackText(candidateArtist);
  const hitTitle = normalizeTrackText(hit.title);
  const hitArtist = normalizeTrackText(hit.artist);

  if (!wantTitle || !hitTitle) return -100;

  let score = 0;

  // Title matching
  if (hitTitle === wantTitle) {
    score += 50;
  } else if (hitTitle.startsWith(wantTitle) || wantTitle.startsWith(hitTitle)) {
    score += 34;
  } else {
    const wantTokens = wantTitle.split(' ').filter((t) => t.length > 1);
    const hitTokens = new Set(hitTitle.split(' '));
    const overlap = wantTokens.filter((t) => hitTokens.has(t)).length;
    if (wantTokens.length > 0) {
      const ratio = overlap / wantTokens.length;
      if (ratio >= 0.75) score += 26;
      else if (ratio >= 0.5) score += 12;
      else score -= 35;
    }
  }

  // Artist matching
  if (wantArtist && hitArtist) {
    if (hitArtist === wantArtist || hitArtist.includes(wantArtist) || wantArtist.includes(hitArtist)) {
      score += 45;
    } else {
      const wantArtistTokens = wantArtist.split(' ').filter((t) => t.length > 1);
      const hitArtistTokens = new Set(hitArtist.split(' '));
      const overlap = wantArtistTokens.filter((t) => hitArtistTokens.has(t)).length;
      if (wantArtistTokens.length > 0 && overlap > 0) {
        score += Math.round((overlap / wantArtistTokens.length) * 30);
      } else {
        score -= 40;
      }
    }
  }

  // Penalize karaoke/covers/bootlegs unless the requested title itself contains those words
  const combinedHitMeta = `${hit.title} ${hit.artist} ${hit.album}`;
  if (BOOTLEG_NOISE_RE.test(combinedHitMeta) && !BOOTLEG_NOISE_RE.test(`${candidateTitle} ${candidateArtist}`)) {
    score -= 90;
  }

  // Strongly prefer playable 30-second audio previews
  if (hit.previewUrl) {
    score += 32;
  }

  return score;
}

export function pickBestLiveTrackMatch<T extends Pick<LiveTrackHit, 'title' | 'artist' | 'album' | 'previewUrl'>>(
  candidateTitle: string,
  candidateArtist: string,
  hits: readonly T[],
  minScore = 35
): T | null {
  let bestHit: T | null = null;
  let bestScore = minScore - 1;

  for (const hit of hits) {
    const s = scoreLiveTrackMatch(candidateTitle, candidateArtist, hit);
    if (s > bestScore) {
      bestScore = s;
      bestHit = hit;
    }
  }

  return bestHit;
}

export function parsePastedFavorites(raw: string, maxItems = 40): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const line of raw.split(/[\n,;]+/)) {
    const cleaned = line
      .replace(/^\s*(?:\d+[.)]\s*|[-*•]\s*)/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
    if (!cleaned || cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }

  return out;
}

export function normalizeAiTasteProfile(raw: unknown): AiTasteProfile {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AI_TASTE_PROFILE };
  }
  const obj = raw as Record<string, unknown>;
  const cleanList = (val: unknown, max: number): string[] => {
    if (!Array.isArray(val)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of val) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim().slice(0, 80);
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(trimmed);
      if (out.length >= max) break;
    }
    return out;
  };

  return {
    favoriteArtists: cleanList(obj.favoriteArtists, 30),
    favoriteGenres: cleanList(obj.favoriteGenres, 20),
    favoriteSongs: cleanList(obj.favoriteSongs, 40),
    avoidVibes: cleanList(obj.avoidVibes, 20),
    personalContext:
      typeof obj.personalContext === 'string' ? obj.personalContext.trim().slice(0, 500) : '',
    updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0,
  };
}

export const CURATED_REAL_SONGS: readonly CatalogSong[] = [
  // Yearning / Missing Someone (OPM & Western)
  {
    id: 'real-multo-cup-of-joe',
    title: 'Multo',
    artist: 'Cup of Joe',
    album: 'Silakbo',
    durationMs: 237000,
    energy: 'low',
    moods: ['Yearning', 'Sad'],
    language: 'OPM',
    whyItFits: 'Hauntingly tender OPM indie ballad for missing someone who lingers in your thoughts.',
    coverColor: '#D9C5CE',
    externalUrl: buildSpotifySearchUrl('Multo', 'Cup of Joe'),
    provider: 'curated',
  },
  {
    id: 'real-tingin-cup-of-joe',
    title: 'Tingin',
    artist: 'Cup of Joe & Janine Teñoso',
    album: 'Tingin',
    durationMs: 222000,
    energy: 'medium',
    moods: ['Yearning', 'Happy', 'Calm'],
    language: 'OPM',
    whyItFits: 'Warm, fluttering OPM duet about quiet longing and soft affection.',
    coverColor: '#EBD3C5',
    externalUrl: buildSpotifySearchUrl('Tingin', 'Cup of Joe Janine Tenoso'),
    provider: 'curated',
  },
  {
    id: 'real-pagsamo-arthur-nery',
    title: 'Pagsamo',
    artist: 'Arthur Nery',
    album: 'Pagsamo',
    durationMs: 297000,
    energy: 'low',
    moods: ['Yearning', 'Sad'],
    language: 'OPM',
    whyItFits: 'Soulful acoustic OPM track capturing deep longing and vulnerability.',
    coverColor: '#DEC9C1',
    externalUrl: buildSpotifySearchUrl('Pagsamo', 'Arthur Nery'),
    provider: 'curated',
  },
  {
    id: 'real-kathang-isip-ben-and-ben',
    title: 'Kathang Isip',
    artist: 'Ben&Ben',
    album: 'Kathang Isip',
    durationMs: 318000,
    energy: 'low',
    moods: ['Yearning', 'Sad', 'Calm'],
    language: 'OPM',
    whyItFits: 'Gentle folk-pop reflection for wistful nights and quiet memories.',
    coverColor: '#D2DCE2',
    externalUrl: buildSpotifySearchUrl('Kathang Isip', 'Ben&Ben'),
    provider: 'curated',
  },
  {
    id: 'real-sining-dionela',
    title: 'Sining',
    artist: 'Dionela (feat. Jay R)',
    album: 'Sining',
    durationMs: 214000,
    energy: 'medium',
    moods: ['Yearning', 'Happy', 'Grateful'],
    language: 'OPM',
    whyItFits: 'Smooth R&B-infused OPM love song full of warm devotion.',
    coverColor: '#EFE0CA',
    externalUrl: buildSpotifySearchUrl('Sining', 'Dionela'),
    provider: 'curated',
  },
  {
    id: 'real-palagi-tj-monterde',
    title: 'Palagi',
    artist: 'TJ Monterde',
    album: 'Palagi',
    durationMs: 219000,
    energy: 'low',
    moods: ['Grateful', 'Yearning', 'Calm'],
    language: 'OPM',
    whyItFits: 'Sincere acoustic OPM serenade about choosing someone through every season.',
    coverColor: '#E8D9C5',
    externalUrl: buildSpotifySearchUrl('Palagi', 'TJ Monterde'),
    provider: 'curated',
  },
  {
    id: 'real-dilaw-maki',
    title: 'Dilaw',
    artist: 'Maki',
    album: 'Dilaw',
    durationMs: 192000,
    energy: 'high',
    moods: ['Happy', 'Excited', 'Inspired'],
    language: 'OPM',
    whyItFits: 'Bright, sunlit OPM anthem for joyful breakthroughs and feel-good moments.',
    coverColor: '#F3DFB1',
    externalUrl: buildSpotifySearchUrl('Dilaw', 'Maki'),
    provider: 'curated',
  },
  {
    id: 'real-pasilyo-sunkissed-lola',
    title: 'Pasilyo',
    artist: 'SunKissed Lola',
    album: 'Pasilyo',
    durationMs: 270000,
    energy: 'medium',
    moods: ['Grateful', 'Happy', 'Yearning'],
    language: 'OPM',
    whyItFits: 'Lush romantic OPM favorite full of warmth and heartfelt gratitude.',
    coverColor: '#E5D3DC',
    externalUrl: buildSpotifySearchUrl('Pasilyo', 'SunKissed Lola'),
    provider: 'curated',
  },
  {
    id: 'real-leaves-ben-and-ben',
    title: 'Leaves',
    artist: 'Ben&Ben',
    album: 'Limasawa Street',
    durationMs: 312000,
    energy: 'low',
    moods: ['Calm', 'Tired', 'Anxious', 'Sad'],
    language: 'OPM',
    whyItFits: 'Reassuring acoustic hug reminding you that all will be alright in time.',
    coverColor: '#D6E2CE',
    externalUrl: buildSpotifySearchUrl('Leaves', 'Ben&Ben'),
    provider: 'curated',
  },
  {
    id: 'real-tahanan-adie',
    title: 'Tahanan',
    artist: 'Adie',
    album: 'Senaryo',
    durationMs: 293000,
    energy: 'low',
    moods: ['Calm', 'Grateful', 'Yearning'],
    language: 'OPM',
    whyItFits: 'Cozy OPM acoustic ballad about finding comfort and peace.',
    coverColor: '#EBDAC8',
    externalUrl: buildSpotifySearchUrl('Tahanan', 'Adie'),
    provider: 'curated',
  },
  {
    id: 'real-paubaya-moira',
    title: 'Paubaya',
    artist: 'Moira Dela Torre',
    album: 'Patawad',
    durationMs: 281000,
    energy: 'low',
    moods: ['Sad', 'Tired', 'Yearning'],
    language: 'OPM',
    whyItFits: 'Quiet piano-led OPM ballad for letting go and releasing heavy feelings.',
    coverColor: '#D9D5E6',
    externalUrl: buildSpotifySearchUrl('Paubaya', 'Moira Dela Torre'),
    provider: 'curated',
  },
  {
    id: 'real-kapit-armia',
    title: 'Umaasa',
    artist: 'Calein',
    album: 'Umaasa',
    durationMs: 335000,
    energy: 'medium',
    moods: ['Yearning', 'Calm', 'Frustrated'],
    language: 'OPM',
    whyItFits: 'Dreamy late-night OPM indie groove for unspoken thoughts and longing.',
    coverColor: '#CBD8E2',
    externalUrl: buildSpotifySearchUrl('Umaasa', 'Calein'),
    provider: 'curated',
  },
  {
    id: 'real-karera-bini',
    title: 'Karera',
    artist: 'BINI',
    album: 'Talaarawan',
    durationMs: 229000,
    energy: 'high',
    moods: ['Inspired', 'Excited', 'Anxious', 'Tired'],
    language: 'OPM',
    whyItFits: 'Uplifting P-pop reminder that life is not a race — go at your own pace.',
    coverColor: '#F3D2DE',
    externalUrl: buildSpotifySearchUrl('Karera', 'BINI'),
    provider: 'curated',
  },
  {
    id: 'real-pantropiko-bini',
    title: 'Pantropiko',
    artist: 'BINI',
    album: 'Talaarawan',
    durationMs: 225000,
    energy: 'high',
    moods: ['Happy', 'Excited'],
    language: 'OPM',
    whyItFits: 'Sunny, upbeat P-pop bop to match celebratory high-energy days.',
    coverColor: '#F5DFC2',
    externalUrl: buildSpotifySearchUrl('Pantropiko', 'BINI'),
    provider: 'curated',
  },
  {
    id: 'real-uhaw-dilaw',
    title: 'Uhaw (Tayong Lahat)',
    artist: 'Dilaw',
    album: 'Sansinukob',
    durationMs: 241000,
    energy: 'medium',
    moods: ['Frustrated', 'Yearning', 'Inspired'],
    language: 'OPM',
    whyItFits: 'Raw, cathartic OPM rock ballad for intense feelings that need space to breathe.',
    coverColor: '#E5CFC3',
    externalUrl: buildSpotifySearchUrl('Uhaw', 'Dilaw'),
    provider: 'curated',
  },

  // Western Favorites (Matching Moods & Vibes)
  {
    id: 'real-from-the-start-laufey',
    title: 'From The Start',
    artist: 'Laufey',
    album: 'Bewitched',
    durationMs: 169000,
    energy: 'medium',
    moods: ['Yearning', 'Happy', 'Calm'],
    language: 'Western',
    whyItFits: 'Warm bossa-nova jazz charm for soft crushes and gentle daydreaming.',
    coverColor: '#DFD2E3',
    externalUrl: buildSpotifySearchUrl('From The Start', 'Laufey'),
    provider: 'curated',
  },
  {
    id: 'real-birds-of-a-feather-billie',
    title: 'BIRDS OF A FEATHER',
    artist: 'Billie Eilish',
    album: 'HIT ME HARD AND SOFT',
    durationMs: 210000,
    energy: 'medium',
    moods: ['Yearning', 'Happy', 'Grateful'],
    language: 'Western',
    whyItFits: 'Glowing, tender indie-pop anthem about sticking together through everything.',
    coverColor: '#CBDDE8',
    externalUrl: buildSpotifySearchUrl('BIRDS OF A FEATHER', 'Billie Eilish'),
    provider: 'curated',
  },
  {
    id: 'real-oceans-and-engines-niki',
    title: 'Oceans & Engines',
    artist: 'NIKI',
    album: 'Nicole',
    durationMs: 336000,
    energy: 'low',
    moods: ['Yearning', 'Sad'],
    language: 'Western',
    whyItFits: 'Heartfelt storytelling ballad for aching distance and tender memories.',
    coverColor: '#D6D9E8',
    externalUrl: buildSpotifySearchUrl('Oceans & Engines', 'NIKI'),
    provider: 'curated',
  },
  {
    id: 'real-lowkey-niki',
    title: 'lowkey',
    artist: 'NIKI',
    album: 'wanna take this downtown?',
    durationMs: 171000,
    energy: 'medium',
    moods: ['Yearning', 'Calm', 'Happy'],
    language: 'Western',
    whyItFits: 'Silky R&B-pop vibe for quiet butterflies and late-night thoughts.',
    coverColor: '#EBD3DC',
    externalUrl: buildSpotifySearchUrl('lowkey', 'NIKI'),
    provider: 'curated',
  },
  {
    id: 'real-that-s-so-true-gracie',
    title: "That's So True",
    artist: 'Gracie Abrams',
    album: 'The Secret of Us (Deluxe)',
    durationMs: 166000,
    energy: 'high',
    moods: ['Frustrated', 'Yearning', 'Excited'],
    language: 'Western',
    whyItFits: 'Cathartic sing-along indie-pop when emotions are running high.',
    coverColor: '#E8CBC6',
    externalUrl: buildSpotifySearchUrl("That's So True", 'Gracie Abrams'),
    provider: 'curated',
  },
  {
    id: 'real-best-part-daniel-caesar',
    title: 'Best Part',
    artist: 'Daniel Caesar (feat. H.E.R.)',
    album: 'Freudian',
    durationMs: 209000,
    energy: 'low',
    moods: ['Grateful', 'Calm', 'Happy'],
    language: 'Western',
    whyItFits: 'Velvety acoustic R&B celebrating calm gratitude and love.',
    coverColor: '#E6DCCE',
    externalUrl: buildSpotifySearchUrl('Best Part', 'Daniel Caesar H.E.R.'),
    provider: 'curated',
  },
  {
    id: 'real-vienna-billy-joel',
    title: 'Vienna',
    artist: 'Billy Joel',
    album: 'The Stranger',
    durationMs: 214000,
    energy: 'low',
    moods: ['Anxious', 'Tired', 'Calm', 'Inspired'],
    language: 'Western',
    whyItFits: 'Timeless piano comfort reminding you to slow down — you’re doing fine.',
    coverColor: '#D8DFD5',
    externalUrl: buildSpotifySearchUrl('Vienna', 'Billy Joel'),
    provider: 'curated',
  },
  {
    id: 'real-good-days-sza',
    title: 'Good Days',
    artist: 'SZA',
    album: 'SOS',
    durationMs: 279000,
    energy: 'medium',
    moods: ['Calm', 'Inspired', 'Grateful', 'Tired'],
    language: 'Western',
    whyItFits: 'Breezy, grounding R&B for holding onto hope and peaceful headspace.',
    coverColor: '#D2E2D8',
    externalUrl: buildSpotifySearchUrl('Good Days', 'SZA'),
    provider: 'curated',
  },
  {
    id: 'real-daylight-taylor-swift',
    title: 'Daylight',
    artist: 'Taylor Swift',
    album: 'Lover',
    durationMs: 293000,
    energy: 'medium',
    moods: ['Grateful', 'Inspired', 'Happy', 'Calm'],
    language: 'Western',
    whyItFits: 'Warm golden-hour pop reflecting peace, growth, and clarity.',
    coverColor: '#F3DFC8',
    externalUrl: buildSpotifySearchUrl('Daylight', 'Taylor Swift'),
    provider: 'curated',
  },
  {
    id: 'real-easily-bruno-major',
    title: 'Easily',
    artist: 'Bruno Major',
    album: 'A Song For Every Moon',
    durationMs: 209000,
    energy: 'low',
    moods: ['Tired', 'Calm', 'Sad'],
    language: 'Western',
    whyItFits: 'Slow, warm guitar ballad perfect for unwinding after a long day.',
    coverColor: '#DFD8D0',
    externalUrl: buildSpotifySearchUrl('Easily', 'Bruno Major'),
    provider: 'curated',
  },
  {
    id: 'real-drunk-keshi',
    title: 'drunk',
    artist: 'keshi',
    album: 'always',
    durationMs: 229000,
    energy: 'low',
    moods: ['Tired', 'Anxious', 'Sad', 'Yearning'],
    language: 'Western',
    whyItFits: 'Quiet late-night acoustic lo-fi for tender reflection.',
    coverColor: '#D5D8E2',
    externalUrl: buildSpotifySearchUrl('drunk', 'keshi'),
    provider: 'curated',
  },
  {
    id: 'real-breathe-taylor-swift',
    title: 'this is me trying',
    artist: 'Taylor Swift',
    album: 'folklore',
    durationMs: 195000,
    energy: 'low',
    moods: ['Anxious', 'Frustrated', 'Tired', 'Sad'],
    language: 'Western',
    whyItFits: 'Gentle, validating ballad for days when simply showing up takes everything.',
    coverColor: '#DCD9D4',
    externalUrl: buildSpotifySearchUrl('this is me trying', 'Taylor Swift'),
    provider: 'curated',
  },
  {
    id: 'real-glue-song-beabadoobee',
    title: 'Glue Song',
    artist: 'beabadoobee',
    album: 'Glue Song - Single',
    durationMs: 135000,
    energy: 'low',
    moods: ['Yearning', 'Happy', 'Calm', 'Grateful'],
    language: 'Western',
    whyItFits: 'Soft, sweet acoustic bedroom-pop confession for missing someone warmly.',
    coverColor: '#F1DFDA',
    externalUrl: buildSpotifySearchUrl('Glue Song', 'beabadoobee'),
    provider: 'curated',
  },
  {
    id: 'real-seasons-wave-to-earth',
    title: 'seasons',
    artist: 'wave to earth',
    album: 'summer flows 0.02',
    durationMs: 256000,
    energy: 'low',
    moods: ['Yearning', 'Calm', 'Grateful'],
    language: 'Western',
    whyItFits: 'Dreamy indie love ballad for quiet devotion and soft longing.',
    coverColor: '#D6E0DC',
    externalUrl: buildSpotifySearchUrl('seasons', 'wave to earth'),
    provider: 'curated',
  },
  {
    id: 'real-snooze-sza',
    title: 'Snooze',
    artist: 'SZA',
    album: 'SOS',
    durationMs: 201000,
    energy: 'medium',
    moods: ['Yearning', 'Calm', 'Happy'],
    language: 'Western',
    whyItFits: 'Velvety R&B groove about never wanting to miss a moment with someone you adore.',
    coverColor: '#DCE2EC',
    externalUrl: buildSpotifySearchUrl('Snooze', 'SZA'),
    provider: 'curated',
  },
  {
    id: 'real-saturn-sza',
    title: 'Saturn',
    artist: 'SZA',
    album: 'SOS Deluxe: LANA',
    durationMs: 186000,
    energy: 'low',
    moods: ['Tired', 'Anxious', 'Calm', 'Inspired'],
    language: 'Western',
    whyItFits: 'Floating atmospheric R&B for catching your breath and hoping for lighter days.',
    coverColor: '#D8D6E8',
    externalUrl: buildSpotifySearchUrl('Saturn', 'SZA'),
    provider: 'curated',
  },
  {
    id: 'real-lover-taylor-swift',
    title: 'Lover',
    artist: 'Taylor Swift',
    album: 'Lover',
    durationMs: 221000,
    energy: 'low',
    moods: ['Yearning', 'Grateful', 'Happy', 'Calm'],
    language: 'Western',
    whyItFits: 'Romantic slow-dance ballad full of cozy affection and warmth.',
    coverColor: '#F3DCE4',
    externalUrl: buildSpotifySearchUrl('Lover', 'Taylor Swift'),
    provider: 'curated',
  },
  {
    id: 'real-misteryoso-cup-of-joe',
    title: 'Misteryoso',
    artist: 'Cup of Joe',
    album: 'Misteryoso',
    durationMs: 226000,
    energy: 'medium',
    moods: ['Yearning', 'Happy', 'Excited'],
    language: 'OPM',
    whyItFits: 'Kilig, fluttering OPM indie-pop about being quietly drawn to someone special.',
    coverColor: '#ECD7D0',
    externalUrl: buildSpotifySearchUrl('Misteryoso', 'Cup of Joe'),
    provider: 'curated',
  },
  {
    id: 'real-ikot-over-october',
    title: 'Ikot',
    artist: 'Over October',
    album: 'Ikot',
    durationMs: 251000,
    energy: 'medium',
    moods: ['Yearning', 'Calm', 'Happy'],
    language: 'OPM',
    whyItFits: 'Soft, swaying Pinoy indie track about someone constantly spinning in your head.',
    coverColor: '#E5DCCF',
    externalUrl: buildSpotifySearchUrl('Ikot', 'Over October'),
    provider: 'curated',
  },
  {
    id: 'real-raining-in-manila-lola-amour',
    title: 'Raining in Manila',
    artist: 'Lola Amour',
    album: 'Raining in Manila',
    durationMs: 288000,
    energy: 'medium',
    moods: ['Yearning', 'Calm', 'Tired'],
    language: 'OPM',
    whyItFits: 'Breezy city-pop OPM classic about checking in on someone you miss from afar.',
    coverColor: '#D6DFEA',
    externalUrl: buildSpotifySearchUrl('Raining in Manila', 'Lola Amour'),
    provider: 'curated',
  },
  {
    id: 'real-espresso-sabrina-carpenter',
    title: 'Espresso',
    artist: 'Sabrina Carpenter',
    album: "Short n' Sweet",
    durationMs: 175000,
    energy: 'high',
    moods: ['Happy', 'Excited', 'Inspired'],
    language: 'Western',
    whyItFits: 'Playful, confident pop pick-me-up to celebrate good energy.',
    coverColor: '#EFE3D1',
    externalUrl: buildSpotifySearchUrl('Espresso', 'Sabrina Carpenter'),
    provider: 'curated',
  },
  // Korean (K-Pop / K-Indie / K-R&B / K-Drama OST)
  {
    id: 'real-love-wins-all-iu',
    title: 'Love wins all',
    artist: 'IU',
    album: 'The Winning',
    durationMs: 271000,
    energy: 'low',
    moods: ['Yearning', 'Sad', 'Grateful'],
    language: 'Korean',
    whyItFits: 'Cinematic, deeply tender Korean ballad about holding onto love through everything.',
    coverColor: '#E5D5DF',
    externalUrl: buildSpotifySearchUrl('Love wins all', 'IU'),
    provider: 'curated',
  },
  {
    id: 'real-ditto-newjeans',
    title: 'Ditto',
    artist: 'NewJeans',
    album: 'OMG',
    durationMs: 185000,
    energy: 'medium',
    moods: ['Yearning', 'Calm', 'Happy'],
    language: 'Korean',
    whyItFits: 'Dreamy, nostalgic K-Pop groove about wanting someone to feel the exact same way.',
    coverColor: '#D6DFEA',
    externalUrl: buildSpotifySearchUrl('Ditto', 'NewJeans'),
    provider: 'curated',
  },
  {
    id: 'real-spring-snow-10cm',
    title: 'Spring Snow',
    artist: '10CM',
    album: 'Lovely Runner OST',
    durationMs: 201000,
    energy: 'medium',
    moods: ['Yearning', 'Happy', 'Grateful'],
    language: 'Korean',
    whyItFits: 'Warm, fluttering K-Drama OST capturing sweet longing and soft butterflies.',
    coverColor: '#F3DFE5',
    externalUrl: buildSpotifySearchUrl('Spring Snow', '10CM'),
    provider: 'curated',
  },
  {
    id: 'real-wa-r-r-colde',
    title: 'WA-R-R',
    artist: 'Colde',
    album: 'Love Part 1',
    durationMs: 204000,
    energy: 'low',
    moods: ['Yearning', 'Calm', 'Tired'],
    language: 'Korean',
    whyItFits: 'Soft, intimate K-R&B track for quiet late-night missing-you feelings.',
    coverColor: '#DED4DF',
    externalUrl: buildSpotifySearchUrl('WA-R-R', 'Colde'),
    provider: 'curated',
  },
  {
    id: 'real-instagram-dean',
    title: 'instagram',
    artist: 'DEAN',
    album: 'instagram - Single',
    durationMs: 255000,
    energy: 'low',
    moods: ['Tired', 'Anxious', 'Sad', 'Frustrated'],
    language: 'Korean',
    whyItFits: 'Honest midnight K-R&B for scrolling, overthinking, and needing a breather.',
    coverColor: '#D4D9E2',
    externalUrl: buildSpotifySearchUrl('instagram', 'DEAN'),
    provider: 'curated',
  },
  {
    id: 'real-every-day-every-moment-paul-kim',
    title: 'Every day, Every Moment',
    artist: 'Paul Kim',
    album: 'Should We Kiss First? OST',
    durationMs: 210000,
    energy: 'low',
    moods: ['Grateful', 'Calm', 'Yearning', 'Happy'],
    language: 'Korean',
    whyItFits: 'Gentle acoustic Korean confession celebrating ordinary moments with someone dear.',
    coverColor: '#EADFD5',
    externalUrl: buildSpotifySearchUrl('Every day Every Moment', 'Paul Kim'),
    provider: 'curated',
  },
  // Chinese (Mandopop / C-Indie / C-Drama OST)
  {
    id: 'real-love-confession-jay-chou',
    title: 'Love Confession (告白氣球)',
    artist: 'Jay Chou',
    album: "Jay Chou's Bedtime Stories",
    durationMs: 215000,
    energy: 'medium',
    moods: ['Happy', 'Yearning', 'Grateful', 'Excited'],
    language: 'Chinese',
    whyItFits: 'Sweet, breezy Mandopop romance overflowing with effortless warmth and kilig.',
    coverColor: '#F3DFD6',
    externalUrl: buildSpotifySearchUrl('Love Confession', 'Jay Chou'),
    provider: 'curated',
  },
  {
    id: 'real-miss-you-day-and-night-accusefive',
    title: 'Miss You Day and Night (披星戴月的想你)',
    artist: 'Accusefive',
    album: 'Somewhere in Time, I Love You',
    durationMs: 348000,
    energy: 'medium',
    moods: ['Yearning', 'Sad', 'Calm'],
    language: 'Chinese',
    whyItFits: 'Sweeping Taiwanese indie anthem about missing someone under starlight.',
    coverColor: '#D4DCE8',
    externalUrl: buildSpotifySearchUrl('Miss You Day and Night', 'Accusefive'),
    provider: 'curated',
  },
  {
    id: 'real-how-have-you-been-eric-chou',
    title: 'How Have You Been? (你，好不好？)',
    artist: 'Eric Chou',
    album: 'What Love Has Taught Us',
    durationMs: 287000,
    energy: 'low',
    moods: ['Yearning', 'Sad', 'Tired'],
    language: 'Chinese',
    whyItFits: 'Heartfelt Mandopop piano ballad for tender memories and quiet longing.',
    coverColor: '#DDD5E2',
    externalUrl: buildSpotifySearchUrl('How Have You Been', 'Eric Chou'),
    provider: 'curated',
  },
  {
    id: 'real-my-jinji-sunset-rollercoaster',
    title: 'My Jinji',
    artist: 'Sunset Rollercoaster',
    album: 'Jinji Kikko',
    durationMs: 400000,
    energy: 'low',
    moods: ['Calm', 'Yearning', 'Inspired', 'Grateful'],
    language: 'Chinese',
    whyItFits: 'Warm, hazy Taipei city-pop groove that feels like golden-hour slow dancing.',
    coverColor: '#F0DFCC',
    externalUrl: buildSpotifySearchUrl('My Jinji', 'Sunset Rollercoaster'),
    provider: 'curated',
  },
  {
    id: 'real-big-fish-zhou-shen',
    title: 'Big Fish (大魚)',
    artist: 'Zhou Shen',
    album: 'Big Fish & Begonia OST',
    durationMs: 313000,
    energy: 'low',
    moods: ['Calm', 'Inspired', 'Sad', 'Anxious'],
    language: 'Chinese',
    whyItFits: 'Ethereal, soothing Chinese ballad that calms a busy mind like drifting water.',
    coverColor: '#D2E2E4',
    externalUrl: buildSpotifySearchUrl('Big Fish', 'Zhou Shen'),
    provider: 'curated',
  },
  {
    id: 'real-light-years-away-gem',
    title: 'Light Years Away (光年之外)',
    artist: 'G.E.M.',
    album: 'Light Years Away - Single',
    durationMs: 235000,
    energy: 'high',
    moods: ['Inspired', 'Excited', 'Yearning', 'Frustrated'],
    language: 'Chinese',
    whyItFits: 'Soaring Mandopop power ballad about love and determination stretching across light-years.',
    coverColor: '#D6D8EA',
    externalUrl: buildSpotifySearchUrl('Light Years Away', 'G.E.M.'),
    provider: 'curated',
  },
  // Japanese (J-Pop / City Pop)
  {
    id: 'real-shinunoga-e-wa-fujii-kaze',
    title: 'Shinunoga E-Wa',
    artist: 'Fujii Kaze',
    album: 'HELP EVER HURT NEVER',
    durationMs: 185000,
    energy: 'medium',
    moods: ['Yearning', 'Excited', 'Happy', 'Inspired'],
    language: 'Japanese',
    whyItFits: 'Iconic soulful Japanese groove packed with dramatic devotion and style.',
    coverColor: '#E5D5CE',
    externalUrl: buildSpotifySearchUrl('Shinunoga E-Wa', 'Fujii Kaze'),
    provider: 'curated',
  },
  {
    id: 'real-yume-utsutsu-lamp',
    title: 'Yume Utsutsu',
    artist: 'Lamp',
    album: 'Yume',
    durationMs: 251000,
    energy: 'low',
    moods: ['Calm', 'Tired', 'Grateful'],
    language: 'Japanese',
    whyItFits: 'Floating, dreamy Japanese Shibuya-kei jazz-pop for peaceful afternoons.',
    coverColor: '#DCE5DA',
    externalUrl: buildSpotifySearchUrl('Yume Utsutsu', 'Lamp'),
    provider: 'curated',
  },
  {
    id: 'real-first-love-utada-hikaru',
    title: 'First Love',
    artist: 'Utada Hikaru',
    album: 'First Love',
    durationMs: 257000,
    energy: 'low',
    moods: ['Yearning', 'Sad', 'Calm'],
    language: 'Japanese',
    whyItFits: 'Timeless Japanese R&B-pop ballad for tender memories that linger softly.',
    coverColor: '#E7D8DF',
    externalUrl: buildSpotifySearchUrl('First Love', 'Utada Hikaru'),
    provider: 'curated',
  },
  {
    id: 'real-marigold-aimyon',
    title: 'Marigold',
    artist: 'Aimyon',
    album: 'Momentary Sixth Sense',
    durationMs: 306000,
    energy: 'medium',
    moods: ['Happy', 'Grateful', 'Yearning', 'Inspired'],
    language: 'Japanese',
    whyItFits: 'Warm golden-afternoon J-Pop guitar anthem full of sweet affection.',
    coverColor: '#F4E1C6',
    externalUrl: buildSpotifySearchUrl('Marigold', 'Aimyon'),
    provider: 'curated',
  },
  {
    id: 'real-probably-yoasobi',
    title: 'Probably (たぶん)',
    artist: 'YOASOBI',
    album: 'THE BOOK',
    durationMs: 256000,
    energy: 'low',
    moods: ['Calm', 'Tired', 'Sad', 'Anxious'],
    language: 'Japanese',
    whyItFits: 'Crisp, understated mid-tempo J-Pop for quiet reflection and gentle closure.',
    coverColor: '#D8DDE8',
    externalUrl: buildSpotifySearchUrl('Tabun', 'YOASOBI'),
    provider: 'curated',
  },
  {
    id: 'real-lemon-kenshi-yonezu',
    title: 'Lemon',
    artist: 'Kenshi Yonezu',
    album: 'STRAY SHEEP',
    durationMs: 255000,
    energy: 'medium',
    moods: ['Sad', 'Yearning', 'Frustrated', 'Tired'],
    language: 'Japanese',
    whyItFits: 'Bittersweet, expressive Japanese modern classic for heavy feelings and remembrance.',
    coverColor: '#EFE8C6',
    externalUrl: buildSpotifySearchUrl('Lemon', 'Kenshi Yonezu'),
    provider: 'curated',
  },
];

export function pickCuratedRealSongs(input: {
  mood: DiaryMood;
  energy?: SongEnergy;
  content?: string;
  themes?: readonly string[];
  languagePreference?: 'All' | 'Mixed' | 'OPM' | 'Western' | 'Korean' | 'Chinese' | 'Japanese';
  detectedLanguage?: string;
  limit?: number;
  favoriteArtists?: readonly string[];
  favoriteGenres?: readonly string[];
  likedSongs?: readonly { title?: string; artist?: string }[];
  dislikedSongs?: readonly { title?: string; artist?: string }[];
  excludeTitles?: readonly string[];
}): CatalogSong[] {
  const limit = input.limit ?? 6;
  const pref = input.languagePreference ?? 'All';
  const isWideMix = pref === 'All' || pref === 'Mixed';
  const wantsOpmBoost =
    pref === 'OPM' ||
    (isWideMix &&
      (input.detectedLanguage === 'Tagalog' || input.detectedLanguage === 'Taglish'));

  const favArtistsLower = (input.favoriteArtists ?? []).map((a) => normalizeTrackText(a)).filter(Boolean);
  const favGenresLower = (input.favoriteGenres ?? []).map((g) => g.toLowerCase().trim()).filter(Boolean);
  const likedArtistsLower = (input.likedSongs ?? [])
    .map((s) => normalizeTrackText(s.artist || ''))
    .filter(Boolean);
  const dislikedTitleSet = new Set(
    (input.dislikedSongs ?? []).map((s) => normalizeTrackText(s.title || '')).filter(Boolean)
  );
  const excludeTitleSet = new Set(
    (input.excludeTitles ?? []).map((t) => normalizeTrackText(t)).filter(Boolean)
  );

  // Extract diary entry story/feeling tokens so the diary entry itself is the #1 driver
  const diaryTextLower = `${input.content || ''} ${(input.themes ?? []).join(' ')}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const diaryKeywords = diaryTextLower
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);

  const matchesSpecificLang = (songLang: CatalogSong['language']): boolean => {
    if (isWideMix) return true;
    if (pref === 'Western') return songLang === 'Western' || songLang === 'English';
    return songLang === pref;
  };

  const langPool = CURATED_REAL_SONGS.filter((song) => matchesSpecificLang(song.language));

  // Exclude explicitly disliked tracks (and recently shown tracks when refreshing if enough remain)
  const withoutDisliked = langPool.filter(
    (song) => !dislikedTitleSet.has(normalizeTrackText(song.title))
  );
  const withoutExcluded = withoutDisliked.filter(
    (song) => !excludeTitleSet.has(normalizeTrackText(song.title))
  );
  const pool = withoutExcluded.length >= Math.min(limit, langPool.length) ? withoutExcluded : withoutDisliked;

  const scored = pool.map((song) => {
    let score = 0;

    // 1. PRIMARY: Diary Entry Mood, Energy & Lyrical/Story Overlap
    if (song.moods.includes(input.mood)) score += 35;
    if (song.moods[0] === input.mood) score += 10;
    if (input.energy && song.energy === input.energy) score += 8;

    if (diaryKeywords.length > 0) {
      const songStoryMeta = `${song.title} ${song.whyItFits}`.toLowerCase();
      let keywordHits = 0;
      for (const kw of diaryKeywords) {
        if (songStoryMeta.includes(kw)) keywordHits += 1;
      }
      score += Math.min(28, keywordHits * 7);
    }

    if (wantsOpmBoost && song.language === 'OPM') {
      score += 4;
    }

    // 2. SECONDARY TIE-BREAKER ONLY: User's Music Taste (never overrides the diary entry)
    const normArtist = normalizeTrackText(song.artist);
    if (favArtistsLower.some((fa) => normArtist.includes(fa) || fa.includes(normArtist))) {
      score += 6;
    }
    if (likedArtistsLower.some((la) => normArtist.includes(la) || la.includes(normArtist))) {
      score += 3;
    }
    if (favGenresLower.length > 0) {
      const meta = `${song.whyItFits} ${song.language}`.toLowerCase();
      if (favGenresLower.some((g) => meta.includes(g.split('/')[0].trim()))) {
        score += 3;
      }
      if (
        song.language === 'Korean' &&
        favGenresLower.some((g) => g.includes('k-pop') || g.includes('k-r&b') || g.includes('k-drama'))
      ) {
        score += 3;
      }
      if (
        song.language === 'Chinese' &&
        favGenresLower.some((g) => g.includes('mando') || g.includes('c-pop') || g.includes('c-indie'))
      ) {
        score += 3;
      }
      if (
        song.language === 'Japanese' &&
        favGenresLower.some((g) => g.includes('j-pop') || g.includes('city pop'))
      ) {
        score += 3;
      }
    }

    return { song, score };
  });

  scored.sort((a, b) => b.score - a.score);

  if (isWideMix) {
    // Spotify/Instagram-style wide mix across OPM, Western/English, Korean, Chinese & Japanese
    const buckets: CatalogSong[][] = [
      scored.filter((s) => s.song.language === 'OPM').map((s) => s.song),
      scored.filter((s) => s.song.language === 'Western' || s.song.language === 'English').map((s) => s.song),
      scored.filter((s) => s.song.language === 'Korean').map((s) => s.song),
      scored.filter((s) => s.song.language === 'Chinese').map((s) => s.song),
      scored.filter((s) => s.song.language === 'Japanese').map((s) => s.song),
    ];

    const mixed: CatalogSong[] = [];
    const usedIds = new Set<string>();
    // Round-robin pick from highest-scoring songs in each language bucket so global variety shines
    for (let round = 0; round < 3 && mixed.length < limit; round++) {
      for (const bucket of buckets) {
        const pick = bucket[round];
        if (pick && !usedIds.has(pick.id)) {
          usedIds.add(pick.id);
          mixed.push(pick);
          if (mixed.length >= limit) break;
        }
      }
    }
    for (const item of scored) {
      if (mixed.length >= limit) break;
      if (!usedIds.has(item.song.id)) {
        usedIds.add(item.song.id);
        mixed.push(item.song);
      }
    }
    return mixed.slice(0, limit);
  }

  return scored.slice(0, limit).map((s) => s.song);
}


