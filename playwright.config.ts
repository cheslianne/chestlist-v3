import { defineConfig } from '@playwright/test';

/**
 * Theme × accessibility matrix (docs/TESTING.md §2 `tests/e2e`).
 * Runs the web app alone on the Vite dev server in local Demo Mode (ADR-011), so it needs no
 * Supabase project, no secrets and never touches the Render build/start contract.
 */
const PORT = Number(process.env.E2E_PORT ?? 4317);

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results/e2e-artifacts',
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  timeout: 60_000,
  reporter: [['list'], ['html', { outputFolder: 'test-results/e2e-html', open: 'never' }]],
  globalSetup: './tests/e2e/support/clearResults.ts',
  globalTeardown: './tests/e2e/support/writeReport.ts',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    reducedMotion: 'reduce',
    timezoneId: 'Asia/Manila',
    locale: 'en-PH',
    trace: 'off',
    // Optional: point at a preinstalled Chromium instead of running `npx playwright install chromium`.
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
      : {},
  },
  projects: [
    { name: 'phone', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: 'laptop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: `npx vite --config apps/web/vite.config.ts --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      VITE_ENABLE_DEMO_MODE: 'true',
      // Blank Supabase values win over any local .env, so the run always uses Demo Mode.
      VITE_SUPABASE_URL: '',
      VITE_SUPABASE_ANON_KEY: '',
      DISABLE_HMR: 'true',
    },
  },
});
