import { describe, expect, it } from 'vitest';
import {
  breakLabel,
  buildDayTimeline,
  formatDurationShort,
  manilaMinuteOfDay,
} from '@chestlist/domain/dayTimeline';

const b = (id: string, start: number, end: number) => ({
  id,
  startMinute: start,
  endMinute: end,
  isCompleted: false,
});

describe('day timeline', () => {
  const blocks = [
    b('lunch', 14 * 60, 15 * 60),
    b('wake', 510, 525),
    b('work', 525, 600),
    b('gym', 18 * 60, 19 * 60),
  ];

  it('orders blocks and marks past, now with minutes left, next and later', () => {
    const rows = buildDayTimeline(blocks, 581);
    const blockRows = rows.filter((r) => r.kind === 'block');
    expect(blockRows.map((r) => (r.kind === 'block' ? [r.block.id, r.state] : null))).toEqual([
      ['wake', 'past'],
      ['work', 'now'],
      ['lunch', 'next'],
      ['gym', 'later'],
    ]);
    const now = blockRows[1];
    expect(now.kind === 'block' && now.minutesLeft).toBe(19);
    expect(now.kind === 'block' && Math.round(now.progress * 100)).toBe(75);
  });

  it('inserts breaks of 30 minutes or more and flags the one happening now', () => {
    const rows = buildDayTimeline(blocks, 12 * 60);
    const gaps = rows.filter((r) => r.kind === 'gap');
    expect(gaps).toHaveLength(2);
    expect(gaps[0]).toMatchObject({ startMinute: 600, endMinute: 840, minutes: 240, isNow: true });
    expect(gaps[1]).toMatchObject({ minutes: 180, isNow: false });
  });

  it('skips short gaps and overlapping blocks never create a break', () => {
    const rows = buildDayTimeline([b('a', 60, 120), b('b', 90, 200), b('c', 220, 260)], null);
    expect(rows.filter((r) => r.kind === 'gap')).toHaveLength(0);
  });

  it('another day: all later, or all past for an earlier day', () => {
    expect(
      buildDayTimeline(blocks, null).every((r) => r.kind !== 'block' || r.state === 'later')
    ).toBe(true);
    const past = buildDayTimeline(blocks, null, true);
    expect(past.every((r) => r.kind !== 'block' || (r.state === 'past' && r.progress === 1))).toBe(
      true
    );
  });

  it('labels durations and breaks in plain words', () => {
    expect(formatDurationShort(15)).toBe('15 min');
    expect(formatDurationShort(60)).toBe('1 hour');
    expect(formatDurationShort(90)).toBe('1 hr 30 min');
    expect(formatDurationShort(120)).toBe('2 hours');
    expect(breakLabel(60)).toBe('A 1 hour break.');
  });

  it('reads the Manila clock', () => {
    expect(manilaMinuteOfDay(new Date('2026-12-18T01:41:00Z'))).toBe(9 * 60 + 41);
  });
});

import { gridHourRange, layoutTimeGrid } from '@chestlist/domain/dayTimeline';

describe('time grid lanes (ADR-055)', () => {
  it('puts overlapping blocks side by side and leaves others full width', () => {
    const p = layoutTimeGrid([
      { id: 'routine', startMinute: 420, endMinute: 540 },
      { id: 'plants', startMinute: 510, endMinute: 525 },
      { id: 'standup', startMinute: 555, endMinute: 570 },
      { id: 'deep', startMinute: 570, endMinute: 825 },
      { id: 'lunch', startMinute: 840, endMinute: 900 },
    ]);
    const by = Object.fromEntries(p.map((x) => [x.id, x]));
    expect(by.routine).toEqual({ id: 'routine', lane: 0, lanes: 2 });
    expect(by.plants).toEqual({ id: 'plants', lane: 1, lanes: 2 });
    expect(by.standup.lanes).toBe(1);
    expect(by.deep.lanes).toBe(1);
    expect(by.lunch).toEqual({ id: 'lunch', lane: 0, lanes: 1 });
  });

  it('reuses a lane once it frees up inside a chain of overlaps', () => {
    const p = layoutTimeGrid([
      { id: 'a', startMinute: 0, endMinute: 60 },
      { id: 'b', startMinute: 30, endMinute: 90 },
      { id: 'c', startMinute: 60, endMinute: 120 },
    ]);
    const by = Object.fromEntries(p.map((x) => [x.id, x]));
    expect(by.c.lane).toBe(0);
    expect(p.every((x) => x.lanes === 2)).toBe(true);
  });

  it('shows at least 7 AM to 9 PM and widens for early or late blocks', () => {
    expect(gridHourRange([])).toEqual({ startHour: 7, endHour: 21 });
    expect(gridHourRange([{ id: 'x', startMinute: 330, endMinute: 1410 }])).toEqual({
      startHour: 5,
      endHour: 24,
    });
  });
});
