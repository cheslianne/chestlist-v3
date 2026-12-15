import { describe, expect, it } from 'vitest';
import { addCalendarDays } from '../../../src/domain/dates';
import {
  clampDailyStepGoal,
  computeFitnessStreak,
  DEFAULT_DAILY_STEP_GOAL,
  dueWalkStreakRewards,
  nextWalkStreakMilestone,
} from '../../../src/domain/fitness';

const days = (entries: Array<[string, number | null]>) =>
  entries.map(([date, steps]) => ({ date, steps }));

describe('Domain: fitness streak', () => {
  it('counts consecutive days that reach the step goal, including today', () => {
    const result = computeFitnessStreak({
      today: '2026-12-13',
      goalSteps: 5000,
      days: days([
        ['2026-12-10', 4000],
        ['2026-12-11', 6000],
        ['2026-12-12', 5000],
        ['2026-12-13', 7200],
      ]),
      activityDates: [],
    });
    expect(result.currentStreak).toBe(3);
    expect(result.todayDone).toBe(true);
    expect(result.streakAtRisk).toBe(false);
    expect(result.todaySteps).toBe(7200);
  });

  it('keeps the streak alive (at risk) while today is still in progress', () => {
    const result = computeFitnessStreak({
      today: '2026-12-13',
      goalSteps: 5000,
      days: days([
        ['2026-12-11', 6000],
        ['2026-12-12', 8000],
        ['2026-12-13', 1200],
      ]),
      activityDates: [],
    });
    expect(result.currentStreak).toBe(2);
    expect(result.todayDone).toBe(false);
    expect(result.streakAtRisk).toBe(true);
  });

  it('breaks the streak after a missed day', () => {
    const result = computeFitnessStreak({
      today: '2026-12-13',
      goalSteps: 5000,
      days: days([
        ['2026-12-10', 9000],
        ['2026-12-11', 900],
        ['2026-12-12', null],
      ]),
      activityDates: [],
    });
    expect(result.currentStreak).toBe(0);
    expect(result.streakAtRisk).toBe(false);
    expect(result.bestStreak).toBe(1);
  });

  it('counts a recorded walk even when steps fall short of the goal', () => {
    const result = computeFitnessStreak({
      today: '2026-12-13',
      goalSteps: 10000,
      days: days([
        ['2026-12-12', 3000],
        ['2026-12-13', 2500],
      ]),
      activityDates: ['2026-12-12', '2026-12-13', '2026-12-13'],
    });
    expect(result.currentStreak).toBe(2);
    expect(result.last7Days[6]).toEqual({
      date: '2026-12-13',
      steps: 2500,
      activityCount: 2,
      done: true,
    });
  });

  it('finds the best streak across history and ignores future dates', () => {
    const result = computeFitnessStreak({
      today: '2026-03-02',
      goalSteps: 5000,
      days: days([
        ['2026-02-26', 6000],
        ['2026-02-27', 6000],
        ['2026-02-28', 6000],
        ['2026-03-01', 6000], // crosses month end (non-leap year)
        ['2026-03-02', 100],
        ['2026-03-05', 99999],
      ]),
      activityDates: ['2026-03-04'],
    });
    expect(result.bestStreak).toBe(4);
    expect(result.currentStreak).toBe(4);
    expect(result.lastActiveDate).toBe('2026-03-01');
    expect(result.last7Days.map((d) => d.date)).toEqual([
      '2026-02-24',
      '2026-02-25',
      '2026-02-26',
      '2026-02-27',
      '2026-02-28',
      '2026-03-01',
      '2026-03-02',
    ]);
  });

  it('clamps the daily step goal to a sane range', () => {
    expect(clampDailyStepGoal(5000)).toBe(5000);
    expect(clampDailyStepGoal(5049)).toBe(5000);
    expect(clampDailyStepGoal(10)).toBe(1000);
    expect(clampDailyStepGoal(900000)).toBe(50000);
    expect(clampDailyStepGoal('abc')).toBe(DEFAULT_DAILY_STEP_GOAL);
  });
});

describe('Domain: walking-streak Chesty rewards', () => {
  const streakOf = (n: number, today = '2026-12-14') =>
    computeFitnessStreak({
      today,
      goalSteps: 5000,
      days: Array.from({ length: n }, (_, i) => ({
        date: addCalendarDays(today, -i),
        steps: 6000,
      })),
      activityDates: [],
    });

  it('tracks the first day of the current streak run', () => {
    expect(streakOf(3).currentStreakStartDate).toBe('2026-12-12');
    expect(streakOf(0).currentStreakStartDate).toBeNull();
  });

  it('pays each reached milestone, keyed to the run start so it pays once per run', () => {
    expect(dueWalkStreakRewards(streakOf(6))).toEqual([]);
    expect(dueWalkStreakRewards(streakOf(31)).map((r) => [r.days, r.stars, r.dedupeKey])).toEqual([
      [7, 20, 'walk_streak:7:2026-11-14'],
      [30, 60, 'walk_streak:30:2026-11-14'],
    ]);
  });

  it('points to the next milestone', () => {
    expect(nextWalkStreakMilestone(0)).toEqual({ days: 7, stars: 20 });
    expect(nextWalkStreakMilestone(7)).toEqual({ days: 30, stars: 60 });
    expect(nextWalkStreakMilestone(100)).toBeNull();
  });
});
