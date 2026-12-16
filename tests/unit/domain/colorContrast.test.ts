import { describe, expect, it } from 'vitest';
import { AA_TEXT_CONTRAST, contrastRatio, inkSafeFill } from '@chestlist/domain/colorContrast';

describe('contrastRatio', () => {
  it('matches the WCAG extremes', () => {
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#abc', '#AABBCC')).toBeCloseTo(1, 5);
  });

  it('returns null for values that are not hex colours', () => {
    expect(contrastRatio('var(--c-primary)', '#FFFFFF')).toBeNull();
  });
});

describe('inkSafeFill', () => {
  it.each(['#B85D43', '#C26D1F', '#6D8C54', '#C45B76', '#9CC27E', '#FFE7A0'])(
    'deepens %s until white text passes AA',
    (fill) => {
      const safe = inkSafeFill(fill);
      expect(contrastRatio(safe, '#FFFFFF')).toBeGreaterThanOrEqual(AA_TEXT_CONTRAST);
    }
  );

  it('leaves passing fills and non-hex values untouched', () => {
    expect(inkSafeFill('#2C5E5A')).toBe('#2C5E5A');
    expect(inkSafeFill('var(--c-primary)')).toBe('var(--c-primary)');
  });
});
