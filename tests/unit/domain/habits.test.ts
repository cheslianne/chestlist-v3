import { describe, expect, it } from 'vitest';
import {
  computeHabitStreaks,
  computeMonthlyHabitAnalytics,
  computeYearlyHabitDashboard,
  getHabitTreeStage,
  type DomainHabit,
  type DomainHabitLog,
} from '../../../src/domain/habits';

const HABITS: DomainHabit[] = [
  {
    id: 'h1',
    title: 'Hydrate 8 cups',
    cadence: 'daily',
    weeklyGoalCount: 5,
    lifeArea: 'health',
    icon: 'droplets',
    color: '#2C5E5A',
    isArchived: false,
    sortOrder: 0,
  },
  {
    id: 'h2',
    title: 'Study 30m',
    cadence: 'daily',
    weeklyGoalCount: 5,
    lifeArea: 'career',
    icon: 'book',
    color: '#B85D43',
    isArchived: false,
    sortOrder: 1,
  },
];

describe('domain/habits (R-40, R-41, R-42)', () => {
  it('maps completion percentages to the exact 5-stage Growing Habit Tree', () => {
    expect(getHabitTreeStage(0).stage).toBe(1);
    expect(getHabitTreeStage(0).name).toBe('Seed');
    expect(getHabitTreeStage(1).stage).toBe(2);
    expect(getHabitTreeStage(39).stage).toBe(2);
    expect(getHabitTreeStage(40).stage).toBe(3);
    expect(getHabitTreeStage(69).stage).toBe(3);
    expect(getHabitTreeStage(70).stage).toBe(4);
    expect(getHabitTreeStage(99).stage).toBe(4);
    expect(getHabitTreeStage(100).stage).toBe(5);
    expect(getHabitTreeStage(100).name).toBe('Full Bloom');
  });

  it('computes consecutive day streaks and goal-based weekly streaks accurately', () => {
    const streaks = computeHabitStreaks(
      ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-07', '2026-12-08', '2026-12-09'],
      3,
      '2026-12-09'
    );
    expect(streaks.currentStreak).toBe(3);
    expect(streaks.bestStreak).toBe(3);
    expect(streaks.goalWeeksStreak).toBe(2); // Both week of Nov 30 and week of Dec 7 met 3/wk
  });

  it('computes Monthly Habit Analytics, Daily Forest, Weekly Bars, and Best Week', () => {
    const logs: DomainHabitLog[] = [
      { id: '1', habitId: 'h1', logDate: '2026-12-09', completed: true, durationMinutes: 15 },
      { id: '2', habitId: 'h2', logDate: '2026-12-09', completed: true, durationMinutes: 30 },
      { id: '3', habitId: 'h1', logDate: '2026-12-08', completed: true },
    ];

    const analytics = computeMonthlyHabitAnalytics({
      habits: HABITS,
      logs,
      year: 2026,
      month: 12,
      todayStr: '2026-12-09',
    });

    expect(analytics.daysInMonth).toBe(31);
    expect(analytics.todayTree.stage).toBe(5); // 2/2 = 100% Full Bloom
    expect(analytics.momentumRings.todayPct).toBe(100);
    expect(analytics.topHabits[0].habitId).toBe('h1');
    expect(analytics.dailyForest).toHaveLength(31);
    expect(analytics.dailyForest[8].treeStage).toBe(5); // Dec 9
    expect(analytics.dailyForest[7].treeStage).toBe(3); // Dec 8 (50% -> Sapling)
    expect(analytics.bestWeekIndex).toBe(2); // Days 8..14
    expect(analytics.perHabit.find((h) => h.habitId === 'h2')?.totalMinutes).toBe(30);
  });

  it('computes Yearly Dashboard combining 12 monthly trees with Sleep & Mood stats', () => {
    const logs: DomainHabitLog[] = [
      { id: '1', habitId: 'h1', logDate: '2026-12-09', completed: true },
      { id: '2', habitId: 'h2', logDate: '2026-12-09', completed: true },
    ];

    const yearly = computeYearlyHabitDashboard({
      habits: HABITS,
      logs,
      energyLogs: [
        { logDate: '2026-12-09', sleepMinutes: 480, mood: 'Calm' },
        { logDate: '2026-12-08', sleepMinutes: 420, mood: 'Calm' },
      ],
      year: 2026,
      todayStr: '2026-12-09',
    });

    expect(yearly.months).toHaveLength(12);
    expect(yearly.yearInNumbers.habitsTicked).toBe(2);
    expect(yearly.yearInNumbers.perfectDaysCount).toBe(1);
    expect(yearly.yearInNumbers.bestMonthLabel).toBe('Dec');
    expect(yearly.yearInNumbers.avgSleepMinutes).toBe(450);
    expect(yearly.months[11].topMood).toBe('Calm');
  });
});
