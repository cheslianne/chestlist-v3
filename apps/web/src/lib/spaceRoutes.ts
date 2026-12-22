import type {
  EnergyCycleSubTab,
  FinancesSubTab,
  KeepsakesSubTab,
  PlannerSubTab,
  PrimarySpace,
} from '@chestlist/domain/types';

/** Each space's sub-tabs, first one is the default. */
export const SPACE_SUB_TABS = {
  overview: [],
  planner: ['today', 'calendar', 'habits', 'goals', 'meals'],
  'energy-cycle': ['dashboard', 'mood-patterns', 'trackers'],
  finances: ['budget', 'savings', 'debt-wallet', 'cravings'],
  keepsakes: ['diary', 'bookshelf', 'achievements'],
  library: [],
  learning: [],
  'bucket-list': [],
} as const satisfies Record<PrimarySpace, readonly string[]>;

export interface SpaceRoute {
  space: PrimarySpace;
  /** Undefined for Overview, which has no sub-tabs. */
  subTab?: PlannerSubTab | EnergyCycleSubTab | FinancesSubTab | KeepsakesSubTab;
}

const isSpace = (value: string): value is PrimarySpace => value in SPACE_SUB_TABS;

/**
 * Reads a space and sub-tab from a path such as `/finances/debt-wallet`.
 * Unknown paths and sub-tabs fall back to Overview and the space's first tab.
 */
export function parseSpaceRoute(pathname: string): SpaceRoute {
  const [first = '', second = ''] = pathname.split('/').filter(Boolean);
  if (!isSpace(first) || first === 'overview') return { space: 'overview' };
  const tabs: readonly string[] = SPACE_SUB_TABS[first];
  if (tabs.length === 0) return { space: first };
  const subTab = (tabs.includes(second) ? second : tabs[0]) as SpaceRoute['subTab'];
  return { space: first, subTab };
}

/** Builds the path for a space and sub-tab: Overview is `/`, others `/space/sub-tab`. */
export function buildSpacePath(route: SpaceRoute): string {
  if (route.space === 'overview') return '/';
  const tabs: readonly string[] = SPACE_SUB_TABS[route.space];
  if (tabs.length === 0) return `/${route.space}`;
  const subTab = route.subTab && tabs.includes(route.subTab) ? route.subTab : tabs[0];
  return `/${route.space}/${subTab}`;
}
