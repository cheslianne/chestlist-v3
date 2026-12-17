import { describe, expect, it } from 'vitest';
import {
  categoryColorFor,
  countCompletionsByCategory,
  DEFAULT_ACTIVITY_CATEGORIES,
  normalizeCategoryName,
} from '@chestlist/domain/categories';

describe('activity categories (ADR-048)', () => {
  it('keeps her existing task categories among the defaults', () => {
    const names = DEFAULT_ACTIVITY_CATEGORIES.map((c) => c.name);
    expect(names).toContain('General');
    expect(names).toContain('School Activity');
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
  });

  it('normalizes names', () => {
    expect(normalizeCategoryName('  Skin   care ')).toBe('Skin care');
    expect(normalizeCategoryName('   ')).toBeNull();
    expect(normalizeCategoryName('x'.repeat(60))).toHaveLength(40);
  });

  it('colours by name, case-insensitive, stone when unknown', () => {
    const cats = [{ name: 'Skincare', color: 'butter' as const }];
    expect(categoryColorFor('skincare', cats).bg).toBe('var(--c-sticky-bg)');
    expect(categoryColorFor('Nope', cats).bg).toBe('var(--c-soft)');
  });

  it('counts tasks, habit days and blocks once each, in Manila days', () => {
    const counts = countCompletionsByCategory(
      {
        tasks: [
          { id: 't1', category: 'Study', status: 'done', completedAt: '2026-12-31T17:30:00Z' }, // Jan 1 Manila
          { id: 't2', category: 'study', status: 'done', completedAt: '2027-01-02T01:00:00Z' },
          { id: 't3', category: 'Study', status: 'not_started', completedAt: null },
        ],
        habits: [
          { id: 'h1', category: 'Skincare' },
          { id: 'h2', category: null },
        ],
        habitLogs: [
          { habitId: 'h1', logDate: '2027-01-01', completed: true },
          { habitId: 'h1', logDate: '2027-01-02', completed: true },
          { habitId: 'h1', logDate: '2027-01-03', completed: false },
          { habitId: 'h2', logDate: '2027-01-01', completed: true },
        ],
        timeBlocks: [
          { planDate: '2027-01-01', category: 'Study', taskId: 't1', isCompleted: true }, // same as t1
          { planDate: '2027-01-01', category: 'Church', taskId: null, isCompleted: true },
          { planDate: '2027-01-01', category: 'Church', taskId: null, isCompleted: false },
        ],
      },
      '2027-01-01',
      '2027-12-31'
    );
    expect(counts).toEqual([
      { category: 'Skincare', count: 2 },
      { category: 'Study', count: 2 },
      { category: 'Church', count: 1 },
    ]);
  });
});
