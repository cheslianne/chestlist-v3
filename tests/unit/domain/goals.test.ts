import { describe, expect, it } from 'vitest';
import {
  computeGoalProgress,
  computeSixAreaGoalSummary,
  computeYearGoalDonut,
  type DomainGoal,
  type DomainSubgoal,
} from '../../../src/domain/goals';

describe('domain/goals (6 Areas of Life Compass & Goals)', () => {
  it('computes goal progress and suggested status from sub-goals', () => {
    const half = computeGoalProgress({ status: 'not_started' }, [
      { completed: true },
      { completed: false },
    ]);
    expect(half.percentage).toBe(50);
    expect(half.suggestedStatus).toBe('in_progress');

    const full = computeGoalProgress({ status: 'in_progress' }, [
      { completed: true },
      { completed: true },
    ]);
    expect(full.percentage).toBe(100);
    expect(full.suggestedStatus).toBe('achieved');
  });

  it('computes 6 Areas of Life progress bars and Year-at-a-Glance donut cleanly', () => {
    const goals: DomainGoal[] = [
      {
        id: 'g1',
        title: 'Emergency fund',
        lifeArea: 'finances',
        year: 2026,
        month: null,
        status: 'achieved',
        targetDate: null,
      },
      {
        id: 'g2',
        title: 'Finish capstone',
        lifeArea: 'career',
        year: 2026,
        month: 12,
        status: 'in_progress',
        targetDate: '2026-12-20',
      },
      {
        id: 'g3',
        title: 'Organize room',
        lifeArea: 'home',
        year: 2026,
        month: null,
        status: 'not_started',
        targetDate: null,
      },
    ];

    const subgoals: DomainSubgoal[] = [
      { id: 's1', goalId: 'g2', title: 'Draft outline', completed: true, sortOrder: 0 },
      { id: 's2', goalId: 'g2', title: 'Polish slides', completed: false, sortOrder: 1 },
    ];

    const sixAreas = computeSixAreaGoalSummary(goals, subgoals);
    expect(sixAreas).toHaveLength(6);
    expect(sixAreas.find((a) => a.lifeArea === 'finances')?.progressPct).toBe(100);
    expect(sixAreas.find((a) => a.lifeArea === 'career')?.progressPct).toBe(50);
    expect(sixAreas.find((a) => a.lifeArea === 'home')?.progressPct).toBe(0);

    const donut = computeYearGoalDonut(goals);
    expect(donut.total).toBe(3);
    expect(donut.achieved).toBe(1);
    expect(donut.inProgress).toBe(1);
    expect(donut.notStarted).toBe(1);
    expect(donut.achievedPct).toBe(33);
  });
});
