import fs from 'node:fs';
import path from 'node:path';
import { REPORT_ROOT, RESULTS_DIR, type MatrixResult } from './reportPaths';

const IMPACT_ORDER = ['critical', 'serious', 'moderate', 'minor', 'unknown'];

/** Playwright globalTeardown: folds every matrix cell into test-results/theme-a11y/REPORT.md. */
export default function writeReport(): void {
  if (!fs.existsSync(RESULTS_DIR)) return;
  const results: MatrixResult[] = fs
    .readdirSync(RESULTS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, f), 'utf8')) as MatrixResult);
  if (results.length === 0) return;

  // Group axe rules across the matrix.
  const rules = new Map<
    string,
    { impact: string; help: string; helpUrl: string; cells: Set<string>; routes: Set<string>; targets: Set<string> }
  >();
  for (const r of results) {
    for (const v of r.violations) {
      const rule = rules.get(v.id) ?? {
        impact: v.impact,
        help: v.help,
        helpUrl: v.helpUrl,
        cells: new Set<string>(),
        routes: new Set<string>(),
        targets: new Set<string>(),
      };
      rule.cells.add(`${r.viewport}/${r.theme}/${r.mode}${r.path}`);
      rule.routes.add(r.path);
      v.targets.forEach((t) => rule.targets.add(t));
      rules.set(v.id, rule);
    }
  }
  const sortedRules = [...rules].sort(
    ([, a], [, b]) => IMPACT_ORDER.indexOf(a.impact) - IMPACT_ORDER.indexOf(b.impact) || b.cells.size - a.cells.size
  );

  // Colour-contrast failures per theme/mode.
  const contrast = new Map<string, number>();
  for (const r of results) {
    const n = r.violations.find((v) => v.id === 'color-contrast')?.nodeCount ?? 0;
    const key = `${r.theme} · ${r.mode}`;
    contrast.set(key, (contrast.get(key) ?? 0) + n);
  }

  // Light surfaces left in Warm Dark Mode.
  const surfaces = new Map<string, { background: string; routes: Set<string> }>();
  for (const r of results.filter((x) => x.mode === 'dark')) {
    for (const s of r.lightSurfaces) {
      const entry = surfaces.get(s.element) ?? { background: s.background, routes: new Set<string>() };
      entry.routes.add(`${r.viewport} ${r.path}`);
      surfaces.set(s.element, entry);
    }
  }

  const blockingCells = results.filter((r) => r.violations.some((v) => v.impact === 'critical' || v.impact === 'serious'));
  const lines: string[] = [
    '# Theme × accessibility report',
    '',
    `Generated ${new Date().toISOString()} · ${results.length} cells (viewport × theme × mode × route).`,
    `Cells with critical/serious axe findings: **${blockingCells.length}/${results.length}**.`,
    '',
    '## Axe rules (WCAG 2.1 A/AA)',
    '',
    '| Rule | Impact | Cells | Routes | Example targets |',
    '|---|---|---|---|---|',
    ...sortedRules.map(
      ([id, r]) =>
        `| [${id}](${r.helpUrl}) | ${r.impact} | ${r.cells.size} | ${[...r.routes].join(', ')} | ${[...r.targets]
          .slice(0, 3)
          .map((t) => `\`${t.replace(/\|/g, '\\|')}\``)
          .join('<br>')} |`
    ),
    '',
    '## Colour-contrast nodes by theme',
    '',
    '| Theme · mode | Failing nodes (all routes, both viewports) |',
    '|---|---|',
    ...[...contrast].sort().map(([k, n]) => `| ${k} | ${n} |`),
    '',
    '## Light surfaces still painted in Warm Dark Mode',
    '',
    surfaces.size === 0 ? 'None found.' : '| Element | Background | Seen on |\n|---|---|---|',
    ...[...surfaces]
      .sort(([, a], [, b]) => b.routes.size - a.routes.size)
      .map(([el, s]) => `| \`${el.replace(/\|/g, '\\|')}\` | ${s.background} | ${[...s.routes].slice(0, 4).join(', ')} |`),
    '',
  ];
  fs.writeFileSync(path.join(REPORT_ROOT, 'REPORT.md'), lines.join('\n'));
  console.info(`[theme-a11y] Report written to ${path.relative(process.cwd(), path.join(REPORT_ROOT, 'REPORT.md'))}`);
}
