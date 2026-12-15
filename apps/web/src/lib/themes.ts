import type { ThemeName } from '@chestlist/domain/types';

export interface StitchThemeMeta {
  id: ThemeName;
  label: string;
  shortLabel: string;
  canvas: string;
  card: string;
  primary: string;
  primaryBtn: string;
  secondary: string;
  tertiary: string;
}

export const DEFAULT_THEME: ThemeName = 'sand-terracotta';

/**
 * The 5 approved Stitch UI Kit Light Themes (ADR-025).
 * Sand & Terracotta is the default theme across onboarding and new sessions.
 */
export const STITCH_THEMES: readonly StitchThemeMeta[] = [
  {
    id: 'sand-terracotta',
    label: 'Sand & Terracotta',
    shortLabel: 'Terracotta',
    canvas: '#F4ECE8',
    card: '#FAF7F5',
    primary: '#B85D43',
    primaryBtn: '#A54E35',
    secondary: '#2C5E5A',
    tertiary: '#2B211E',
  },
  {
    id: 'blush-espresso',
    label: 'Blush & Espresso',
    shortLabel: 'Blush',
    canvas: '#F3EEED',
    card: '#FAF7F6',
    primary: '#4A322D',
    primaryBtn: '#4A322D',
    secondary: '#C48B8B',
    tertiary: '#283C37',
  },
  {
    id: 'pistachio-cream',
    label: 'Pistachio Cream',
    shortLabel: 'Pistachio',
    canvas: '#EEF4E6',
    card: '#F6FBEE',
    primary: '#6D8C54',
    primaryBtn: '#526E3C',
    secondary: '#C86D51',
    tertiary: '#2A3B1E',
  },
  {
    id: 'honeybee-amber',
    label: 'Honeybee Amber',
    shortLabel: 'Honeybee',
    canvas: '#F5EEEB',
    card: '#FAF6F4',
    primary: '#C26D1F',
    primaryBtn: '#A15714',
    secondary: '#2B3A67',
    tertiary: '#2C221B',
  },
  {
    id: 'sakura-blossom',
    label: 'Sakura Blossom',
    shortLabel: 'Sakura',
    canvas: '#F5ECEF',
    card: '#FBF8F9',
    primary: '#C45B76',
    primaryBtn: '#A8445E',
    secondary: '#4A6B53',
    tertiary: '#332229',
  },
] as const;

/**
 * Safely maps both new Stitch theme slugs and any legacy v3 slugs (`blush`, `sage`, `sky`, `lavender`)
 * so existing user profiles upgrade seamlessly with zero breakage.
 */
export function normalizeThemeName(raw: string | null | undefined): ThemeName {
  const key = (raw || '').trim().toLowerCase();
  switch (key) {
    case 'sand-terracotta':
    case 'sky':
    case 'sky breeze':
      return 'sand-terracotta';
    case 'blush-espresso':
    case 'blush':
    case 'blush rose':
      return 'blush-espresso';
    case 'pistachio-cream':
    case 'sage':
    case 'sage garden':
      return 'pistachio-cream';
    case 'honeybee-amber':
      return 'honeybee-amber';
    case 'sakura-blossom':
    case 'lavender':
    case 'lavender fog':
      return 'sakura-blossom';
    default:
      return DEFAULT_THEME;
  }
}
