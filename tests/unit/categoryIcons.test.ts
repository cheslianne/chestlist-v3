import { describe, expect, it } from 'vitest';
import { categoryIconForDisplay } from '../../apps/web/src/api';

describe('category icons', () => {
  it('keeps emoji', () => {
    expect(categoryIconForDisplay('🍽️', 'food')).toBe('🍽️');
    expect(categoryIconForDisplay('☕', 'my_coffee')).toBe('☕');
  });

  it('turns old icon names into the built-in emoji for that category', () => {
    expect(categoryIconForDisplay('Utensils', 'food')).toBe('🍽️');
    expect(categoryIconForDisplay('Bus', 'transport')).toBe('🚌');
    expect(categoryIconForDisplay('MoreHorizontal', 'others')).toBe('📦');
  });

  it('falls back to a box for unknown names or empty icons', () => {
    expect(categoryIconForDisplay('Rocket', 'custom_thing')).toBe('📦');
    expect(categoryIconForDisplay('', 'food')).toBe('🍽️');
    expect(categoryIconForDisplay(null, null)).toBe('📦');
  });
});
