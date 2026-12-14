import { describe, expect, it } from 'vitest';
import {
  languageFromAppleGenres,
  parseAppleChartFeed,
  parseItunesLookup,
} from '../../../src/domain/charts';
import {
  mergeListeningTaste,
  parseSpotifyTopArtists,
  parseSpotifyTracks,
} from '../../../src/domain/spotify';
import { buildTasteSignals, rankSongs } from '../../../src/domain/songRanking';

describe('Apple Music PH chart parsing', () => {
  it('reads rank, title, artist and language from the feed', () => {
    const entries = parseAppleChartFeed({
      feed: {
        results: [
          {
            id: '6814552255',
            name: 'Ako ang bagyo',
            artistName: 'SHEAN',
            url: 'https://music.apple.com/ph/song/x',
            artworkUrl100: 'https://img/1.jpg',
            genres: [{ name: 'Pop' }, { name: 'Music' }],
          },
          { id: 'bad-entry-without-name' },
          { id: '2', name: 'Some K Song', artistName: 'IU', genres: [{ name: 'K-Pop' }] },
        ],
      },
    });
    expect(entries).toEqual([
      expect.objectContaining({
        rank: 1,
        title: 'Ako ang bagyo',
        artist: 'SHEAN',
        language: 'Global',
      }),
      expect.objectContaining({ rank: 2, title: 'Some K Song', language: 'Korean' }),
    ]);
    expect(parseAppleChartFeed({ nope: true })).toEqual([]);
  });

  it('maps genres to languages', () => {
    expect(languageFromAppleGenres(['OPM'])).toBe('OPM');
    expect(languageFromAppleGenres(['J-Pop'])).toBe('Japanese');
    expect(languageFromAppleGenres(['Mandopop'])).toBe('Chinese');
    expect(languageFromAppleGenres(['Pop'])).toBe('Global');
  });

  it('reads previews from the iTunes lookup response', () => {
    const map = parseItunesLookup({
      results: [
        { trackId: 2, previewUrl: 'https://p/2.m4a', trackTimeMillis: 200000, collectionName: 'A' },
      ],
    });
    expect(map.get('2')).toEqual({ previewUrl: 'https://p/2.m4a', durationMs: 200000, album: 'A' });
  });
});

describe('Spotify listening taste', () => {
  it('parses top artists, top tracks and recently played', () => {
    expect(parseSpotifyTopArtists({ items: [{ name: 'Arthur Nery' }, { name: '' }, {}] })).toEqual([
      'Arthur Nery',
    ]);
    expect(
      parseSpotifyTracks({ items: [{ name: 'Pagsamo', artists: [{ name: 'Arthur Nery' }] }] })
    ).toEqual([{ title: 'Pagsamo', artist: 'Arthur Nery' }]);
    expect(
      parseSpotifyTracks({ items: [{ track: { name: 'Tahanan', artists: [{ name: 'Adie' }] } }] })
    ).toEqual([{ title: 'Tahanan', artist: 'Adie' }]);
  });

  it('merges top and recent tracks without duplicates', () => {
    const taste = mergeListeningTaste(
      ['Adie', 'Adie', 'Arthur Nery'],
      [{ title: 'Tahanan', artist: 'Adie' }],
      [
        { title: 'tahanan', artist: 'adie' },
        { title: 'Pagsamo', artist: 'Arthur Nery' },
      ]
    );
    expect(taste.topArtists).toEqual(['Adie', 'Arthur Nery']);
    expect(taste.topTracks.map((t) => t.title)).toEqual(['Tahanan', 'Pagsamo']);
  });

  it('nudges artists you play most, without beating a clearly better fit', () => {
    const signals = buildTasteSignals({
      mood: 'Calm',
      listening: { topArtists: ['Adie'], topTracks: [{ title: 'Tahanan', artist: 'Adie' }] },
    });
    const songs = [
      { title: 'Best', artist: 'X', origin: 'ai' as const, aiRank: 0 },
      { title: 'Next', artist: 'Y', origin: 'ai' as const, aiRank: 1 },
      { title: 'Paraluman', artist: 'Adie', origin: 'ai' as const, aiRank: 2 },
    ];
    expect(rankSongs(songs, signals).map((s) => s.title)).toEqual(['Best', 'Paraluman', 'Next']);
  });

  it('does not let trending outrank a better diary match', () => {
    const signals = buildTasteSignals({ mood: 'Happy' });
    const songs = [
      { title: 'A', artist: 'X', origin: 'ai' as const, aiRank: 0 },
      { title: 'B', artist: 'Y', origin: 'ai' as const, aiRank: 1, isTrending: true },
    ];
    expect(rankSongs(songs, signals)[0].title).toBe('A');
  });
});
