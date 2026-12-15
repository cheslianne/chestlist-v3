/**
 * Pure Focus Timer & Planned-vs-Actual Reflection domain logic (ADR-015, ADR-025).
 * Zero I/O, zero background audio, zero guilt-inducing copy.
 */

import type { FocusCategory, FocusSessionRecord, PlannedVsActualReport, TimeBlock } from './types.ts';

/** Focus timer labels (ADR-031). Capstone and school work count as Studies. */
export const FOCUS_CATEGORIES: readonly { key: FocusCategory; label: string; color: string }[] = [
  { key: 'studies', label: 'Studies', color: '#8E6CC9' },
  { key: 'work', label: 'Work', color: '#2C78B0' },
  { key: 'learning', label: 'Learning', color: '#3FB8AF' },
];

export function focusCategoryLabel(key: FocusCategory): string {
  return FOCUS_CATEGORIES.find((c) => c.key === key)?.label ?? 'Focus';
}

/** Minutes per label for one day's sessions (unlabelled sessions are left out). */
export function focusMinutesByCategory(
  sessions: readonly Pick<FocusSessionRecord, 'category' | 'durationSeconds'>[]
): Record<FocusCategory, number> {
  const out: Record<FocusCategory, number> = { studies: 0, work: 0, learning: 0 };
  for (const s of sessions) {
    if (s.category) out[s.category] += s.durationSeconds / 60;
  }
  return {
    studies: Math.round(out.studies),
    work: Math.round(out.work),
    learning: Math.round(out.learning),
  };
}

export interface FocusPresetOption {
  minutes: number;
  label: string;
  hint: string;
}

export const FOCUS_TIMER_PRESETS: readonly FocusPresetOption[] = [
  { minutes: 15, label: '15m', hint: 'Gentle start' },
  { minutes: 25, label: '25m', hint: 'Classic focus' },
  { minutes: 45, label: '45m', hint: 'Deep study' },
];

export const MIN_LOGGABLE_FOCUS_SECONDS = 60;
export const MAX_FOCUS_SESSION_SECONDS = 4 * 60 * 60; // 4 hours max single block

/**
 * Formats seconds cleanly as MM:SS (or H:MM:SS if >= 1 hour) for tabular-nums readout.
 */
export function formatTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Formats a minute duration cleanly (e.g., 95 -> "1h 35m", 25 -> "25m", 0 -> "0m").
 */
export function formatFocusMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe === 0) return '0m';
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/**
 * Computes a calm, non-judgmental Planned vs. Actual daily comparison.
 * Compares total scheduled Time Block minutes vs. logged Focus Session minutes.
 */
export function computePlannedVsActual(
  date: string,
  blocks: readonly TimeBlock[],
  sessions: readonly FocusSessionRecord[]
): PlannedVsActualReport {
  const plannedMinutes = blocks.reduce(
    (sum, b) => sum + Math.max(0, b.endMinute - b.startMinute),
    0
  );
  const completedBlocksCount = blocks.filter((b) => b.isCompleted).length;
  const actualSeconds = sessions.reduce((sum, s) => sum + Math.max(0, s.durationSeconds), 0);
  const actualMinutes = Math.round(actualSeconds / 60);
  const ratioPct =
    plannedMinutes > 0
      ? Math.min(200, Math.round((actualMinutes / plannedMinutes) * 100))
      : actualMinutes > 0
        ? 100
        : 0;

  let tone: PlannedVsActualReport['tone'];
  let summary: string;

  if (plannedMinutes === 0 && actualMinutes === 0) {
    tone = 'open';
    summary =
      'No time blocks or focus sessions logged yet. Keep the day light or add a single gentle block.';
  } else if (plannedMinutes === 0 && actualMinutes > 0) {
    tone = 'steady';
    summary = `You carved out ${formatFocusMinutes(actualMinutes)} of focused time across ${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'} today.`;
  } else if (actualMinutes === 0 && completedBlocksCount > 0) {
    tone = 'steady';
    summary = `${completedBlocksCount} of ${blocks.length} planned time ${blocks.length === 1 ? 'block' : 'blocks'} checked off — great flow even without running the timer.`;
  } else if (actualMinutes === 0) {
    tone = 'open';
    summary = `${formatFocusMinutes(plannedMinutes)} planned across ${blocks.length} ${blocks.length === 1 ? 'block' : 'blocks'}. Tap Start whenever you want a gentle timer beside your plan.`;
  } else if (ratioPct >= 80 && ratioPct <= 125) {
    tone = 'steady';
    summary = `Balanced pace: ${formatFocusMinutes(actualMinutes)} focused alongside ${formatFocusMinutes(plannedMinutes)} planned today.`;
  } else if (ratioPct > 125) {
    tone = 'gentle';
    summary = `Deep focus day (${formatFocusMinutes(actualMinutes)} logged vs ${formatFocusMinutes(plannedMinutes)} planned) — remember to take a breather and hydrate.`;
  } else {
    tone = 'gentle';
    summary = `${formatFocusMinutes(actualMinutes)} focused out of ${formatFocusMinutes(plannedMinutes)} planned — every quiet block counts, and tomorrow is always fresh.`;
  }

  return {
    date,
    plannedMinutes,
    actualMinutes,
    sessionsCount: sessions.length,
    completedBlocksCount,
    totalBlocksCount: blocks.length,
    ratioPct,
    tone,
    summary,
  };
}
