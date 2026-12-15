import { describe, expect, it } from 'vitest';
import {
  buildShelf,
  entriesInMonth,
  MAX_STRIP_MOODS,
  monthCalendar,
  sampleEvenly,
  shelfYears,
} from '@chestlist/domain/diaryShelf';
import type { DiaryMood } from '@chestlist/domain/types';

const e = (id: string, date: string, mood: DiaryMood, createdAt = 0) => ({
  id,
  date,
  mood,
  createdAt,
});

describe('diary month shelf (ADR-035)', () => {
  const entries = [
    e('a', '2026-12-14', 'Happy', 2),
    e('b', '2026-12-14', 'Grateful', 1),
    e('c', '2026-12-01', 'Tired'),
    e('d', '2026-02-10', 'Calm'),
    e('old', '2025-07-04', 'Sad'),
  ];

  it('builds 12 books from January, with counts and moods in date order', () => {
    const shelf = buildShelf(entries, 2026);
    expect(shelf).toHaveLength(12);
    expect(shelf[0]).toMatchObject({ month: 1, name: 'January', count: 0, strip: [] });
    expect(shelf[1]).toMatchObject({ name: 'February', count: 1, strip: ['Calm'] });
    expect(shelf[11]).toMatchObject({ count: 3, strip: ['Tired', 'Grateful', 'Happy'] });
  });

  it('keeps long mood strips readable', () => {
    const many = Array.from({ length: 31 }, (_, i) => i);
    const picked = sampleEvenly(many, MAX_STRIP_MOODS);
    expect(picked).toHaveLength(MAX_STRIP_MOODS);
    expect(picked[0]).toBe(0);
    expect(picked.at(-1)).toBe(30);
  });

  it('offers every year with entries plus the current year, newest first', () => {
    expect(shelfYears(entries, 2027)).toEqual([2027, 2026, 2025]);
  });

  it("lists a month's entries newest first", () => {
    expect(entriesInMonth(entries, 2026, 12).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('lays out a Monday-first calendar with mood dots per day', () => {
    const rows = monthCalendar(entries, 2026, 12); // Dec 1 2026 is a Tuesday
    expect(rows[0][0].date).toBeNull();
    expect(rows[0][1]).toMatchObject({ day: 1, moods: ['Tired'], firstEntryId: 'c' });
    const dec14 = rows.flat().find((c) => c.day === 14);
    expect(dec14).toMatchObject({ moods: ['Grateful', 'Happy'], firstEntryId: 'b' });
    expect(rows.every((r) => r.length === 7)).toBe(true);
    expect(rows.flat().filter((c) => c.day != null)).toHaveLength(31);
  });
});
