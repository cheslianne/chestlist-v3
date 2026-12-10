import { describe, expect, it } from 'vitest';
import {
  CURATED_REAL_SONGS,
  buildSpotifySearchUrl,
  parsePastedFavorites,
  pickBestLiveTrackMatch,
  pickCuratedRealSongs,
} from '../../../src/domain/songs';

describe('Domain: Real Song Catalog & Recommender Fallback', () => {
  it('contains only real multilingual songs with Spotify search links and valid metadata', () => {
    expect(CURATED_REAL_SONGS.length).toBeGreaterThanOrEqual(40);
    for (const song of CURATED_REAL_SONGS) {
      expect(song.title.trim().length).toBeGreaterThan(0);
      expect(song.artist.trim().length).toBeGreaterThan(0);
      expect(['OPM', 'Western', 'English', 'Korean', 'Chinese', 'Japanese', 'Global']).toContain(
        song.language
      );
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

  it('builds a wide global multilingual mix across OPM, English, Korean, Chinese & Japanese in All/Mixed mode', () => {
    const picks = pickCuratedRealSongs({
      mood: 'Yearning',
      energy: 'low',
      languagePreference: 'All',
      detectedLanguage: 'Tagalog',
      limit: 6,
    });
    expect(picks).toHaveLength(6);
    expect(picks[0].language).toBe('OPM');
    expect(picks[0].moods).toContain('Yearning');
    const uniqueLanguages = new Set(picks.map((p) => p.language));
    expect(uniqueLanguages.size).toBeGreaterThanOrEqual(4);
    expect(uniqueLanguages.has('Korean')).toBe(true);
    expect(uniqueLanguages.has('Chinese')).toBe(true);
  });

  it('respects strict OPM, Western, Korean, Chinese, and Japanese language preferences', () => {
    for (const pref of ['OPM', 'Western', 'Korean', 'Chinese', 'Japanese'] as const) {
      const picks = pickCuratedRealSongs({
        mood: 'Calm',
        energy: 'low',
        languagePreference: pref,
        limit: 6,
      });
      expect(picks).toHaveLength(6);
      expect(picks.every((s) => s.language === pref)).toBe(true);
    }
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

  it('matches Chinese/Korean Unicode song titles accurately in pickBestLiveTrackMatch', () => {
    const match = pickBestLiveTrackMatch('告白氣球', 'Jay Chou', [
      {
        title: '告白氣球 (Karaoke)',
        artist: 'Mandopop Karaoke',
        album: 'Karaoke',
        previewUrl: 'https://example.com/k.m4a',
      },
      {
        title: '告白氣球',
        artist: 'Jay Chou',
        album: "Jay Chou's Bedtime Stories",
        previewUrl: 'https://example.com/jay.m4a',
      },
    ]);
    expect(match).not.toBeNull();
    expect(match?.artist).toBe('Jay Chou');
    expect(match?.previewUrl).toBe('https://example.com/jay.m4a');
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

  it('adapts curated song picks to favoriteArtists as a secondary tie-breaker and excludes disliked songs', () => {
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
    expect(titles).toContain('Glue Song');
  });

  it('prioritizes diary entry mood and story over favoriteArtists when they differ', () => {
    const picks = pickCuratedRealSongs({
      mood: 'Sad',
      energy: 'low',
      content: 'Feeling heartbroken and heavy tonight, trying to let go quietly.',
      languagePreference: 'OPM',
      // Happy/high-energy favorite artist should NOT beat sad/heartbroken OPM songs for a Sad entry
      favoriteArtists: ['BINI'],
      limit: 6,
    });
    expect(picks[0].moods).toContain('Sad');
    expect(picks[0].artist).not.toBe('BINI');
  });
});

