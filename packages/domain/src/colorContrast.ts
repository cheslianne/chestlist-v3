/**
 * WCAG 2.1 contrast helpers for user-picked colours (habit, goal area and project swatches) that
 * are painted behind white label text. Pure: no DOM, no CSS variables.
 */

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb | null {
  const match = HEX_RE.exec(hex.trim());
  if (!match) return null;
  const raw = match[1].length === 3 ? match[1].replace(/./g, (c) => c + c) : match[1];
  return [0, 2, 4].map((i) => parseInt(raw.slice(i, i + 2), 16)) as Rgb;
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b]
    .map((c) => Math.round(c).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

function relativeLuminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio between two hex colours, or null when either is not a hex colour. */
export function contrastRatio(a: string, b: string): number | null {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return null;
  const la = relativeLuminance(ca);
  const lb = relativeLuminance(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** WCAG 2.1 AA minimum for normal-size text. */
export const AA_TEXT_CONTRAST = 4.5;

/**
 * Returns `fill`, deepened just enough (same hue, mixed toward black) that `ink` text on it meets
 * `minRatio`. Light inks only: a fill that already passes, or any value that is not a hex colour
 * (such as a CSS variable), comes back unchanged.
 */
export function inkSafeFill(fill: string, ink = '#FFFFFF', minRatio = AA_TEXT_CONTRAST): string {
  const rgb = parseHex(fill);
  const inkRgb = parseHex(ink);
  if (!rgb || !inkRgb) return fill;
  const inkHex = toHex(inkRgb);
  if ((contrastRatio(toHex(rgb), inkHex) ?? 0) >= minRatio) return fill;
  for (let step = 1; step <= 100; step += 1) {
    const k = 1 - step / 100;
    const candidate = toHex([rgb[0] * k, rgb[1] * k, rgb[2] * k]);
    if ((contrastRatio(candidate, inkHex) ?? 0) >= minRatio) return candidate;
  }
  return '#000000';
}
