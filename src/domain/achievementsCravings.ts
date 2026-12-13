/**
 * Achievements (trophy shelf) and Cravings vs actual buys (ADR-031). Pure rules, zero I/O.
 */

import type { AchievementKind, Craving, CravingTotals } from '../types';

export const ACHIEVEMENT_KINDS: readonly { key: AchievementKind; label: string; emoji: string }[] =
  [
    { key: 'certificate', label: 'Certificate', emoji: '📜' },
    { key: 'course', label: 'Course finished', emoji: '🎓' },
    { key: 'milestone', label: 'Milestone', emoji: '🏁' },
    { key: 'award', label: 'Award', emoji: '🏆' },
    { key: 'other', label: 'Other', emoji: '⭐' },
  ];

export const MAX_ACHIEVEMENT_TITLE = 120;
export const MAX_ACHIEVEMENT_NOTE = 500;
export const MAX_PROOF_URL = 500;
export const MAX_CRAVING_ITEM = 120;
export const MAX_CRAVING_PRICE = 10_000_000;

export function achievementKindInfo(kind: AchievementKind) {
  return ACHIEVEMENT_KINDS.find((k) => k.key === kind) ?? ACHIEVEMENT_KINDS[4];
}

/** Accepts only https links (so a proof link can't run code); returns null if empty/invalid. */
export function normalizeProofUrl(raw: string | null | undefined): string | null | 'invalid' {
  const v = (raw ?? '').trim();
  if (!v) return null;
  try {
    const url = new URL(v);
    if (url.protocol !== 'https:' || url.username || url.password) return 'invalid';
    return url.toString().slice(0, MAX_PROOF_URL);
  } catch {
    return 'invalid';
  }
}

/** Year totals for the cravings card and Wrapped ("You resisted ₱X of impulse buys"). */
export function computeCravingTotals(cravings: readonly Craving[], year: number): CravingTotals {
  const inYear = cravings.filter((c) => c.wantedOn.startsWith(`${year}-`));
  const sum = (list: readonly Craving[]) =>
    Math.round(list.reduce((s, c) => s + c.price, 0) * 100) / 100;
  const bought = inYear.filter((c) => c.status === 'bought');
  const resisted = inYear.filter((c) => c.status === 'resisted');
  return {
    year,
    boughtCount: bought.length,
    boughtTotal: sum(bought),
    resistedCount: resisted.length,
    resistedTotal: sum(resisted),
    waitingCount: inYear.filter((c) => c.status === 'waiting').length,
  };
}

/** Days a craving has been waiting (for the "sleep on it" nudge). */
export function daysWaiting(wantedOn: string, today: string): number {
  const ms = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${wantedOn}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86_400_000));
}
