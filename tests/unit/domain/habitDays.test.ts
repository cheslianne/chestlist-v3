import { describe, expect, it } from 'vitest';
import {
  computeMonthlyHabitAnalytics,
  computeScheduledStreaks,
  describeHabitDays,
  isHabitDueOn,
  normalizeDaysOfWeek,
  weekdayOf,
  type DomainHabit,
  type DomainHabitLog,
} from '../../../src/domain/habits';

const SUNDAYS_DEC_2026 = ['2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27'];

function habit(id: string, daysOfWeek: number[] | null): DomainHabit {
  return {
    id,
    title: id,
    cadence: 'daily',
    weeklyGoalCount: daysOfWeek ? daysOfWeek.length : 7,
    daysOfWeek,
    lifeArea: 'growth',
    icon: 'sprout',
    color: '#6D8C54',
    isArchived: false,
    sortOrder: 0,
  };
}

const log = (habitId: string, logDate: string): DomainHabitLog => ({
  id: `${habitId}-${logDate}`,
  habitId,
  logDate,
  completed: true,
});

describe('habit pick days (ADR-041)', () => {
  it('knows the day of the week', () => {
    expect(weekdayOf('2026-12-13')).toBe(0); // Sunday
    expect(weekdayOf('2026-12-14')).toBe(1); // Monday
    expect(weekdayOf('2027-01-01')).toBe(5); // Friday
  });

  it('normalizes picked days; none or all seven mean every day', () => {
    expect(normalizeDaysOfWeek([0])).toEqual([0]);
    expect(normalizeDaysOfWeek([5, 1, 3, 1])).toEqual([1, 3, 5]);
    expect(normalizeDaysOfWeek([])).toBeNull();
    expect(normalizeDaysOfWeek([0, 1, 2, 3, 4, 5, 6])).toBeNull();
    expect(normalizeDaysOfWeek([7, -1, 2.5, 'x'])).toBeNull();
    expect(normalizeDaysOfWeek(null)).toBeNull();
  });

  it('is due only on picked days', () => {
    const sunday = habit('church', [0]);
    expect(isHabitDueOn(sunday, '2026-12-13')).toBe(true);
    expect(isHabitDueOn(sunday, '2026-12-14')).toBe(false);
    expect(isHabitDueOn(habit('read', null), '2026-12-14')).toBe(true);
  });

  it('describes the days in words', () => {
    expect(describeHabitDays(null)).toBe('Every day');
    expect(describeHabitDays([0])).toBe('Sundays');
    expect(describeHabitDays([1, 3, 5])).toBe('Mon, Wed and Fri');
    expect(describeHabitDays([1, 2, 3, 4, 5])).toBe('Weekdays');
    expect(describeHabitDays([0, 6])).toBe('Weekends');
  });

  it('counts streaks over due days only', () => {
    // Done the last three Sundays; checked on the Monday after.
    expect(
      computeScheduledStreaks(['2026-11-29', '2026-12-06', '2026-12-13'], [0], '2026-12-14')
    ).toEqual({ currentStreak: 3, bestStreak: 3 });
    // A missed Sunday breaks it.
    expect(computeScheduledStreaks(['2026-11-29', '2026-12-13'], [0], '2026-12-14')).toEqual({
      currentStreak: 1,
      bestStreak: 1,
    });
    // On a Sunday not yet ticked, the streak still stands.
    expect(computeScheduledStreaks(['2026-12-06'], [0], '2026-12-13')).toEqual({
      currentStreak: 1,
      bestStreak: 1,
    });
  });

  it('month goal and daily progress use due days', () => {
    const analytics = computeMonthlyHabitAnalytics({
      habits: [habit('church', [0]), habit('read', null)],
      logs: [
        ...SUNDAYS_DEC_2026.slice(0, 2).map((d) => log('church', d)),
        log('read', '2026-12-14'),
      ],
      year: 2026,
      month: 12,
      todayStr: '2026-12-14',
    });
    const church = analytics.perHabit.find((h) => h.habitId === 'church')!;
    expect(church.goalDays).toBe(4);
    expect(church.doneDays).toBe(2);
    expect(church.percentage).toBe(50);
    expect(church.currentStreak).toBe(2);

    const monday = analytics.dailyForest.find((p) => p.date === '2026-12-14')!;
    expect(monday.totalHabits).toBe(1); // only "read" is due on a Monday
    expect(monday.percentage).toBe(100);
    const sunday = analytics.dailyForest.find((p) => p.date === '2026-12-13')!;
    expect(sunday.totalHabits).toBe(2);
    expect(analytics.momentumRings.todayPct).toBe(100);
  });
});
