/**
 * Pure 6 Areas of Life Compass, Goals & Sub-Goals, and Year-at-a-Glance calculators.
 * Zero network, zero storage, zero browser APIs.
 */

import { LIFE_AREA_META, type LifeArea } from './planner';

export type CompassDimension =
  | 'current_reality'
  | 'ideal_vision'
  | 'non_negotiable'
  | 'challenge'
  | 'opportunity';

export type GoalStatus = 'not_started' | 'in_progress' | 'achieved';

export interface DomainGoal {
  id: string;
  title: string;
  lifeArea: LifeArea;
  year: number;
  month: number | null;
  status: GoalStatus;
  targetDate: string | null;
}

export interface DomainSubgoal {
  id: string;
  goalId: string;
  title: string;
  completed: boolean;
  sortOrder: number;
}

export interface LifeAreaGoalSummary {
  lifeArea: LifeArea;
  label: string;
  color: string;
  totalGoals: number;
  achievedGoals: number;
  inProgressGoals: number;
  notStartedGoals: number;
  progressPct: number;
}

export interface YearGoalDonut {
  total: number;
  achieved: number;
  inProgress: number;
  notStarted: number;
  achievedPct: number;
  inProgressPct: number;
  notStartedPct: number;
}

export const LIFE_AREAS_ORDER: readonly LifeArea[] = [
  'finances',
  'career',
  'growth',
  'health',
  'relationships',
  'home',
];

export const COMPASS_DIMENSIONS: ReadonlyArray<{
  key: CompassDimension;
  label: string;
  prompt: string;
}> = [
  {
    key: 'current_reality',
    label: 'Current Reality',
    prompt: 'Where am I honestly right now?',
  },
  {
    key: 'ideal_vision',
    label: 'Ideal Vision',
    prompt: 'What does a calm, thriving version of this area look like?',
  },
  {
    key: 'non_negotiable',
    label: 'Non-Negotiables',
    prompt: 'What boundaries or standards will I always protect?',
  },
  {
    key: 'challenge',
    label: 'Challenges',
    prompt: 'What friction gets in the way?',
  },
  {
    key: 'opportunity',
    label: 'Opportunities',
    prompt: 'What small step unlocks momentum right now?',
  },
];

/** Computes completion % for a single goal using its sub-goals (or status fallback if no sub-goals). */
export function computeGoalProgress(
  goal: Pick<DomainGoal, 'status'>,
  subgoals: readonly Pick<DomainSubgoal, 'completed'>[]
): {
  doneCount: number;
  totalCount: number;
  percentage: number;
  suggestedStatus: GoalStatus;
} {
  if (subgoals.length === 0) {
    const percentage = goal.status === 'achieved' ? 100 : goal.status === 'in_progress' ? 50 : 0;
    return { doneCount: 0, totalCount: 0, percentage, suggestedStatus: goal.status };
  }

  const doneCount = subgoals.filter((s) => s.completed).length;
  const totalCount = subgoals.length;
  const percentage = Math.round((doneCount / totalCount) * 100);
  const suggestedStatus: GoalStatus =
    doneCount === totalCount ? 'achieved' : doneCount > 0 ? 'in_progress' : 'not_started';

  return { doneCount, totalCount, percentage, suggestedStatus };
}

/** Computes progress bars for all 6 Areas of Life. */
export function computeSixAreaGoalSummary(
  goals: readonly DomainGoal[],
  subgoals: readonly DomainSubgoal[]
): LifeAreaGoalSummary[] {
  const subsByGoal = new Map<string, DomainSubgoal[]>();
  for (const s of subgoals) {
    const list = subsByGoal.get(s.goalId) ?? [];
    list.push(s);
    subsByGoal.set(s.goalId, list);
  }

  return LIFE_AREAS_ORDER.map((area) => {
    const areaGoals = goals.filter((g) => g.lifeArea === area);
    const achievedGoals = areaGoals.filter((g) => g.status === 'achieved').length;
    const inProgressGoals = areaGoals.filter((g) => g.status === 'in_progress').length;
    const notStartedGoals = areaGoals.filter((g) => g.status === 'not_started').length;

    let progressPct = 0;
    if (areaGoals.length > 0) {
      const sumPct = areaGoals.reduce((acc, g) => {
        const subs = subsByGoal.get(g.id) ?? [];
        return acc + computeGoalProgress(g, subs).percentage;
      }, 0);
      progressPct = Math.round(sumPct / areaGoals.length);
    }

    return {
      lifeArea: area,
      label: LIFE_AREA_META[area].label,
      color: LIFE_AREA_META[area].color,
      totalGoals: areaGoals.length,
      achievedGoals,
      inProgressGoals,
      notStartedGoals,
      progressPct,
    };
  });
}

/** Computes Year-at-a-Glance goal status donut breakdown. */
export function computeYearGoalDonut(goals: readonly Pick<DomainGoal, 'status'>[]): YearGoalDonut {
  const total = goals.length;
  const achieved = goals.filter((g) => g.status === 'achieved').length;
  const inProgress = goals.filter((g) => g.status === 'in_progress').length;
  const notStarted = goals.filter((g) => g.status === 'not_started').length;

  return {
    total,
    achieved,
    inProgress,
    notStarted,
    achievedPct: total === 0 ? 0 : Math.round((achieved / total) * 100),
    inProgressPct: total === 0 ? 0 : Math.round((inProgress / total) * 100),
    notStartedPct: total === 0 ? 0 : Math.round((notStarted / total) * 100),
  };
}
