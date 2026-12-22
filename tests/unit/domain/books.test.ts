import { describe, expect, it } from 'vitest';
import {
  BOOK_GENRES,
  bookCoverUrl,
  findSameBook,
  finishEstimate,
  genresFromSubjects,
  parseOpenLibrarySearch,
  parseWorkDescription,
} from '../../../packages/domain/src/books';
import fs from 'node:fs';

describe('book genres from Open Library subjects (ADR-065)', () => {
  it('keeps the three most mentioned genres', () => {
    expect(
      genresFromSubjects(['Fantasy fiction', 'Magic', 'Wizards', 'Juvenile fiction', 'Young adult', 'Romance', 'Horror tales'])
    ).toEqual(['fantasy', 'young_adult', 'romance']);
  });
  it('does not mistake look-alike words', () => {
    expect(genresFromSubjects(['Imagination', 'Computer science'])).not.toContain('fantasy');
    expect(genresFromSubjects(['Science fiction'])).toEqual(['sci_fi']);
    expect(genresFromSubjects(['Nonfiction', 'Whales'])).toEqual(['other_nonfiction']);
    expect(genresFromSubjects(['Fiction, general'])).toEqual(['other_fiction']);
    expect(genresFromSubjects([])).toEqual([]);
  });
  it('the database allows exactly the same genres', () => {
    const sql = fs.readFileSync('supabase/migrations/20261222000600_book_genres_cover_review.sql', 'utf8');
    const list = sql.slice(sql.indexOf('array['), sql.indexOf(']::text[]'));
    expect([...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()).toEqual([...BOOK_GENRES].sort());
  });
});

describe('reading Open Library results', () => {
  it('maps what it can and skips broken entries', () => {
    const results = parseOpenLibrarySearch({
      docs: [
        { key: '/works/OL1W', title: ' Atomic Habits ', author_name: ['James Clear'], first_publish_year: 2018, number_of_pages_median: 319, cover_i: 12539702, subject: ['Self-help', 'Habit'] },
        { key: '/works/OL2W', title: 'T'.repeat(300), number_of_pages_median: 99999, cover_i: -1, subject: 'x' },
        { title: 'No key' },
        null,
      ],
    });
    expect(results[0]).toEqual({ key: '/works/OL1W', title: 'Atomic Habits', author: 'James Clear', year: 2018, totalPages: 319, coverId: 12539702, hardcoverId: null, coverUrl: null, genres: ['self_help'] });
    expect(results[1]).toMatchObject({ author: null, totalPages: null, coverId: null, genres: [] });
    expect(results[1]!.title).toHaveLength(140);
    expect(results).toHaveLength(2);
    expect(parseOpenLibrarySearch('<html>')).toEqual([]);
  });
  it('marks Filipino books by author or by language, but not books translated everywhere', () => {
    const doc = (extra: object) => parseOpenLibrarySearch({ docs: [{ key: '/works/OL1W', title: 'T', ...extra }] })[0]!.filipino;
    expect(doc({ author_name: ['José Rizal'] })).toBe(true);
    expect(doc({ author_name: ['F. Sionil José'] })).toBe(true);
    expect(doc({ author_name: ['New Writer'], language: ['tgl'] })).toBe(true);
    expect(doc({ author_name: ['J. K. Rowling'], language: ['eng', 'spa', 'fre', 'ger', 'tgl'] })).toBeUndefined();
    expect(doc({ author_name: ['James Clear'], language: ['eng'] })).toBeUndefined();
  });
  it('builds cover links only from a real number', () => {
    expect(bookCoverUrl(12)).toBe('https://covers.openlibrary.org/b/id/12-M.jpg?default=false');
    expect(bookCoverUrl(null)).toBeNull();
  });
});

describe('book descriptions', () => {
  it('reads both shapes and removes links, markup and edition lists', () => {
    expect(parseWorkDescription({ description: 'Plain text.' })).toBe('Plain text.');
    expect(
      parseWorkDescription({
        description: {
          type: '/type/text',
          value: 'A **bold** tale of [Arrakis](https://x.y).\r\n\r\nIt has *sand*. ([source][1])\r\n\r\n[1]: https://x.y/z\r\n----------\r\nAlso contained in:\r\n- Box set',
        },
      })
    ).toBe('A bold tale of Arrakis.\n\nIt has sand.');
  });
  it('is null without one, and ends long ones at a sentence', () => {
    for (const bad of [null, {}, { description: '  ' }, { description: { value: 3 } }]) expect(parseWorkDescription(bad)).toBeNull();
    const long = parseWorkDescription({ description: 'This is a sentence. '.repeat(100) })!;
    expect(long.length).toBeLessThanOrEqual(1200);
    expect(long.endsWith('sentence.')).toBe(true);
  });
});

describe('finding a book she already has', () => {
  const mine = [{ title: 'Atomic Habits', author: 'James Clear' }, { title: 'It', author: 'Stephen King' }];
  it('ignores case, accents, subtitles and extra authors', () => {
    expect(findSameBook(mine, 'atomic habits: an easy & proven way', 'Clear, James')).toBe(mine[0]);
    expect(findSameBook(mine, 'Atomic Habits', null)).toBe(mine[0]);
  });
  it('keeps same-titled books by other people apart', () => {
    expect(findSameBook(mine, 'It', 'Alexa Chung')).toBeNull();
    expect(findSameBook(mine, 'Italy', null)).toBeNull();
    expect(findSameBook([{ title: 'Worthless', author: 'B' }], 'Worthless', 'Jonaxx')).toBeNull();
    const saga = [{ title: 'Saga: Volume 1', author: 'X Y' }];
    expect(findSameBook(saga, 'Saga: Volume 2', 'X Y')).toBeNull();
  });
});

describe('finish estimate', () => {
  const book = { id: 'a', status: 'reading' as const, totalPages: 300, currentPage: 100 };
  const log = (date: string, pages: number, bookId = 'a') => ({ bookId, date, pages });
  it('uses her typical day and how often she reads', () => {
    // 20 pages on 3 of the last 4 days = 15 a day; 200 pages left = 14 days.
    expect(finishEstimate(book, [log('2027-01-07', 20), log('2027-01-08', 20), log('2027-01-10', 20)], '2027-01-10')).toBe('2027-01-24');
  });
  it('is not thrown off by one big catch-up entry', () => {
    expect(finishEstimate(book, [log('2027-01-08', 80), log('2027-01-09', 10), log('2027-01-10', 10)], '2027-01-10')).toBe('2027-01-30');
  });
  it('stays quiet without enough to go on', () => {
    expect(finishEstimate(book, [log('2027-01-09', 20), log('2027-01-10', 20)], '2027-01-10')).toBeNull();
    expect(finishEstimate(book, [log('2026-12-01', 20), log('2026-12-02', 20), log('2026-12-03', 20)], '2027-01-10')).toBeNull();
    expect(finishEstimate({ ...book, totalPages: null }, [], '2027-01-10')).toBeNull();
  });
});
