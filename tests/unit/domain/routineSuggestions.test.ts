import { describe, expect, it } from 'vitest';
import {
  missingSuggestedSteps,
  readingStep,
  routineKindOf,
  suggestedRoutineSteps,
} from '@chestlist/domain/routineSuggestions';

describe('routine suggestions', () => {
  it('knows Morning and Night routines by name or icon', () => {
    expect(routineKindOf({ name: 'Morning routine', icon: 'star' })).toBe('morning');
    expect(routineKindOf({ name: 'Wind down', icon: 'moon' })).toBe('night');
    expect(routineKindOf({ name: 'Gym', icon: 'heart' })).toBeNull();
  });

  it('puts the walk, vitamins and study in the morning and a book at night', () => {
    const am = suggestedRoutineSteps('morning');
    expect(am).toContain('Walk at 4 AM');
    expect(am.indexOf('Take my vitamins')).toBe(am.indexOf('Walk at 4 AM') + 1);
    expect(am).toContain('Study');
    expect(am.some((s) => /breakfast/i.test(s))).toBe(false);
    expect(suggestedRoutineSteps('night', 25)).toContain('Read a book: 25 pages');
  });

  it('clamps the page count', () => {
    expect(readingStep(1)).toBe('Read a book: 1 page');
    expect(readingStep(0)).toBe('Read a book: 10 pages');
    expect(readingStep(5000)).toBe('Read a book: 200 pages');
  });

  it('only offers steps she does not have yet', () => {
    expect(
      missingSuggestedSteps('night', ["  log today's EXPENSES ", 'Read a book: 5 pages'], 30)
    ).toEqual(['Pack my bag for tomorrow', 'Night skincare', 'Phone away', 'Night check-in']);
  });
});
