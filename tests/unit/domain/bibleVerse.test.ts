import { describe, expect, it } from 'vitest';
import { DAILY_BIBLE_VERSES, getBibleVerseForDate } from '../../../src/domain/bibleVerse';

describe('domain/bibleVerse', () => {
  it('provides a curated collection of non-empty public-domain daily verses', () => {
    expect(DAILY_BIBLE_VERSES.length).toBeGreaterThanOrEqual(25);
    for (const verse of DAILY_BIBLE_VERSES) {
      expect(verse.reference.trim().length).toBeGreaterThan(2);
      expect(verse.text.trim().length).toBeGreaterThan(10);
      expect(verse.theme.trim().length).toBeGreaterThan(2);
    }
  });

  it('returns the same verse deterministically for a given date', () => {
    const a = getBibleVerseForDate('2026-12-10');
    const b = getBibleVerseForDate('2026-12-10');
    expect(a).toEqual(b);
  });

  it('cycles smoothly across offsets including negative and wrap-around values', () => {
    const base = getBibleVerseForDate('2026-12-10', 0);
    const next = getBibleVerseForDate('2026-12-10', 1);
    const wrapped = getBibleVerseForDate('2026-12-10', DAILY_BIBLE_VERSES.length);
    const prev = getBibleVerseForDate('2026-12-10', -1);

    expect(next).not.toEqual(base);
    expect(wrapped).toEqual(base);
    expect(prev).not.toEqual(base);
  });
});
