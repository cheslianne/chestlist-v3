import { describe, expect, it } from 'vitest';
import {
  CHESTY_CLOSET_CATALOG,
  CHESTY_STAGES,
  computeNextCheckinStreak,
  computeStarsFromLedger,
  resolveChestyStage,
} from '@chestlist/domain/companion';
import type { RewardEventRecord } from '@chestlist/domain/types';

function makeEvent(deltaStars: number, kind: RewardEventRecord['kind'] = 'daily_checkin'): RewardEventRecord {
  return {
    id: `ev-${Math.random()}`,
    kind,
    deltaStars,
    label: 'Test event',
    dedupeKey: null,
    createdAt: '2026-12-09T00:00:00Z',
  };
}

describe('Domain: Chesty Companion & Append-Only Stars Ledger', () => {
  it('computes spendable balance and lifetime earned Stars strictly from append-only events', () => {
    const events: RewardEventRecord[] = [
      makeEvent(5, 'daily_checkin'),
      makeEvent(10, 'habit_bloom'),
      makeEvent(15, 'sunday_reset'),
      makeEvent(-20, 'closet_unlock'),
    ];
    const totals = computeStarsFromLedger(events);
    expect(totals.lifetimeStars).toBe(30);
    expect(totals.starsBalance).toBe(10);
  });

  it('never lets spendable Stars drop below zero', () => {
    const totals = computeStarsFromLedger([makeEvent(-50, 'closet_unlock')]);
    expect(totals.starsBalance).toBe(0);
    expect(totals.lifetimeStars).toBe(0);
  });

  it('resolves all 5 Evolution Stages from lifetime Stars so Closet spending never downgrades Chesty', () => {
    expect(resolveChestyStage(0).current.stage).toBe(1);
    expect(resolveChestyStage(39).current.stage).toBe(1);

    const stage2 = resolveChestyStage(40);
    expect(stage2.current.stage).toBe(2);
    expect(stage2.current.name).toBe('Cozy Chestnut');
    expect(stage2.progressToNextPct).toBe(0);
    expect(stage2.starsNeededForNext).toBe(80);

    expect(resolveChestyStage(120).current.stage).toBe(3);
    expect(resolveChestyStage(260).current.stage).toBe(4);

    const stage5 = resolveChestyStage(500);
    expect(stage5.current.stage).toBe(5);
    expect(stage5.current.name).toBe('Golden Hearth');
    expect(stage5.progressToNextPct).toBe(100);
    expect(stage5.starsNeededForNext).toBe(0);
    expect(CHESTY_STAGES).toHaveLength(5);
  });

  it('keeps daily check-in streaks idempotent on the same day, increments on consecutive days, and restarts gently after a missed day', () => {
    const first = computeNextCheckinStreak({
      todayStr: '2026-12-09',
      lastCheckinDate: null,
      currentStreak: 0,
      bestStreak: 0,
    });
    expect(first.alreadyCheckedInToday).toBe(false);
    expect(first.currentStreak).toBe(1);
    expect(first.bestStreak).toBe(1);

    const repeatSameDay = computeNextCheckinStreak({
      todayStr: '2026-12-09',
      lastCheckinDate: '2026-12-09',
      currentStreak: 1,
      bestStreak: 1,
    });
    expect(repeatSameDay.alreadyCheckedInToday).toBe(true);
    expect(repeatSameDay.currentStreak).toBe(1);

    const consecutive = computeNextCheckinStreak({
      todayStr: '2026-12-10',
      lastCheckinDate: '2026-12-09',
      currentStreak: 3,
      bestStreak: 3,
    });
    expect(consecutive.alreadyCheckedInToday).toBe(false);
    expect(consecutive.currentStreak).toBe(4);
    expect(consecutive.bestStreak).toBe(4);

    const missedDay = computeNextCheckinStreak({
      todayStr: '2026-12-12',
      lastCheckinDate: '2026-12-09',
      currentStreak: 4,
      bestStreak: 7,
    });
    expect(missedDay.alreadyCheckedInToday).toBe(false);
    expect(missedDay.currentStreak).toBe(1);
    expect(missedDay.bestStreak).toBe(7);
  });

  it('ships the free Terracotta Beret starter item and covers hat, accessory, and aura slots', () => {
    const beret = CHESTY_CLOSET_CATALOG.find((i) => i.id === 'hat-beret');
    expect(beret?.costStars).toBe(0);
    expect(CHESTY_CLOSET_CATALOG.some((i) => i.slot === 'hat')).toBe(true);
    expect(CHESTY_CLOSET_CATALOG.some((i) => i.slot === 'accessory')).toBe(true);
    expect(CHESTY_CLOSET_CATALOG.some((i) => i.slot === 'aura')).toBe(true);
  });
});
