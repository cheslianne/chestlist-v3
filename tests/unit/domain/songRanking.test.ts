import { describe, expect, it } from 'vitest';
import {
  artistKey,
  buildListeningPool,
  buildTasteSignals,
  listeningPoolTags,
  parseLastfmTracks,
  rankSongs,
  songKey,
  type RankableSong,
} from '@chestlist/domain/songRanking';
import { extractJsonObject } from '../../../apps/api/src/services/llmFallback';

const ai = (title: string, artist: string, aiRank: number, extra: Partial<RankableSong> = {}) => ({
  title,
  artist,
  origin: 'ai' as const,
  aiRank,
  ...extra,
});

describe('artistKey', () => {
  it('ignores featured guests but keeps band names intact', () => {
    expect(artistKey('Zack Tabudlo feat. Billkin')).toBe('zack tabudlo');
    expect(artistKey('Ben&Ben')).toBe('ben ben');
    expect(artistKey('IV of Spades, Unique')).toBe('iv of spades');
    expect(artistKey('IV of Spades   x   Unique')).toBe('iv of spades');
  });
});

describe('rankSongs', () => {
  const noTaste = buildTasteSignals({ mood: 'Yearning' });

  it('keeps the AI order when there is no taste history', () => {
    const songs = [ai('A', 'One', 0), ai('B', 'Two', 1), ai('C', 'Three', 2)];
    expect(rankSongs(songs, noTaste).map((s) => s.title)).toEqual(['A', 'B', 'C']);
  });

  it('never returns a disliked song and demotes disliked artists', () => {
    const signals = buildTasteSignals({
      mood: 'Sad',
      dislikedSongs: [{ title: 'Lover', artist: 'Taylor Swift' }],
    });
    const songs = [
      ai('Lover', 'Taylor Swift', 0),
      ai('Cardigan', 'Taylor Swift', 1),
      ai('Mundo', 'IV of Spades', 2),
    ];
    const titles = rankSongs(songs, signals).map((s) => s.title);
    expect(titles).not.toContain('Lover');
    expect(titles[0]).toBe('Mundo');
  });

  it('boosts artists you loved in the same mood, but not over a much better fit', () => {
    const signals = buildTasteSignals({
      mood: 'Yearning',
      likedSongs: [{ title: 'Pagsamo', artist: 'Arthur Nery', mood: 'Yearning' }],
    });
    const songs = [
      ai('Best Fit', 'Someone', 0),
      ai('Close', 'Other', 1),
      ai('Isa Lang', 'Arthur Nery', 2),
    ];
    const titles = rankSongs(songs, signals).map((s) => s.title);
    expect(titles[0]).toBe('Best Fit');
    expect(titles.indexOf('Isa Lang')).toBeLessThan(titles.indexOf('Close'));
  });

  it('prefers songs backed by real listening data', () => {
    const songs = [ai('Guess', 'X', 0), ai('Grounded', 'Y', 1, { fromListeningPool: true })];
    expect(rankSongs(songs, noTaste)[0].title).toBe('Grounded');
  });

  it('allows at most two songs per artist unless nothing else is left', () => {
    const songs = [ai('1', 'Same', 0), ai('2', 'Same', 1), ai('3', 'Same', 2), ai('4', 'Other', 3)];
    expect(rankSongs(songs, noTaste, { limit: 3 }).map((s) => s.title)).toEqual(['1', '2', '4']);
    expect(rankSongs(songs, noTaste, { limit: 4 }).map((s) => s.title)).toEqual([
      '1',
      '2',
      '4',
      '3',
    ]);
  });

  it('weighs skips less than dislikes', () => {
    const skipped = buildTasteSignals({
      mood: 'Calm',
      skippedSongs: [{ title: 'x', artist: 'A' }],
    });
    const disliked = buildTasteSignals({
      mood: 'Calm',
      dislikedSongs: [{ title: 'x', artist: 'A' }],
    });
    expect(skipped.dislikedArtists.get('a')).toBeLessThan(disliked.dislikedArtists.get('a') ?? 0);
  });
});

describe('Last.fm helpers', () => {
  it('uses language tags for a single-language preference and mood tags otherwise', () => {
    expect(listeningPoolTags({ mood: 'Sad', languagePreference: 'OPM' })).toEqual([
      'opm',
      'filipino',
    ]);
    expect(listeningPoolTags({ mood: 'Sad', languagePreference: 'Western' })).toEqual([
      'sad',
      'melancholy',
    ]);
    expect(
      listeningPoolTags({ mood: 'Calm', languagePreference: 'Mixed', energy: 'low' })
    ).toContain('opm');
  });

  it('parses top-track and similar-track responses', () => {
    expect(
      parseLastfmTracks({
        tracks: { track: [{ name: 'Mundo', artist: { name: 'IV of Spades' } }] },
      })
    ).toEqual([{ title: 'Mundo', artist: 'IV of Spades' }]);
    expect(
      parseLastfmTracks({
        similartracks: { track: { name: 'Tadhana', artist: { name: 'Up Dharma Down' } } },
      })
    ).toEqual([{ title: 'Tadhana', artist: 'Up Dharma Down' }]);
    expect(parseLastfmTracks({ error: 10 })).toEqual([]);
  });

  it('builds an interleaved pool without duplicates or blocked songs', () => {
    const pool = buildListeningPool(
      [
        [
          { title: 'A', artist: 'One' },
          { title: 'B', artist: 'Two' },
        ],
        [
          { title: 'a', artist: 'ONE' },
          { title: 'C', artist: 'Three' },
          { title: 'D', artist: 'Four' },
        ],
      ],
      new Set([songKey('B', 'Two')]),
      new Set(['d'])
    );
    expect(pool.map((t) => t.title)).toEqual(['A', 'C']);
  });
});

describe('extractJsonObject (backup provider replies)', () => {
  it('reads plain, fenced and prose-wrapped JSON', () => {
    expect(extractJsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(extractJsonObject('```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(extractJsonObject('Sure! {"a":3} Hope this helps')).toEqual({ a: 3 });
    expect(extractJsonObject('no json here')).toBeNull();
  });
});
