/**
 * First-use setup (ADR-040): pure rules for the welcome flow shown the first time
 * Chestlist opens. Zero I/O.
 */
import type { LifeArea } from './types.ts';
import type { ReminderSettings } from './reminders';

export const FIRST_USE_STEPS = [
  'name',
  'budget',
  'water',
  'word',
  'goals',
  'habits',
  'letter',
  'reminders',
  'done',
] as const;
export type FirstUseStep = (typeof FIRST_USE_STEPS)[number];

export const DEFAULT_WATER_GOAL = 8;
export const MIN_WATER_GOAL = 1;
export const MAX_WATER_GOAL = 20;
export const MAX_DISPLAY_NAME = 40;

/** Setup is needed until it has been finished or skipped once. */
export function needsFirstUseSetup(setupCompletedAt: string | null | undefined): boolean {
  return !setupCompletedAt;
}

/** A whole number of glasses from 1 to 20; anything else falls back to 8. */
export function normalizeWaterGoal(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_WATER_GOAL;
  const whole = Math.round(n);
  if (whole < MIN_WATER_GOAL || whole > MAX_WATER_GOAL) return DEFAULT_WATER_GOAL;
  return whole;
}

/** Trims and collapses spaces; returns null when nothing is left. */
export function cleanDisplayName(value: string): string | null {
  const cleaned = value.replace(/\s+/g, ' ').trim().slice(0, MAX_DISPLAY_NAME).trim();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Reads a peso amount typed by the user ("1500", "1,500.50", "₱ 2,000") into centavos.
 * Returns null for empty, invalid, zero or negative input.
 */
export function parsePesoInput(value: string): number | null {
  const cleaned = value.replace(/[₱,\s]/g, '').replace(/^php/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const centavos = Math.round(Number(cleaned) * 100);
  return centavos > 0 ? centavos : null;
}

/** "08:00" → "8:00 AM", "21:30" → "9:30 PM". */
export function formatClock(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!match) return hhmm;
  const h = Number(match[1]);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${match[2]} ${suffix}`;
}

function billTiming(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => b - a);
  const parts = sorted.map((d) =>
    d === 0 ? 'on the due date' : d === 1 ? '1 day before' : `${d} days before`
  );
  if (parts.length <= 1) return parts[0] ?? 'on the due date';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** One line per reminder that is switched on, for the setup summary. */
export function describeReminderSettings(s: ReminderSettings): string[] {
  const lines: string[] = [];
  if (s.checkins) {
    lines.push(`Check-ins at ${formatClock(s.morningTime)} and ${formatClock(s.nightTime)}`);
  }
  if (s.water) {
    const every = s.waterEveryHours === 1 ? 'every hour' : `every ${s.waterEveryHours} hours`;
    lines.push(`Water ${every}, ${formatClock(s.waterFrom)} to ${formatClock(s.waterTo)}`);
  }
  if (s.bills && s.billDaysBefore.length > 0) {
    lines.push(`Bills and debts ${billTiming(s.billDaysBefore)}`);
  }
  if (s.sunday) lines.push(`Sunday summary at ${formatClock(s.sundayTime)}`);
  return lines;
}

/** The year setup plans for: next year during December, otherwise this year. */
export function planningYear(today: string): number {
  const year = Number(today.slice(0, 4));
  return today.slice(5, 7) === '12' ? year + 1 : year;
}

export interface HabitSuggestion {
  title: string;
  lifeArea: LifeArea;
}

/** Starter daily habits offered in setup; the user can also type their own. */
export const HABIT_SUGGESTIONS: readonly HabitSuggestion[] = [
  { title: 'Walk 30 minutes', lifeArea: 'health' },
  { title: 'Read 10 pages', lifeArea: 'growth' },
  { title: 'Study 1 hour', lifeArea: 'career' },
  { title: 'Journal', lifeArea: 'growth' },
  { title: 'Stretch', lifeArea: 'health' },
  { title: 'No-spend day', lifeArea: 'finances' },
  { title: 'Tidy up 10 minutes', lifeArea: 'home' },
  { title: 'Message someone I love', lifeArea: 'relationships' },
];

/** Same title ignoring case and extra spaces. */
export function sameTitle(a: string, b: string): boolean {
  const norm = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();
  return norm(a) === norm(b);
}
