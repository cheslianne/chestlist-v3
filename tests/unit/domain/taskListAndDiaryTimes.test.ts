import { describe, expect, it } from 'vitest';
import {
  canStarTask,
  dayTaskProgress,
  overdueLabel,
  splitTaskList,
  taskDay,
} from '@chestlist/domain/taskList';
import { DIARY_EDIT_GAP_MS, diaryTimesLabel } from '@chestlist/domain/diaryTimes';
import type { PlannerTask } from '@chestlist/domain/types';

let n = 0;
function task(patch: Partial<PlannerTask>): PlannerTask {
  n += 1;
  return {
    id: `t${n}`,
    projectId: null,
    title: `Task ${n}`,
    category: 'General',
    priority: 'medium',
    status: 'not_started',
    wasStartedBefore: false,
    isTopThree: false,
    scheduledDate: '2026-12-16',
    dueDate: '2026-12-16',
    estimatedMinutes: null,
    completedAt: null,
    deferredFromWeek: null,
    sortOrder: 0,
    createdAt: `2026-12-16T00:00:0${n % 10}Z`,
    ...patch,
  };
}

describe('one task list (ADR-046)', () => {
  it('uses the scheduled day, then the due date, else none', () => {
    expect(taskDay({ scheduledDate: '2026-12-16', dueDate: '2026-12-20' })).toBe('2026-12-16');
    expect(taskDay({ scheduledDate: null, dueDate: '2026-12-20' })).toBe('2026-12-20');
    expect(taskDay({ scheduledDate: null, dueDate: null })).toBeNull();
  });

  it('lists the day with stars first and done last, and only that day', () => {
    const done = task({ status: 'done', isTopThree: true });
    const open = task({ priority: 'low' });
    const star = task({ isTopThree: true });
    const otherDayStar = task({ isTopThree: true, scheduledDate: '2026-12-20', dueDate: null });
    const { day } = splitTaskList([open, done, star, otherDayStar], '2026-12-16', '2026-12-16');
    expect(day.map((t) => t.id)).toEqual([star.id, done.id, open.id]);
  });

  it('keeps unfinished past tasks in Overdue, newest day first, never done ones', () => {
    const dec14 = task({ scheduledDate: '2026-12-14', dueDate: null });
    const dec15 = task({ scheduledDate: '2026-12-15', dueDate: null });
    const doneDec15 = task({ scheduledDate: '2026-12-15', status: 'done' });
    const inbox = task({ scheduledDate: null, dueDate: null });
    const { overdue } = splitTaskList([dec14, doneDec15, dec15, inbox], '2026-12-16', '2026-12-16');
    expect(overdue.map((t) => t.id)).toEqual([dec15.id, dec14.id]);
  });

  it('does not repeat a past day in Overdue when that day is being viewed', () => {
    const dec15 = task({ scheduledDate: '2026-12-15', dueDate: null });
    const split = splitTaskList([dec15], '2026-12-15', '2026-12-16');
    expect(split.day).toHaveLength(1);
    expect(split.overdue).toHaveLength(0);
  });

  it('Chesty counts the day list only', () => {
    const p = dayTaskProgress([{ status: 'done' }, { status: 'not_started' }]);
    expect(p.completed).toBe(1);
    expect(p.total).toBe(2);
    expect(p.percentage).toBe(50);
  });

  it('allows at most 3 stars per day; unstarring always works', () => {
    const stars = [
      task({ isTopThree: true }),
      task({ isTopThree: true }),
      task({ isTopThree: true }),
    ];
    const fourth = task({});
    const otherDay = task({ scheduledDate: '2026-12-17', dueDate: null });
    const all = [...stars, fourth, otherDay];
    expect(canStarTask(all, fourth)).toBe(false);
    expect(canStarTask(all, stars[0])).toBe(true);
    expect(canStarTask(all, otherDay)).toBe(true);
  });

  it('labels overdue days', () => {
    expect(overdueLabel('2026-12-15', '2026-12-16')).toBe('Dec 15 · 1 day ago');
    expect(overdueLabel('2026-11-30', '2026-12-16')).toBe('Nov 30 · 16 days ago');
  });
});

describe('diary written and edited times', () => {
  // 2026-12-16 21:40 Manila = 13:40 UTC
  const written = Date.UTC(2026, 11, 16, 13, 40);

  it('shows the written time in Manila', () => {
    expect(diaryTimesLabel(written, written)).toBe('Written Dec 16, 2026, 9:40 PM');
  });

  it('adds Edited only for a later change', () => {
    expect(diaryTimesLabel(written, written + DIARY_EDIT_GAP_MS - 1)).toBe(
      'Written Dec 16, 2026, 9:40 PM'
    );
    const edited = Date.UTC(2026, 11, 16, 23, 5); // Dec 17, 7:05 AM Manila
    expect(diaryTimesLabel(written, edited)).toBe(
      'Written Dec 16, 2026, 9:40 PM · Edited Dec 17, 2026, 7:05 AM'
    );
  });

  it('shows nothing without a written time', () => {
    expect(diaryTimesLabel(undefined, undefined)).toBeNull();
  });
});
