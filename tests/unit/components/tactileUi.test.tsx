import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AnimatedBarChart } from '@/components/ui/BarChart';
import { TactileCheckButton } from '@/components/ui/CheckButton';
import { ClayIcon, CLAY_ICON_NAMES } from '@/components/ui/ClayIcon';
import { SegmentRing } from '@/components/ui/SegmentRing';
import { DEFAULT_THEME, STITCH_THEMES, normalizeThemeName } from '@/lib/themes';

describe('launch themes (ADR-049)', () => {
  it('offers 4 themes with Blush & Espresso as the default', () => {
    expect(STITCH_THEMES.map((t) => t.id)).toEqual([
      'blush-espresso',
      'pistachio-cream',
      'honeybee-amber',
      'sakura-blossom',
    ]);
    expect(DEFAULT_THEME).toBe('blush-espresso');
  });

  it('moves stored Sand & Terracotta profiles to Blush & Espresso', () => {
    expect(normalizeThemeName('sand-terracotta')).toBe('blush-espresso');
    expect(normalizeThemeName('sky')).toBe('blush-espresso');
    expect(normalizeThemeName('sakura-blossom')).toBe('sakura-blossom');
    expect(normalizeThemeName(null)).toBe('blush-espresso');
  });
});

describe('tactile UI pieces', () => {
  it('names each bar for screen readers and marks empty days', () => {
    const html = renderToStaticMarkup(
      <AnimatedBarChart
        label="Spending this week"
        format={(v) => `₱${v}`}
        onSelect={() => {}}
        selectedIndex={0}
        data={[
          { label: 'M', longLabel: 'Monday', segments: [{ key: 'f', value: 120, color: 'red' }] },
          { label: 'Su', longLabel: 'Sunday', segments: [], empty: true },
        ]}
      />
    );
    expect(html).toContain('aria-label="Monday: ₱120"');
    expect(html).toContain('aria-label="Sunday: no data yet"');
    expect(html).toContain('aria-pressed="true"');
  });

  it('check button reports its state and names its task', () => {
    const html = renderToStaticMarkup(
      <TactileCheckButton checked onCheckedChange={() => {}} label="Mark Read 10 pages done" />
    );
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="Mark Read 10 pages done"');
  });

  it('skips the fill arc for a habit at 0% so no stray dot shows', () => {
    const html = renderToStaticMarkup(
      <SegmentRing
        label="Habits today"
        segments={[
          { key: 'a', label: 'Water', progress: 0.5, color: 'blue' },
          { key: 'b', label: 'Journal', progress: 0, color: 'red' },
        ]}
      />
    );
    // 2 track arcs + 1 fill arc
    expect(html.match(/<path/g)).toHaveLength(3);
  });

  it('every clay icon renders, decorative unless labelled', () => {
    for (const name of CLAY_ICON_NAMES) {
      const html = renderToStaticMarkup(<ClayIcon name={name} />);
      expect(html).toContain('aria-hidden="true"');
    }
    expect(renderToStaticMarkup(<ClayIcon name="jar" label="Savings" />)).toContain('role="img"');
  });
});

describe('Overview pieces (ADR-050)', () => {
  it('3D icons load from the self-hosted set and stay decorative unless labelled', async () => {
    const { Icon3D } = await import('@/components/ui/Icon3D');
    const html = renderToStaticMarkup(<Icon3D name="purse" />);
    expect(html).toContain('src="/icons3d/purse.webp"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('alt=""');
  });

  it('picks a clay icon from activity words', async () => {
    const { iconForActivity } = await import('@/views/overview/DayTimeline');
    expect(iconForActivity('Lunch break')).toBe('bowl');
    expect(iconForActivity('Study Chapter 4')).toBe('book');
    expect(iconForActivity('Evening Workout')).toBe('dumbbell');
    expect(iconForActivity('Something else')).toBe('calendar');
  });
});
