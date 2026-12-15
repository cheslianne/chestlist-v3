/**
 * Pure 5-state Daily Companion / Checklist progress calculator (R-27, R-28).
 * Computed directly from active tasks — never stored separately.
 */

export type CompanionStateLevel = 1 | 2 | 3 | 4 | 5;

export interface CompanionProgress {
  total: number;
  completed: number;
  percentage: number;
  label: string;
  mascotState: CompanionStateLevel;
  mascotCaption: string;
}

export function computeChecklistProgress(
  items: ReadonlyArray<{ status?: string; completed?: boolean }>
): CompanionProgress {
  const total = items.length;
  const completed = items.filter((item) => item.status === 'Done' || item.completed === true).length;
  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;

  let mascotState: CompanionStateLevel;
  let mascotCaption: string;

  if (total === 0 || percentage === 0) {
    mascotState = 1;
    mascotCaption = total === 0 ? 'Add your first task for today' : 'Gentle start — pick one small step';
  } else if (percentage < 50) {
    mascotState = 2;
    mascotCaption = 'Warming up nicely';
  } else if (percentage < 75) {
    mascotState = 3;
    mascotCaption = 'Steady momentum';
  } else if (percentage < 100) {
    mascotState = 4;
    mascotCaption = 'Almost there — strong finish';
  } else {
    mascotState = 5;
    mascotCaption = 'All done for today!';
  }

  return {
    total,
    completed,
    percentage,
    label: `${percentage}% (${completed} of ${total} tasks)`,
    mascotState,
    mascotCaption,
  };
}
