import type { ColorMode, PrimarySpace, ThemeName } from '@chestlist/domain/types';
import { SPACE_SUB_TABS, buildSpacePath } from '../../../apps/web/src/lib/spaceRoutes';

export const THEMES: readonly ThemeName[] = [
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

const SPACES = Object.keys(SPACE_SUB_TABS) as PrimarySpace[];

/** The default tab of every space. Built from the app's own routes, so new spaces are covered automatically. */
const SPACE_ROUTES: readonly MatrixRoute[] = SPACES.map((space) => ({ space, path: buildSpacePath({ space }) }));

/** Every sub-tab, for the full pass (`E2E_ALL_TABS=1`). */
const ALL_TAB_ROUTES: readonly MatrixRoute[] = SPACES.flatMap((space): MatrixRoute[] => {
  const tabs: readonly string[] = SPACE_SUB_TABS[space];
  return tabs.length === 0
    ? [{ space, path: buildSpacePath({ space }) }]
    : tabs.map((tab) => ({ space, path: `/${space}/${tab}` }));
});

export const ROUTES: readonly MatrixRoute[] = process.env.E2E_ALL_TABS ? ALL_TAB_ROUTES : SPACE_ROUTES;

export function routeSlug(path: string): string {
  return path === '/' ? 'overview' : path.slice(1).replace(/\//g, '--');
}
