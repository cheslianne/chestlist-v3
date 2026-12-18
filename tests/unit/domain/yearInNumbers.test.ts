import { describe, expect, it } from 'vitest';
import {
  energyByMonth,
  habitTicksByWeek,
  tasksThisWeek,
  yearHeat,
  yearNumbers,
} from '@chestlist/domain/yearInNumbers';
import type { CheckinGridDay } from '@chestlist/domain/types';

const day = (logDate: string, over: Partial<CheckinGridDay> = {}): CheckinGridDay => ({
  logDate,
  sleepQuality: null,
  energy: null,
  emotions: [],
  criedCount: null,
  waterGlasses: null,
  screenTimeMinutes: null,
  habits: [] as unknown as CheckinGridDay['habits'],
  moments: [] as unknown as CheckinGridDay['moments'],
  prioritiesTotal: 0,
  prioritiesDone: 0,
  sleepMinutes: null,
  steps: null,
  habitsDone: [],
  focus: { studies: 0, work: 0, learning: 0 },
  ...over,
});

const days = [
  day('2025-12-31', { waterGlasses: 8, habitsDone: ['a'] }),
  day('2026-12-14', {
    energy: 4,
    waterGlasses: 6,
    steps: 9000,
    habitsDone: ['a', 'b', 'c'],
    prioritiesTotal: 2,
    prioritiesDone: 2,
  }),
  day('2026-12-15', { energy: 2, steps: 4000, habitsDone: ['a'] }),
  day('2026-11-02', { energy: 3 }),
  day('2026-06-01'),
];

describe('2026 in numbers (ADR-054)', () => {
  it('totals only this year and counts tasks by their Manila completion day', () => {
    const n = yearNumbers(2026, days, [
      { status: 'done', completedAt: '2026-12-15T02:00:00Z' },
      // 4 PM UTC on Dec 31, 2025 is already Jan 1 in Manila
      { status: 'done', completedAt: '2025-12-31T16:30:00Z' },
      { status: 'done', completedAt: '2025-12-31T10:00:00Z' },
      { status: 'not_started', completedAt: null },
    ]);
    expect(n).toEqual({
      daysCheckedIn: 3,
      tasksDone: 2,
      habitTicks: 4,
      waterGlasses: 6,
      steps: 13000,
      bestStepDay: 9000,
    });
  });

  it('builds Monday–Sunday task counts for the current week', () => {
    const w = tasksThisWeek('2026-12-18', [
      { status: 'done', completedAt: '2026-12-14T03:00:00Z', scheduledDate: '2026-12-14' },
      { status: 'not_started', completedAt: null, scheduledDate: '2026-12-18' },
      { status: 'not_started', completedAt: null, scheduledDate: '2026-12-21' },
    ]);
    expect(w.map((d) => d.date)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
    expect(w[0]).toMatchObject({ done: 1, open: 0 });
    expect(w[4]).toMatchObject({ done: 0, open: 1 });
  });

  it('sums habit ticks per week, oldest first', () => {
    const w = habitTicksByWeek('2026-12-18', days, 3);
    expect(w.map((x) => x.weekEnd)).toEqual(['2026-12-04', '2026-12-11', '2026-12-18']);
    expect(w[2].ticks).toBe(4);
    expect(w[1].ticks).toBe(0);
  });

  it('averages energy per month and leaves empty months null', () => {
    const e = energyByMonth(2026, days);
    expect(e[11]).toBe(3);
    expect(e[10]).toBe(3);
    expect(e[0]).toBeNull();
  });

  it('gives every day of the year a 0–4 level and marks future days', () => {
    const h = yearHeat(2026, '2026-12-18', days);
    expect(h).toHaveLength(365);
    expect(h.find((d) => d.date === '2026-12-14')?.level).toBe(4);
    expect(h.find((d) => d.date === '2026-12-15')?.level).toBe(2);
    expect(h.find((d) => d.date === '2026-06-01')?.level).toBe(0);
    expect(h.find((d) => d.date === '2026-12-19')?.future).toBe(true);
  });
});
