/**
 * Curated REAL OPM & Western song catalog + mood matching helpers.
 * Zero I/O — used both as offline fallback and as live seed candidates verified against
 * iTunes / Deezer public search APIs for real album art and playable 30-second audio previews.
 */

import type { CatalogSong, DiaryMood, SongEnergy } from '../types';

export function buildSpotifySearchUrl(title: string, artist: string): string {
  const query = encodeURIComponent(`${title} ${artist}`.trim());
  return `https://open.spotify.com/search/${query}`;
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
];

export function pickCuratedRealSongs(input: {
  mood: DiaryMood;
  energy?: SongEnergy;
  languagePreference?: 'OPM' | 'Western' | 'Mixed';
  detectedLanguage?: string;
  limit?: number;
}): CatalogSong[] {
  const limit = input.limit ?? 6;
  const pref = input.languagePreference ?? 'Mixed';
  const wantsOpmBoost =
    pref === 'OPM' ||
    (pref === 'Mixed' &&
      (input.detectedLanguage === 'Tagalog' || input.detectedLanguage === 'Taglish'));

  const pool =
    pref === 'OPM' || pref === 'Western'
      ? CURATED_REAL_SONGS.filter((song) => song.language === pref)
      : CURATED_REAL_SONGS;

  const scored = pool.map((song) => {
    let score = 0;
    if (song.moods.includes(input.mood)) score += 20;
    if (song.moods[0] === input.mood) score += 6;
    if (input.energy && song.energy === input.energy) score += 5;

    if (wantsOpmBoost && song.language === 'OPM') {
      score += 4;
    }
    return { song, score };
  });

  scored.sort((a, b) => b.score - a.score);

  if (pref === 'Mixed') {
    const opm = scored.filter((s) => s.song.language === 'OPM').slice(0, Math.ceil(limit / 2));
    const west = scored.filter((s) => s.song.language === 'Western').slice(0, Math.floor(limit / 2));
    const interleaved: CatalogSong[] = [];
    const maxLen = Math.max(opm.length, west.length);
    for (let i = 0; i < maxLen; i++) {
      if (opm[i]) interleaved.push(opm[i].song);
      if (west[i]) interleaved.push(west[i].song);
    }
    return interleaved.slice(0, limit);
  }

  return scored.slice(0, limit).map((s) => s.song);
}
