import { describe, expect, it } from 'vitest';
import {
  bucketTasksByPriority,
  buildQuietFinanceMarkers,
  buildWeeklyReviewSnapshot,
  categorizeSmartQueues,
  computeProjectProgress,
  detectUnaccomplishedWeekTasks,
  formatMinuteOfDay,
  type DomainTask,
} from '../../../src/domain/planner';

const SAMPLE_TASKS: DomainTask[] = [
  {
    id: 't-today',
    title: 'Finish essay draft',
    category: 'School Activity',
    priority: 'very_high',
    status: 'in_progress',
    isTopThree: true,
    scheduledDate: '2026-12-09',
    dueDate: '2026-12-09',
    sortOrder: 0,
  },
  {
    id: 't-yesterday',
    title: 'Pay org fee',
    category: 'General',
    priority: 'high',
    status: 'not_started',
    isTopThree: false,
    scheduledDate: '2026-12-08',
    dueDate: '2026-12-08',
    sortOrder: 1,
  },
  {
    id: 't-inbox',
    title: 'Browse holiday gifts',
    category: 'General',
    priority: 'low',
    status: 'not_started',
    isTopThree: false,
    scheduledDate: null,
    dueDate: null,
    sortOrder: 2,
  },
  {
    id: 't-done',
    title: 'Morning stretch',
    category: 'General',
    priority: 'medium',
    status: 'done',
    isTopThree: false,
    scheduledDate: '2026-12-09',
    completedAt: '2026-12-09T09:00:00Z',
    sortOrder: 3,
  },
];

describe('domain/planner (R-38, R-39, ADR-014, ADR-022)', () => {
  it('categorizes Smart Queues and 4 priority buckets cleanly', () => {
    const queues = categorizeSmartQueues(SAMPLE_TASKS, '2026-12-09');
    expect(queues.today.map((t) => t.id)).toEqual(['t-today']);
    expect(queues.yesterday.map((t) => t.id)).toEqual(['t-yesterday']);
    expect(queues.overdue.map((t) => t.id)).toEqual(['t-yesterday']);
    expect(queues.inbox.map((t) => t.id)).toEqual(['t-inbox']);
    expect(queues.completed.map((t) => t.id)).toEqual(['t-done']);

    const buckets = bucketTasksByPriority(SAMPLE_TASKS);
    expect(buckets.very_high).toHaveLength(1);
    expect(buckets.high).toHaveLength(1);
    expect(buckets.medium).toHaveLength(0); // done task excluded
    expect(buckets.low).toHaveLength(1);
  });

  it('detects unaccomplished week tasks and builds an immutable Sunday Reset snapshot', () => {
    // 2026-12-13 is Sunday of the Mon 2026-12-07 .. Sun 2026-12-13 week
    const { completedInWeek, unaccomplishedInWeek } = detectUnaccomplishedWeekTasks(
      SAMPLE_TASKS,
      '2026-12-07',
      '2026-12-13'
    );
    expect(completedInWeek.map((t) => t.id)).toEqual(['t-done']);
    expect(unaccomplishedInWeek.map((t) => t.id)).toEqual(['t-today', 't-yesterday']);

    const snapshot = buildWeeklyReviewSnapshot({
      referenceDate: '2026-12-13',
      completedCount: completedInWeek.length,
      unaccomplishedTasks: unaccomplishedInWeek,
      dispositions: {
        't-today': 'moved_next_week',
        't-yesterday': 'inbox',
      },
    });

    expect(snapshot.weekStart).toBe('2026-12-07');
    expect(snapshot.resetDate).toBe('2026-12-13');
    expect(snapshot.nextWeekStart).toBe('2026-12-14');
    expect(snapshot.tasksCompletedCount).toBe(1);
    expect(snapshot.tasksUnaccomplishedCount).toBe(2);
    expect(snapshot.unaccomplishedItems[0].disposition).toBe('moved_next_week');
    expect(snapshot.unaccomplishedItems[1].disposition).toBe('inbox');
  });

  it('formats minutes of day and builds read-only quiet finance calendar markers', () => {
    expect(formatMinuteOfDay(570)).toBe('9:30 AM');
    expect(formatMinuteOfDay(780)).toBe('1:00 PM');

    const markers = buildQuietFinanceMarkers({
      debts: [
        {
          id: 'd1',
          title: 'SPayLater',
          dueDate: '2026-12-15',
          remainingCentavos: 50000,
          status: 'active',
        },
        {
          id: 'd2',
          title: 'Paid loan',
          dueDate: '2026-12-10',
          remainingCentavos: 0,
          status: 'paid',
        },
      ],
      savingsGoals: [
        {
          id: 'g1',
          title: 'Laptop Fund',
          deadline: '2026-12-20',
          remainingCentavos: 200000,
          isCompleted: false,
        },
      ],
    });

    expect(markers).toHaveLength(2);
    expect(markers[0].kind).toBe('debt_due');
    expect(markers[1].kind).toBe('savings_deadline');

    const progress = computeProjectProgress(
      {
        id: 'p1',
        title: 'Midterms',
        lifeArea: 'career',
        color: '#B85D43',
        targetDate: '2026-12-19',
        status: 'active',
      },
      [
        { ...SAMPLE_TASKS[0], projectId: 'p1', status: 'done' },
        { ...SAMPLE_TASKS[1], projectId: 'p1', status: 'not_started' },
      ],
      '2026-12-09'
    );
    expect(progress.percent).toBe(50);
    expect(progress.daysLeft).toBe(10);
  });
});
