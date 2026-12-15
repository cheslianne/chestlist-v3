/**
 * Pure Chesty Companion & Append-Only Stars Ledger domain logic (R-32..R-34).
 * Zero I/O — computes Stars balance, lifetime earned Stars, 5 Evolution Stages,
 * calm daily streaks, and Closet catalog rules.
 * Strictly independent from Planner's daily Checklist Companion (R-27..R-28).
 */

import { addCalendarDays } from './dates';
import type {
  ChestyClosetItem,
  ChestyStageInfo,
  RewardEventRecord,
} from './types.ts';

export const DAILY_CHECKIN_STARS = 5;
export const HABIT_BLOOM_STARS = 10;
export const SUNDAY_RESET_STARS = 15;
export const SAVINGS_DEPOSIT_STARS = 5;

export const CHESTY_STAGES: readonly ChestyStageInfo[] = [
  {
    stage: 1,
    name: 'Pebble Sprout',
    minLifetimeStars: 0,
    nextStageStars: 40,
    caption: 'Just getting cozy — every calm check-in helps Chesty grow.',
  },
  {
    stage: 2,
    name: 'Cozy Chestnut',
    minLifetimeStars: 40,
    nextStageStars: 120,
    caption: 'Warming up with steady days and gentle rhythms.',
  },
  {
    stage: 3,
    name: 'Lantern Keeper',
    minLifetimeStars: 120,
    nextStageStars: 260,
    caption: 'Holding a calm light for your study blocks and savings jars.',
  },
  {
    stage: 4,
    name: 'Starlight Chest',
    minLifetimeStars: 260,
    nextStageStars: 500,
    caption: 'Glowing quietly with weeks of mindful consistency.',
  },
  {
    stage: 5,
    name: 'Golden Hearth',
    minLifetimeStars: 500,
    nextStageStars: null,
    caption: 'Full warmth reached — thank you for taking gentle care of yourself.',
  },
];

export const CHESTY_CLOSET_CATALOG: readonly ChestyClosetItem[] = [
  {
    id: 'hat-beret',
    slot: 'hat',
    label: 'Terracotta Beret',
    description: 'A warm matte artist beret for calm mornings.',
    costStars: 0,
  },
  {
    id: 'hat-sprout',
    slot: 'hat',
    label: 'Leaf Sprout',
    description: 'A little green sprout cheering your daily habits.',
    costStars: 25,
  },
  {
    id: 'hat-sakura',
    slot: 'hat',
    label: 'Sakura Bow',
    description: 'Soft cherry blossom ribbon.',
    costStars: 45,
  },
  {
    id: 'hat-crown',
    slot: 'hat',
    label: 'Golden Crown',
    description: 'Tiny celebration crown for steady streaks.',
    costStars: 80,
  },
  {
    id: 'acc-glasses',
    slot: 'accessory',
    label: 'Study Glasses',
    description: 'Round warm espresso reading frames.',
    costStars: 20,
  },
  {
    id: 'acc-scarf',
    slot: 'accessory',
    label: 'Cozy Scarf',
    description: 'Knitted sage scarf for rainy afternoons.',
    costStars: 35,
  },
  {
    id: 'acc-coffee',
    slot: 'accessory',
    label: 'Iced Coffee',
    description: 'A tiny desk latte beside Chesty.',
    costStars: 50,
  },
  {
    id: 'aura-warm',
    slot: 'aura',
    label: 'Warm Hearth',
    description: 'Soft terracotta morning glow behind Chesty.',
    costStars: 15,
  },
  {
    id: 'aura-stars',
    slot: 'aura',
    label: 'Starlight Dust',
    description: 'Gentle twinkling stars around Chesty.',
    costStars: 60,
  },
];

/**
 * Computes spendable Stars balance and total lifetime earned Stars strictly from the
 * append-only reward_events ledger (R-33). Never drifts or goes negative.
 */
export function computeStarsFromLedger(events: readonly RewardEventRecord[]): {
  starsBalance: number;
  lifetimeStars: number;
} {
  let balance = 0;
  let lifetime = 0;
  for (const ev of events) {
    balance += ev.deltaStars;
    if (ev.deltaStars > 0) {
      lifetime += ev.deltaStars;
    }
  }
  return {
    starsBalance: Math.max(0, balance),
    lifetimeStars: lifetime,
  };
}

/**
 * Resolves Chesty's evolution stage from lifetime earned Stars (spending Stars in Closet
 * NEVER downgrades Chesty's evolution stage!).
 */
export function resolveChestyStage(lifetimeStars: number): {
  current: ChestyStageInfo;
  progressToNextPct: number;
  starsNeededForNext: number;
} {
  const safe = Math.max(0, Math.floor(lifetimeStars));
  let current = CHESTY_STAGES[0];
  for (const stage of CHESTY_STAGES) {
    if (safe >= stage.minLifetimeStars) {
      current = stage;
    }
  }

  if (current.nextStageStars == null) {
    return { current, progressToNextPct: 100, starsNeededForNext: 0 };
  }

  const span = Math.max(1, current.nextStageStars - current.minLifetimeStars);
  const gained = safe - current.minLifetimeStars;
  return {
    current,
    progressToNextPct: Math.min(100, Math.max(0, Math.round((gained / span) * 100))),
    starsNeededForNext: Math.max(0, current.nextStageStars - safe),
  };
}

/**
 * Computes updated daily streak when checking in on `todayStr` (YYYY-MM-DD, Asia/Manila).
 * Idempotent if already checked in today; gentle fresh start if a day was missed.
 */
export function computeNextCheckinStreak(input: {
  todayStr: string;
  lastCheckinDate: string | null;
  currentStreak: number;
  bestStreak: number;
}): {
  alreadyCheckedInToday: boolean;
  currentStreak: number;
  bestStreak: number;
  lastCheckinDate: string;
} {
  if (input.lastCheckinDate === input.todayStr) {
    return {
      alreadyCheckedInToday: true,
      currentStreak: input.currentStreak,
      bestStreak: input.bestStreak,
      lastCheckinDate: input.todayStr,
    };
  }

  const yesterdayStr = addCalendarDays(input.todayStr, -1);
  const nextStreak =
    input.lastCheckinDate === yesterdayStr ? input.currentStreak + 1 : 1;
  const nextBest = Math.max(input.bestStreak, nextStreak);

  return {
    alreadyCheckedInToday: false,
    currentStreak: nextStreak,
    bestStreak: nextBest,
    lastCheckinDate: input.todayStr,
  };
}
