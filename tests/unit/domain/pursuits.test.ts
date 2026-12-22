import { describe, expect, it } from 'vitest';
import {
  bookPercent,
  clampPage,
  courseProgress,
  nextModule,
  normalizeCourseUrl,
  readingStats,
} from '../../../packages/domain/src/pursuits';

describe('pursuits helpers (ADR-064)', () => {
  it('works out book percent and clamps pages', () => {
    expect(bookPercent({ currentPage: 150, totalPages: 300, status: 'reading' })).toBe(50);
    expect(bookPercent({ currentPage: 10, totalPages: null, status: 'reading' })).toBeNull();
    expect(bookPercent({ currentPage: 0, totalPages: null, status: 'finished' })).toBe(100);
    expect(clampPage(400, 300)).toBe(300);
    expect(clampPage(-3, 300)).toBe(0);
  });

  it('counts pages, reading days, books finished and the streak', () => {
    const stats = readingStats(
      2027,
      [
        { status: 'finished', finishedOn: '2027-01-03' },
        { status: 'finished', finishedOn: '2026-12-30' },
        { status: 'reading', finishedOn: null },
      ],
      [
        { bookId: 'a', date: '2027-01-01', pages: 10 },
        { bookId: 'b', date: '2027-01-02', pages: 5 },
        { bookId: 'a', date: '2027-01-02', pages: 7 },
        { bookId: 'a', date: '2027-01-03', pages: 0 },
        { bookId: 'a', date: '2026-12-31', pages: 50 },
      ],
      '2027-01-03'
    );
    expect(stats).toEqual({ pagesThisYear: 22, readingDays: 2, streak: 2, booksFinished: 1 });
  });

  it('works out course progress and the next module', () => {
    const modules = [
      { id: '1', courseId: 'c', title: 'One', done: true, doneOn: '2027-01-01', sortOrder: 0 },
      { id: '2', courseId: 'c', title: 'Two', done: false, doneOn: null, sortOrder: 1 },
    ];
    expect(courseProgress({ modules, status: 'in_progress' })).toEqual({ done: 1, total: 2, percent: 50 });
    expect(courseProgress({ modules: [], status: 'done' }).percent).toBe(100);
    expect(nextModule({ modules })?.title).toBe('Two');
  });

  it('accepts only https course links', () => {
    expect(normalizeCourseUrl('https://www.coursera.org/learn/sql')).toBe('https://www.coursera.org/learn/sql');
    expect(normalizeCourseUrl('http://example.com')).toBeNull();
    expect(normalizeCourseUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeCourseUrl('  ')).toBeNull();
  });
});
