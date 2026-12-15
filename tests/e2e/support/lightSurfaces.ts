import type { Page } from '@playwright/test';

export interface LightSurface {
  /** Short element description: tag plus its first classes. */
  element: string;
  background: string;
  count: number;
}

/**
 * In Warm Dark Mode, lists visible surfaces that still paint a near-white background (relative
 * luminance above 0.7). These are usually hardcoded `bg-white`, gray or hex colours that the
 * dark-mode bridge in index.css does not cover. Heuristic, so it is reported, not asserted.
 */
export async function findLightSurfacesInDark(page: Page): Promise<LightSurface[]> {
  return page.evaluate(() => {
    const toLinear = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const found = new Map<string, { background: string; count: number }>();
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
      const style = getComputedStyle(el);
      const match = style.backgroundColor.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
      if (!match) continue;
      const alpha = match[4] === undefined ? 1 : Number(match[4]);
      if (alpha < 0.6) continue;
      const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
      const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
      if (luminance < 0.7) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width * rect.height < 300 || style.visibility === 'hidden' || style.display === 'none') continue;
      const classes = (typeof el.className === 'string' ? el.className : '').split(/\s+/).filter(Boolean);
      const key = `${el.tagName.toLowerCase()}${classes.length ? '.' + classes.slice(0, 6).join('.') : ''}`;
      const entry = found.get(key);
      if (entry) entry.count += 1;
      else found.set(key, { background: style.backgroundColor, count: 1 });
    }
    return Array.from(found, ([element, v]) => ({ element, ...v }));
  });
}
