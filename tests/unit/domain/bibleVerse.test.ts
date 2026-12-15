import { describe, expect, it } from 'vitest';
import { DAILY_BIBLE_VERSES, getBibleVerseForDate } from '../../../src/domain/bibleVerse';

const day = (offset: number) => new Date(Date.UTC(2026, 11, 1 + offset)).toISOString().slice(0, 10);

describe('Bible verse of the day', () => {
  it('shows every verse once before repeating', () => {
    const n = DAILY_BIBLE_VERSES.length;
    const refs = Array.from({ length: n }, (_, i) => getBibleVerseForDate(day(i)).reference);
    expect(new Set(refs).size).toBe(n);
  });

  it('changes every day and is the same all day', () => {
    expect(getBibleVerseForDate('2026-12-14')).toEqual(getBibleVerseForDate('2026-12-14'));
    for (let i = 0; i < 60; i += 1) {
      expect(getBibleVerseForDate(day(i)).reference).not.toBe(
        getBibleVerseForDate(day(i + 1)).reference
      );
    }
  });

  it('"another verse" moves to a different one', () => {
    expect(getBibleVerseForDate('2026-12-14', 1).reference).not.toBe(
      getBibleVerseForDate('2026-12-14').reference
    );
  });
});
