import { describe, expect, it } from 'vitest';
import {
  energyNumberToLevel,
  planTop3Sync,
  resolveCheckinEnergy,
  resolvePositive,
  resolvePriorities,
  shouldCopyPositiveToWin,
  top3ForDate,
} from '../../../src/domain/sharedDay';
import { checkinMoodLabelsByDate, isEveningHour } from '../../../src/domain/checkins';
import { computePersonalPatternStats } from '../../../src/domain/energy';
import type { PlannerTask } from '../../../src/types';

const task = (over: Partial<PlannerTask>): PlannerTask => ({
  id: 't',
  projectId: null,
  title: 'Task',
  category: 'General',
  priority: 'high',
  status: 'not_started',
  wasStartedBefore: false,
  isTopThree: true,
  scheduledDate: '2026-12-14',
  dueDate: null,
  estimatedMinutes: null,
  completedAt: null,
  deferredFromWeek: null,
  sortOrder: 0,
  createdAt: '2026-12-14T00:00:00Z',
  ...over,
});

describe('shared day (ADR-034)', () => {
  it('maps check-in energy to the Overview picker and back', () => {
    expect([1, 2, 3, 4, 5].map(energyNumberToLevel)).toEqual(['rest', '30', '50', '100', '100']);
    expect(resolveCheckinEnergy(5, '100')).toBe(5); // same bucket keeps the 1–5 answer
    expect(resolveCheckinEnergy(5, '30')).toBe(2); // Overview changed later
    expect(resolveCheckinEnergy(null, 'rest')).toBe(1);
    expect(resolveCheckinEnergy(3, null)).toBe(3);
  });

  it("takes the day's starred tasks as the Top 3, in Planner order", () => {
    const tasks = [
      task({ id: 'b', title: 'Second', sortOrder: 2 }),
      task({ id: 'a', title: 'First', sortOrder: 1, status: 'done' }),
      task({ id: 'x', title: 'Other day', scheduledDate: '2026-12-13' }),
      task({ id: 'y', title: 'Not starred', isTopThree: false }),
    ];
    expect(top3ForDate(tasks, '2026-12-14')).toEqual([
      { id: 'a', title: 'First', done: true },
      { id: 'b', title: 'Second', done: false },
    ]);
    expect(resolvePriorities([{ text: 'typed', done: false }], [])).toEqual([
      { text: 'typed', done: false },
    ]);
  });

  it('plans Planner changes so the Top 3 matches the check-in, never deleting', () => {
    const plan = planTop3Sync(
      [
        { text: ' first ', done: true },
        { text: 'New thing', done: false },
      ],
      [
        { id: 'a', title: 'First', done: false },
        { id: 'b', title: 'Dropped', done: false },
      ]
    );
    expect(plan).toEqual({
      create: [{ title: 'New thing', done: false }],
      update: [{ id: 'a', done: true }],
      unstar: ['b'],
    });
  });

  it('copies the good thing to the End-of-Day win without overwriting a Planner-written win', () => {
    expect(shouldCopyPositiveToWin('Passed!', '', '')).toBe(true);
    expect(shouldCopyPositiveToWin('Passed!!', 'Passed!', 'Passed!')).toBe(true);
    expect(shouldCopyPositiveToWin('Passed!', '', 'Wrote in Planner')).toBe(false);
    expect(shouldCopyPositiveToWin('  ', '', '')).toBe(false);
    expect(resolvePositive('', 'Win from Planner')).toBe('Win from Planner');
    expect(resolvePositive('Mine', 'Win')).toBe('Mine');
  });

  it('counts check-in moods in Mood & Patterns and keeps older picker moods', () => {
    const moods = checkinMoodLabelsByDate([
      { logDate: '2026-12-13', emotions: ['happy', 'tired'] },
      { logDate: '2026-12-14', emotions: [] },
    ]);
    expect(moods).toEqual({ '2026-12-13': ['Happy', 'Tired'] });
    const stats = computePersonalPatternStats(
      [
        { logDate: '2026-12-13', mood: 'Calm' }, // replaced by that day's check-in moods
        { logDate: '2026-12-01', mood: 'Calm' }, // older history kept
      ],
      moods
    );
    expect(stats.moodCounts).toEqual({ Happy: 1, Tired: 1, Calm: 1 });
    expect(stats.daysTracked).toBe(2);
  });

  it('treats 5 PM onward as evening', () => {
    expect(isEveningHour(16)).toBe(false);
    expect(isEveningHour(17)).toBe(true);
  });
});
