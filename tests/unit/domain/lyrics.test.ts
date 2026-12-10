import { describe, expect, it } from 'vitest';
import {
  clampClipStart,
  formatLyricTimestamp,
  mapLyricTimeToPreviewSec,
  parseLrcLyrics,
  parsePlainLyrics,
  rankRelatableLyricIndices,
} from '../../../src/domain/lyrics';

describe('Domain: Synced/Plain Lyrics Parser & Relatable Line Matcher', () => {
  it('parses standard LRC synced lyrics cleanly and ignores metadata/instrumental lines', () => {
    const raw = `
[ti:Test Song]
[ar:Test Artist]
[00:12.40] Walking home beneath the quiet rain
[00:18.00] ♪
[00:25.50] Letting go and trusting every dream
[00:32.10][01:12.00] I know good things find their way to me
`;
    const lines = parseLrcLyrics(raw);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toEqual({ timeSec: 12.4, text: 'Walking home beneath the quiet rain' });
    expect(lines[1]).toEqual({ timeSec: 25.5, text: 'Letting go and trusting every dream' });
    expect(lines[2]).toEqual({ timeSec: 32.1, text: 'I know good things find their way to me' });
    expect(lines[3]).toEqual({ timeSec: 72, text: 'I know good things find their way to me' });
  });

  it('parses plain lyrics while stripping section headers like [Chorus]', () => {
    const lines = parsePlainLyrics('[Verse 1]\nSoft morning coffee\n\n[Chorus]\nEverything falls into place');
    expect(lines).toEqual([
      { timeSec: null, text: 'Soft morning coffee' },
      { timeSec: null, text: 'Everything falls into place' },
    ]);
  });

  it('ranks the most relatable lyric lines against a diary entry', () => {
    const lines = [
      { timeSec: 10, text: 'City lights flashing on the highway' },
      { timeSec: 24, text: 'Missing your laugh every quiet evening' },
      { timeSec: 40, text: 'Even from afar I keep thinking of your smile' },
    ];
    const top = rankRelatableLyricIndices(
      lines,
      'Quiet evening tonight, missing your laugh and smile so much.',
      ['missing someone'],
      2
    );
    expect(top[0]).toBe(1);
    expect(top).toContain(2);
  });

  it('formats timestamps and maps full-track lyric seconds safely into a 30s preview window', () => {
    expect(formatLyricTimestamp(78)).toBe('1:18');
    expect(formatLyricTimestamp(5)).toBe('0:05');
    expect(formatLyricTimestamp(null)).toBe('0:00');

    expect(mapLyricTimeToPreviewSec(100, 200, 30)).toBe(15);
    expect(mapLyricTimeToPreviewSec(250, 200, 30)).toBeLessThanOrEqual(25);
    expect(clampClipStart(28, 30)).toBe(25);
    expect(clampClipStart(-5, 30)).toBe(0);
  });
});
