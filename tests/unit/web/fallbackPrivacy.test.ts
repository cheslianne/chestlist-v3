import { describe, expect, it } from 'vitest';
import { stripPrivateForFallback, fallbackHadPrivate } from '@/lib/fallbackPrivacy';

const entry = { id: 'e1', content: 'private words', title: 't', aiSummary: 's' };

describe('browser fallback never keeps diary text for real accounts (SECURITY.md P0, ADR-006)', () => {
  it('drops diary entries and notes for server-backed accounts', () => {
    const out = stripPrivateForFallback({ diaryEntries: [entry], notes: [entry], weeklyBudgetCentavos: 5 }, true);
    expect(out.diaryEntries).toEqual([]);
    expect(out.notes).toEqual([]);
    expect(out.weeklyBudgetCentavos).toBe(5);
    expect(JSON.stringify(out)).not.toContain('private words');
  });

  it('keeps diary text in demo/local mode (browser storage is the only store there) but drops AI fields', () => {
    const out = stripPrivateForFallback({ diaryEntries: [entry], notes: [entry] }, false);
    expect(out.diaryEntries).toEqual([{ id: 'e1', content: 'private words', title: 't' }]);
  });

  it('spots a stored fallback that still holds diary text', () => {
    expect(fallbackHadPrivate({ diaryEntries: [entry] })).toBe(true);
    expect(fallbackHadPrivate({ notes: [entry] })).toBe(true);
    expect(fallbackHadPrivate({ diaryEntries: [], notes: [] })).toBe(false);
    expect(fallbackHadPrivate({})).toBe(false);
  });
});
