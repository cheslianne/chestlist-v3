import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StitchAnimatedTabs, StitchTabPanel, stitchTabId } from '@/components/ui/Tabs';

const ITEMS = [
  { value: 'budget', label: 'Budget' },
  { value: 'savings', label: 'Savings' },
] as const;

const attrValues = (html: string, attr: string): string[] =>
  [...html.matchAll(new RegExp(`${attr}="([^"]*)"`, 'g'))].map((m) => m[1]);

describe('StitchAnimatedTabs ARIA wiring', () => {
  it('points only the selected tab at the shared tabpanel, and the panel back at that tab', () => {
    const html = renderToStaticMarkup(
      <>
        <StitchAnimatedTabs
          value="savings"
          onValueChange={() => {}}
          items={ITEMS}
          ariaLabel="Finances sections"
          panelId="finances-panel"
        />
        <StitchTabPanel panelId="finances-panel" activeValue="savings">
          content
        </StitchTabPanel>
      </>
    );

    const ids = new Set(attrValues(html, 'id'));
    const controls = attrValues(html, 'aria-controls');
    expect(controls).toEqual(['finances-panel']);
    for (const target of controls) expect(ids.has(target)).toBe(true);

    expect(ids.has(stitchTabId('finances-panel', 'budget'))).toBe(true);
    expect(attrValues(html, 'aria-labelledby')).toEqual([stitchTabId('finances-panel', 'savings')]);
    expect(html).toContain('role="tabpanel"');
  });

  it('never emits a dangling aria-controls when no panel id is given', () => {
    const html = renderToStaticMarkup(
      <StitchAnimatedTabs value="budget" onValueChange={() => {}} items={ITEMS} ariaLabel="Tabs" />
    );
    expect(attrValues(html, 'aria-controls')).toEqual([]);
    expect(attrValues(html, 'role')).toEqual(['tablist', 'tab', 'tab']);
  });
});
