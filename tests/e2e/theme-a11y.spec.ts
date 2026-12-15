import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { openDemoApp } from './support/demoSession';
import { findLightSurfacesInDark } from './support/lightSurfaces';
import { MODES, ROUTES, THEMES, routeSlug } from './support/matrix';
import { RESULTS_DIR, SCREENSHOT_DIR, type MatrixResult } from './support/reportPaths';

/**
 * Screenshot + axe (WCAG 2.1 A/AA) pass over every space, in all 5 Stitch themes,
 * light and Warm Dark, at phone and laptop width. Critical/serious axe findings fail the cell;
 * everything is also written to test-results/theme-a11y/REPORT.md.
 */
const BLOCKING_IMPACTS = new Set(['critical', 'serious']);

for (const theme of THEMES) {
  for (const mode of MODES) {
    test.describe(`${theme} · ${mode}`, () => {
      for (const route of ROUTES) {
        test(`${route.path}`, async ({ page }, testInfo) => {
          await openDemoApp(page, route.path, theme, mode);

          const viewport = testInfo.project.name;
          const shotPath = path.join(SCREENSHOT_DIR, viewport, `${theme}--${mode}`, `${routeSlug(route.path)}.png`);
          await page.screenshot({ path: shotPath, fullPage: true });

          const axe = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
            .analyze();

          const lightSurfaces = mode === 'dark' ? await findLightSurfacesInDark(page) : [];

          const result: MatrixResult = {
            viewport,
            theme,
            mode,
            path: route.path,
            space: route.space,
            screenshot: path.relative(process.cwd(), shotPath),
            violations: axe.violations.map((v) => ({
              id: v.id,
              impact: v.impact ?? 'unknown',
              help: v.help,
              helpUrl: v.helpUrl,
              targets: v.nodes.slice(0, 8).map((n) => n.target.join(' ')),
              nodeCount: v.nodes.length,
            })),
            lightSurfaces,
          };
          fs.mkdirSync(RESULTS_DIR, { recursive: true });
          fs.writeFileSync(
            path.join(RESULTS_DIR, `${viewport}--${theme}--${mode}--${routeSlug(route.path)}.json`),
            JSON.stringify(result, null, 2)
          );

          const blocking = result.violations
            .filter((v) => BLOCKING_IMPACTS.has(v.impact))
            .map((v) => `${v.id} (${v.impact}, ${v.nodeCount} nodes): ${v.targets.slice(0, 3).join(' | ')}`);
          expect
            .soft(blocking, `critical/serious axe violations on ${route.path}`)
            .toEqual([]);
        });
      }
    });
  }
}
