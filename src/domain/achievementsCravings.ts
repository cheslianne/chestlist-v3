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

// -----------------------------------------------------------------------------
// Letter to future me (ADR-032)
// -----------------------------------------------------------------------------

export const MAX_LETTER_LENGTH = 5000;

/** Letters open on December 1 of their year, with Wrapped. */
export function letterOpensOn(year: number): string {
  return `${year}-12-01`;
}

/** A letter can be written for this year, or for next year from December onward. */
export function canWriteLetterFor(year: number, today: string): boolean {
  const thisYear = Number(today.slice(0, 4));
  if (today >= letterOpensOn(year)) return false; // already open: it's a keepsake now
  return year === thisYear || (year === thisYear + 1 && today.slice(5, 7) === '12');
}

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Days of January when Chestlist nudges you to set goals and write the letter. */
export function isNewYearWindow(today: string): boolean {
  return today.slice(5, 7) === '01' && Number(today.slice(8, 10)) <= 14;
}

/**
 * Which year's goals and letter to nudge about on Overview: next year from December 26,
 * this year during January 1–14, otherwise none.
 */
export function newYearNudgeYear(today: string): number | null {
  const year = Number(today.slice(0, 4));
  if (today.slice(5, 7) === '12' && Number(today.slice(8, 10)) >= 26) return year + 1;
  return isNewYearWindow(today) ? year : null;
}
