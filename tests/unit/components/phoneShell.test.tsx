import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MobileCapsuleDock } from '@/layout/MobileCapsuleDock';
import { QuickActionsButton } from '@/components/QuickActionsButton';
import { EMOTIONS } from '@chestlist/domain/checkins';

const noop = () => {};

/** Relative luminance (WCAG) of a #RRGGBB colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('Phone pass (ADR-061)', () => {
  it('puts the quick-add + inside the bottom bar on phones', () => {
    const html = renderToStaticMarkup(
      <MobileCapsuleDock
        activeSpace="overview"
        onSelectSpace={noop}
        action={<QuickActionsButton placement="dock" onSelect={noop} />}
      />
    );
    expect(html).toContain('aria-label="Mobile navigation"');
    expect(html).toContain('Quick actions: add expense, check-in, write diary');
    // every space keeps an accessible name even when its label is hidden on narrow phones
    for (const name of ['Overview', 'Planner', 'Energy', 'Finances', 'Keepsakes']) {
      expect(html).toContain(`aria-label="${name}"`);
    }
  });

  it('keeps the floating + for laptops only', () => {
    const html = renderToStaticMarkup(<QuickActionsButton onSelect={noop} />);
    expect(html).toMatch(/class="hidden md:flex fixed/);
  });

  it('uses soft pastel mood colours that stay distinct', () => {
    expect(new Set(EMOTIONS.map((e) => e.color)).size).toBe(EMOTIONS.length);
    for (const e of EMOTIONS) expect(luminance(e.color), e.key).toBeGreaterThan(0.4);
  });
});
