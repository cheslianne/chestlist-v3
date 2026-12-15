import { expect, type Page } from '@playwright/test';
import type { ColorMode, ThemeName } from '@chestlist/domain/types';

/** Matches DEMO_ACCOUNT_ID and the storage keys in apps/web/src/api.ts and hooks/useColorMode.ts. */
const DEMO_ACCOUNT_ID = '00000000-0000-4000-8000-00000000d300';
const USERS_KEY = 'chestlist_local_users';
const SESSION_KEY = 'chestlist_local_session_uid';
const COLOR_MODE_KEY = 'chestlist_color_mode';

/** A fixed Wednesday morning in Manila keeps sample data and screenshots stable between runs. */
export const FIXED_NOW = new Date('2026-12-16T09:00:00+08:00');

async function waitForShell(page: Page): Promise<void> {
  await expect(page.locator('main')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('main [role="status"][aria-live="polite"]')).toHaveCount(0, { timeout: 20_000 });
}

/**
 * Opens `path` signed into the local Demo account (ADR-011) in the given theme and colour mode.
 * The first load lets the app create the demo user and its sample data; the theme is then
 * written onto that user record and the target page is loaded fresh.
 */
export async function openDemoApp(page: Page, path: string, theme: ThemeName, mode: ColorMode): Promise<void> {
  await page.clock.setFixedTime(FIXED_NOW);
  await page.addInitScript(
    ({ sessionKey, modeKey, id, mode }) => {
      localStorage.setItem(sessionKey, id);
      localStorage.setItem(modeKey, mode);
    },
    { sessionKey: SESSION_KEY, modeKey: COLOR_MODE_KEY, id: DEMO_ACCOUNT_ID, mode }
  );

  await page.goto('/');
  await waitForShell(page);
  await page.evaluate(
    ({ usersKey, id, theme }) => {
      const users = JSON.parse(localStorage.getItem(usersKey) ?? '[]') as Array<{ id: string; theme: string }>;
      const demo = users.find((u) => u.id === id);
      if (!demo) throw new Error('Demo user was not created; is VITE_ENABLE_DEMO_MODE on and Supabase unset?');
      demo.theme = theme;
      localStorage.setItem(usersKey, JSON.stringify(users));
    },
    { usersKey: USERS_KEY, id: DEMO_ACCOUNT_ID, theme }
  );

  await page.goto(path);
  await waitForShell(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
}
