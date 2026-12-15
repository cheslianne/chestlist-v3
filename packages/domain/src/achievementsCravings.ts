/**
 * Achievements (trophy shelf) and Cravings vs actual buys (ADR-031). Pure rules, zero I/O.
 */

import type { AchievementKind, Craving, CravingTotals } from './types.ts';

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

// -----------------------------------------------------------------------------
// Cravings ↔ expenses (ADR-042): expenses under Food › Cravings count as Bought.
// -----------------------------------------------------------------------------

/** The built-in Food › Cravings subcategory. */
export const CRAVINGS_SUBCATEGORY_ID = '00000000-0000-4000-8000-000000010107';
/** A craving marked Bought and an expense are the same purchase within this many days. */
export const CRAVING_MATCH_DAYS = 14;

export interface CravingExpense {
  id: string;
  title: string;
  amountCentavos: number;
  date: string; // YYYY-MM-DD
}

export function isCravingExpense(e: {
  subcategoryId?: string | null;
  subcategoryLabel?: string | null;
}): boolean {
  return (
    e.subcategoryId === CRAVINGS_SUBCATEGORY_ID ||
    (e.subcategoryLabel ?? '').trim().toLowerCase() === 'cravings'
  );
}

const normTitle = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();
const dayGap = (a: string, b: string) =>
  Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/**
 * Year totals counting both cravings and Food › Cravings expenses. A craving marked Bought
 * with the same name and amount as an expense (within 14 days) is one purchase, counted once.
 * Returns the expenses that are not matched to a craving, to list as Bought.
 */
export function combineCravingsWithExpenses(
  cravings: readonly Craving[],
  expenses: readonly CravingExpense[],
  year: number
): { totals: CravingTotals; expenseOnly: CravingExpense[] } {
  const base = computeCravingTotals(cravings, year);
  const yearExpenses = expenses
    .filter((e) => e.date.startsWith(`${year}-`))
    .sort((a, b) => b.date.localeCompare(a.date));
  const matched = new Set<string>();
  for (const c of cravings) {
    if (c.status !== 'bought' || !c.wantedOn.startsWith(`${year}-`)) continue;
    const when = c.decidedOn ?? c.wantedOn;
    const hit = yearExpenses.find(
      (e) =>
        !matched.has(e.id) &&
        normTitle(e.title) === normTitle(c.item) &&
        e.amountCentavos === Math.round(c.price * 100) &&
        dayGap(e.date, when) <= CRAVING_MATCH_DAYS
    );
    if (hit) matched.add(hit.id);
  }
  const expenseOnly = yearExpenses.filter((e) => !matched.has(e.id));
  const extra = expenseOnly.reduce((sum, e) => sum + e.amountCentavos, 0) / 100;
  return {
    totals: {
      ...base,
      boughtCount: base.boughtCount + expenseOnly.length,
      boughtTotal: Math.round((base.boughtTotal + extra) * 100) / 100,
    },
    expenseOnly,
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
