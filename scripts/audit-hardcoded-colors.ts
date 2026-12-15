/**
 * Lists hardcoded colours in apps/web/src that can break the 5 Stitch themes or Warm Dark Mode:
 * `bg-white`, raw Tailwind grays (slate/gray/zinc/neutral/stone) and hex literals.
 * Gray/white utilities already remapped by the dark-mode bridge in index.css are marked "bridged".
 *
 *   npm run audit:colors            → writes test-results/hardcoded-colors.md
 */
import fs from 'node:fs';
import path from 'node:path';

const WEB_SRC = path.resolve('apps/web/src');
const OUT = path.resolve('test-results/hardcoded-colors.md');
// Theme swatch metadata is allowed to hold the palette hexes.
const SKIP = new Set([path.join(WEB_SRC, 'lib/themes.ts')]);

const GRAY_RE =
  /(?<![\w-])(?:[a-z-]+:)*(?:bg|text|border(?:-[trblxy])?|ring|divide|from|via|to|fill|stroke|outline|placeholder|shadow|decoration|caret|accent)-(?:white|black|(?:slate|gray|zinc|neutral|stone)-\d{2,3})(?:\/\d{1,3})?(?![\w-])/g;
const HEX_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_-])/g;

function bridgedClasses(): Set<string> {
  const css = fs.readFileSync(path.join(WEB_SRC, 'index.css'), 'utf8');
  const set = new Set<string>();
  for (const m of css.matchAll(/\[data-mode="dark"\]\s+\.([a-z0-9-]+(?:\\\/\d+)?)/g)) set.add(m[1].replace('\\/', '/'));
  for (const m of css.matchAll(/\[data-mode="dark"\]\s+\[class[*$]="([a-z0-9-]+)/g)) set.add(m[1]);
  return set;
}

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) return walk(full);
    return /\.(tsx?|css)$/.test(d.name) && !d.name.endsWith('index.css') && !SKIP.has(full) ? [full] : [];
  });
}

interface FileHits {
  file: string;
  white: number;
  grayBridged: number;
  /** `text-white` on filled buttons and `black/NN` scrims: usually fine in both modes. */
  onFill: number;
  grayUnbridged: Map<string, number>;
  hex: Map<string, number>;
  /** Hexes on lines that are SVG fill/stroke/stopColor attributes (illustration art). */
  svgHex: number;
}

const bridged = bridgedClasses();
const isBridged = (cls: string) => {
  const base = cls.replace(/^(?:[a-z-]+:)+/, '');
  if (bridged.has(base)) return true;
  // The status-tint bridge matches prefixes such as `text-emerald-6`; grays use exact classes.
  return false;
};

const results: FileHits[] = [];
for (const file of walk(WEB_SRC)) {
  const hits: FileHits = { file: path.relative(process.cwd(), file), white: 0, grayBridged: 0, onFill: 0, grayUnbridged: new Map(), hex: new Map(), svgHex: 0 };
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    for (const [cls] of line.matchAll(GRAY_RE)) {
      if (/(?:^|:)bg-white/.test(cls)) hits.white += 1;
      if (isBridged(cls)) hits.grayBridged += 1;
      else if (/(?:^|:)text-white(?:\/\d+)?$|-black(?:\/\d+)?$/.test(cls)) hits.onFill += 1;
      else hits.grayUnbridged.set(cls, (hits.grayUnbridged.get(cls) ?? 0) + 1);
    }
    const svgLine = /\b(?:fill|stroke|stopColor|stop-color|floodColor)=/.test(line);
    for (const [hex] of line.matchAll(HEX_RE)) {
      if (svgLine) hits.svgHex += 1;
      const key = hex.toUpperCase();
      hits.hex.set(key, (hits.hex.get(key) ?? 0) + 1);
    }
  }
  if (hits.white || hits.grayBridged || hits.onFill || hits.grayUnbridged.size || hits.hex.size) results.push(hits);
}

const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
const risk = (h: FileHits) => sum(h.grayUnbridged) * 2 + sum(h.hex) + h.white;
results.sort((a, b) => risk(b) - risk(a));

const totals = results.reduce(
  (t, h) => ({
    white: t.white + h.white,
    bridged: t.bridged + h.grayBridged,
    onFill: t.onFill + h.onFill,
    unbridged: t.unbridged + sum(h.grayUnbridged),
    hex: t.hex + sum(h.hex),
    svgHex: t.svgHex + h.svgHex,
  }),
  { white: 0, bridged: 0, onFill: 0, unbridged: 0, hex: 0, svgHex: 0 }
);

const top = (m: Map<string, number>, n: number) =>
  [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `\`${k}\`×${v}`).join(', ');

const md = [
  '# Hardcoded colours in apps/web/src',
  '',
  `${results.length} files · \`bg-white\` ${totals.white} · gray/white utilities: ${totals.unbridged} not bridged, ${totals.bridged} bridged by index.css, ${totals.onFill} text-white/black scrims (usually fine) · hex literals ${totals.hex} (${totals.svgHex} on SVG fill/stroke lines).`,
  '',
  '"Not bridged" utilities keep their light-mode colour in Warm Dark Mode and ignore the theme. Hex literals ignore both.',
  '',
  '| File | bg-white | Gray not bridged | Gray bridged | Hex | Most common |',
  '|---|---|---|---|---|---|',
  ...results.map(
    (h) =>
      `| ${h.file} | ${h.white} | ${sum(h.grayUnbridged)} | ${h.grayBridged} | ${sum(h.hex)}${h.svgHex ? ` (${h.svgHex} SVG)` : ''} | ${[top(h.grayUnbridged, 3), top(h.hex, 3)].filter(Boolean).join(', ')} |`
  ),
  '',
].join('\n');

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, md);
console.info(md.split('\n').slice(0, 3).join('\n'));
console.info(`Full list: ${path.relative(process.cwd(), OUT)}`);
