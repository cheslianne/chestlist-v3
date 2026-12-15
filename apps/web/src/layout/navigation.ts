import type { PrimarySpace } from '@chestlist/domain/types';

export interface SpaceNavConfig {
  id: PrimarySpace;
  label: string;
  shortLabel: string;
  tagline: string;
}

/**
 * Approved 5-UI Stitch Architecture (ADR-025).
 * Exactly 5 primary spaces — fits directly into the Left Vertical Sidebar on desktop
 * and the Floating 5-Icon Capsule Dock on mobile with zero "More" overflow drawer.
 */
export const PRIMARY_SPACES: readonly SpaceNavConfig[] = [
  {
    id: 'overview',
    label: 'Overview',
    shortLabel: 'Overview',
    tagline: 'Your calm daily snapshot & Sunday Reset',
  },
  {
    id: 'planner',
    label: 'Planner',
    shortLabel: 'Planner',
    tagline: 'Today, Calendar, Habits & Goals in one calm space',
  },
  {
    id: 'energy-cycle',
    label: 'Energy & Cycle',
    shortLabel: 'Energy',
    tagline: 'Sleep, Huawei import, energy budget & opt-in cycle pacing',
  },
  {
    id: 'finances',
    label: 'Finances',
    shortLabel: 'Finances',
    tagline: 'Weekly budget, Alkansya savings, debts & wallet accounts',
  },
  {
    id: 'keepsakes',
    label: 'Keepsakes',
    shortLabel: 'Keepsakes',
    tagline: 'PIN-locked Private Diary & unlocked Monthly Bookshelf',
  },
];
