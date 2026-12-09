import { describe, expect, it } from 'vitest';
import {
  addCalendarDays,
  diffCalendarDays,
  getManilaDateString,
  getManilaWeekBounds,
} from '../../../src/domain/dates';

describe('src/domain/dates (Asia/Manila & Sunday Reset ADR-014)', () => {
  it('computes Manila calendar date across UTC midnight boundaries', () => {
    // 2026-12-12 16:30 UTC === 2026-12-13 00:30 Asia/Manila (Sunday!)
    const utcInstant = new Date('2026-12-12T16:30:00.000Z');
    expect(getManilaDateString(utcInstant)).toBe('2026-12-13');
  });

  it('maps Monday–Sunday weeks with Sunday as the closing Reset Day', () => {
    const sunday = getManilaWeekBounds('2026-12-13'); // Sunday
    expect(sunday).toEqual({
      weekStart: '2026-12-07',
      weekEnd: '2026-12-13',
      isSunday: true,
    });

    const monday = getManilaWeekBounds('2026-12-14'); // Next Monday
    expect(monday).toEqual({
      weekStart: '2026-12-14',
      weekEnd: '2026-12-20',
      isSunday: false,
    });

    const wednesday = getManilaWeekBounds('2026-12-09');
    expect(wednesday).toEqual({
      weekStart: '2026-12-07',
      weekEnd: '2026-12-13',
      isSunday: false,
    });
  });

  it('adds and diffs calendar days accurately across leap years', () => {
    expect(addCalendarDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(diffCalendarDays('2026-12-07', '2026-12-13')).toBe(6);
  });
});
