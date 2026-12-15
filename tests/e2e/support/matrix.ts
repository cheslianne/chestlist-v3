import type { ColorMode, ThemeName } from '@chestlist/domain/types';

export const THEMES: readonly ThemeName[] = [
  'sand-terracotta',
  'blush-espresso',
  'pistachio-cream',
  'honeybee-amber',
  'sakura-blossom',
];

export const MODES: readonly ColorMode[] = ['light', 'dark'];

export interface MatrixRoute {
  space: string;
  path: string;
}

/** The default tab of each of the 5 spaces (ADR-025). */
const SPACE_ROUTES: readonly MatrixRoute[] = [
  { space: 'overview', path: '/' },
  { space: 'planner', path: '/planner/today' },
  { space: 'energy-cycle', path: '/energy-cycle/dashboard' },
  { space: 'finances', path: '/finances/budget' },
  { space: 'keepsakes', path: '/keepsakes/diary' },
];

/** Every sub-tab, for the full pass (`E2E_ALL_TABS=1`). Mirrors SPACE_SUB_TABS in lib/spaceRoutes.ts. */
const ALL_TAB_ROUTES: readonly MatrixRoute[] = [
  { space: 'overview', path: '/' },
  ...(
    [
      ['planner', ['today', 'calendar', 'habits', 'goals']],
      ['energy-cycle', ['dashboard', 'mood-patterns', 'trackers']],
      ['finances', ['budget', 'savings', 'debt-wallet', 'cravings']],
      ['keepsakes', ['diary', 'bookshelf', 'achievements']],
    ] as const
  ).flatMap(([space, tabs]) => tabs.map((tab) => ({ space, path: `/${space}/${tab}` }))),
];

export const ROUTES: readonly MatrixRoute[] = process.env.E2E_ALL_TABS ? ALL_TAB_ROUTES : SPACE_ROUTES;

export function routeSlug(path: string): string {
  return path === '/' ? 'overview' : path.slice(1).replace(/\//g, '--');
}
