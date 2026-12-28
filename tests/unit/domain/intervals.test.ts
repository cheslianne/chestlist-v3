import { describe, expect, it } from 'vitest';
import {
  mergeWatchDay,
  parseIntervalsActivities,
  parseIntervalsWellness,
} from '@chestlist/domain/intervals';

const watch = {
  logDate: '2026-12-15',
  sleepMinutes: 203,
  sleepScore: 60,
  restingHr: 54,
  steps: 20385,
};
const saved = {
  sleepMinutes: null,
  sleepScore: null,
  bedtime: null,
  restingHr: null,
  steps: null,
  source: 'manual' as const,
};

describe('Intervals.icu wellness (ADR-069)', () => {
  it('reads sleep, score, resting heart rate and steps per day', () => {
    expect(
      parseIntervalsWellness([
        { id: '2026-12-15', sleepSecs: 12180, sleepScore: 60, restingHR: 54, steps: 20385 },
        { id: '2026-12-14', sleepSecs: 15960, sleepScore: 57.0, restingHR: 49, steps: 1588 },
      ])
    ).toEqual([
      { logDate: '2026-12-14', sleepMinutes: 266, sleepScore: 57, restingHr: 49, steps: 1588 },
      watch,
    ]);
  });

  it('leaves out empty days, impossible values and junk', () => {
    expect(
      parseIntervalsWellness([
        { id: '2026-12-10', sleepSecs: null, restingHR: null, steps: 0, ctl: 1.2 },
        { id: '2026-12-11', sleepSecs: 999999, restingHR: 5, steps: -3 },
        { id: 'nope', steps: 100 },
        null,
        'x',
      ])
    ).toEqual([]);
    expect(parseIntervalsWellness({ error: 'x' })).toEqual([]);
  });
});

describe('mergeWatchDay', () => {
  it('fills an empty day, also one with only a mood check-in', () => {
    const all = {
      sleepMinutes: 203,
      sleepScore: 60,
      restingHr: 54,
      steps: 20385,
      source: 'huawei_api',
    };
    expect(mergeWatchDay(watch, null)).toEqual(all);
    expect(mergeWatchDay(watch, saved)).toEqual(all);
  });

  it('keeps sleep she typed, and its label, but still fills the rest', () => {
    expect(mergeWatchDay(watch, { ...saved, sleepMinutes: 420 })).toEqual({
      restingHr: 54,
      steps: 20385,
    });
  });

  it('keeps screenshot sleep and export sleep, which have a bedtime', () => {
    expect(
      mergeWatchDay(watch, {
        ...saved,
        sleepMinutes: 200,
        bedtime: '02:10',
        source: 'huawei_screenshot',
      })
    ).toEqual({ restingHr: 54, steps: 20385 });
    expect(
      mergeWatchDay(watch, { ...watch, sleepMinutes: 200, bedtime: '02:10', source: 'huawei_api' })
    ).toBeNull();
  });

  it('keeps the night sleep when a nap only raises the total', () => {
    const night = {
      sleepMinutes: 414,
      sleepScore: 78,
      bedtime: null,
      restingHr: 53,
      steps: 3000,
      source: 'huawei_api' as const,
    };
    const later = { logDate: '2026-12-23', sleepMinutes: 471, sleepScore: 78, restingHr: 53, steps: 3535 };
    expect(mergeWatchDay(later, night)).toEqual({ steps: 3535, source: 'huawei_api' });
    // More night sleep (she fell asleep again) changes the score too.
    expect(mergeWatchDay({ ...later, sleepScore: 84 }, night)).toMatchObject({
      sleepMinutes: 471,
      sleepScore: 84,
    });
  });

  it('updates its own earlier numbers, never lowers steps, and skips unchanged days', () => {
    const own = { ...watch, bedtime: null, source: 'huawei_api' as const };
    expect(mergeWatchDay({ ...watch, sleepMinutes: 210, sleepScore: 62, steps: 100 }, own)).toEqual({
      sleepMinutes: 210,
      sleepScore: 62,
      source: 'huawei_api',
    });
    expect(mergeWatchDay(watch, own)).toBeNull();
  });
});

describe('Intervals.icu workouts', () => {
  it('uses the UTC start, Manila days and moving time', () => {
    expect(
      parseIntervalsActivities([
        {
          id: 'i1',
          type: 'Walk',
          start_date: '2026-12-15T22:30:00Z',
          start_date_local: '2026-12-15T22:30:00',
          moving_time: 1800,
          elapsed_time: 2400,
          distance: 2100.4,
        },
        {
          id: 'i2',
          type: 'VirtualRide',
          start_date_local: '2026-12-15T07:00:00',
          elapsed_time: 600,
        },
        { id: 'i3', type: 'Run' },
      ])
    ).toEqual([
      {
        externalId: 'icu:i1',
        activityDate: '2026-12-16',
        kind: 'walk',
        startAt: '2026-12-15T22:30:00.000Z',
        durationMinutes: 30,
        distanceMeters: 2100,
      },
      {
        externalId: 'icu:i2',
        activityDate: '2026-12-15',
        kind: 'cycle',
        startAt: '2026-12-14T23:00:00.000Z',
        durationMinutes: 10,
        distanceMeters: null,
      },
    ]);
  });
});
