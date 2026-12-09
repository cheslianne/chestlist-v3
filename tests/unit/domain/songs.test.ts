import { describe, expect, it } from 'vitest';
import {
  CURATED_REAL_SONGS,
  buildSpotifySearchUrl,
  parsePastedFavorites,
  pickBestLiveTrackMatch,
  pickCuratedRealSongs,
} from '../../../src/domain/songs';

describe('Domain: Real Song Catalog & Recommender Fallback', () => {
  it('contains only real OPM and Western songs with Spotify search links and valid metadata', () => {
    expect(CURATED_REAL_SONGS.length).toBeGreaterThanOrEqual(25);
    for (const song of CURATED_REAL_SONGS) {
      expect(song.title.trim().length).toBeGreaterThan(0);
      expect(song.artist.trim().length).toBeGreaterThan(0);
      expect(['OPM', 'Western']).toContain(song.language);
      expect(song.externalUrl).toMatch(/^https:\/\/open\.spotify\.com\/search\//);
      expect(song.provider).toBe('curated');
    }

    const titles = CURATED_REAL_SONGS.map((s) => s.title);
    expect(titles).not.toContain('Rain on Katipunan');
    expect(titles).not.toContain('Traffic Light Confessions');
    expect(titles).not.toContain('Quiet Jeepney Ride');
  });

  it('builds a properly encoded Spotify search URL', () => {
    const url = buildSpotifySearchUrl('Multo', 'Cup of Joe');
    expect(url).toBe('https://open.spotify.com/search/Multo%20Cup%20of%20Joe');
  });

  it('prioritizes OPM yearning tracks for Tagalog yearning entries in Mixed mode', () => {
    const picks = pickCuratedRealSongs({
      mood: 'Yearning',
      energy: 'low',
      languagePreference: 'Mixed',
      detectedLanguage: 'Tagalog',
      limit: 6,
    });
    expect(picks).toHaveLength(6);
    expect(picks[0].language).toBe('OPM');
    expect(picks[0].moods).toContain('Yearning');
  });

  it('respects strict OPM and Western language preferences', () => {
    const opmPicks = pickCuratedRealSongs({
      mood: 'Calm',
      energy: 'low',
      languagePreference: 'OPM',
      limit: 6,
    });
    expect(opmPicks).toHaveLength(6);
    expect(opmPicks.every((s) => s.language === 'OPM')).toBe(true);

    const westernPicks = pickCuratedRealSongs({
      mood: 'Happy',
      energy: 'medium',
      languagePreference: 'Western',
      limit: 6,
    });
    expect(westernPicks).toHaveLength(6);
    expect(westernPicks.every((s) => s.language === 'Western')).toBe(true);
  });

  it('rejects karaoke, cover, and lullaby tracks in favor of studio originals in pickBestLiveTrackMatch', () => {
    const match = pickBestLiveTrackMatch('Tingin', 'Cup of Joe', [
      {
        title: 'Tingin (Karaoke Version)',
        artist: 'OPM Karaoke',
        album: 'Karaoke Hits',
        previewUrl: 'https://example.com/karaoke.m4a',
      },
      {
        title: 'Tingin (Piano Cover)',
        artist: 'Soft Lullabies',
        album: 'Lullaby Covers',
        previewUrl: 'https://example.com/lullaby.m4a',
      },
      {
        title: 'Tingin',
        artist: 'Cup of Joe & Janine Teñoso',
        album: 'Tingin - Single',
        previewUrl: 'https://example.com/original.m4a',
      },
    ]);

    expect(match).not.toBeNull();
    expect(match?.artist).toContain('Cup of Joe');
    expect(match?.previewUrl).toBe('https://example.com/original.m4a');
  });

  it('parses pasted Spotify/Instagram song lists cleanly and deduplicates entries', () => {
    const parsed = parsePastedFavorites(
      '1. Tingin - Cup of Joe\n- Glue Song - beabadoobee\nTingin - Cup of Joe, seasons - wave to earth'
    );
    expect(parsed).toEqual([
      'Tingin - Cup of Joe',
      'Glue Song - beabadoobee',
      'seasons - wave to earth',
    ]);
  });

  it('adapts curated song picks to favoriteArtists and excludes disliked songs', () => {
    const picks = pickCuratedRealSongs({
      mood: 'Yearning',
      energy: 'low',
      languagePreference: 'Western',
      favoriteArtists: ['beabadoobee', 'wave to earth'],
      dislikedSongs: [{ title: 'Lover', artist: 'Taylor Swift' }],
      limit: 6,
    });
    const titles = picks.map((p) => p.title);
    expect(titles).not.toContain('Lover');
    expect(titles.slice(0, 2)).toContain('Glue Song');
    expect(titles.slice(0, 2)).toContain('seasons');
  });
});

