import { describe, expect, it } from 'vitest';
import { monthGoalBoxes } from '@chestlist/domain/yearInNumbers';
import type { LifeGoal } from '@chestlist/domain/types';

const goal = (month: number | null, status: LifeGoal['status'], year = 2027): LifeGoal => ({
  id: `${month}-${status}-${Math.random()}`,
  title: 'Goal',
  lifeArea: 'personal' as LifeGoal['lifeArea'],
  year,
  month,
  status,
  targetDate: null,
  createdAt: '2027-01-01T00:00:00Z',
  subgoals: [],
});

describe('monthGoalBoxes', () => {
  it('gives 12 months and shades by the share of goals achieved', () => {
    const boxes = monthGoalBoxes(2027, [
      goal(1, 'achieved'),
      goal(1, 'achieved'),
      goal(1, 'in_progress'),
      goal(1, 'not_started'),
      goal(1, 'not_started'),
      goal(2, 'achieved'),
      goal(3, 'not_started'),
      goal(4, 'achieved'),
      goal(4, 'not_started'),
      goal(null, 'achieved'),
      goal(5, 'achieved', 2026),
    ]);
    expect(boxes).toHaveLength(12);
    expect(boxes[0]).toEqual({ month: 1, done: 2, total: 5, level: 2 });
    expect(boxes[1].level).toBe(4);
    expect(boxes[2].level).toBe(1);
    expect(boxes[3].level).toBe(2);
    expect(boxes[4]).toEqual({ month: 5, done: 0, total: 0, level: 0 });
  });
});
