/**
 * Pure Menstrual Cycle phase & calendar calculator (R-43, ADR-020, ADR-023).
 * Zero network, zero storage, zero browser APIs.
 *
 * Non-medical personal wellness estimator — never provides medical diagnosis or fertility guarantees.
 */

import { addCalendarDays, diffCalendarDays } from './dates';

export type CyclePhase = 'Menstrual' | 'Follicular' | 'Ovulatory' | 'Luteal';

export interface CycleSettingsInput {
  trackingEnabled: boolean;
  avgCycleLength: number; // 20..45, default 28
  avgPeriodLength: number; // 2..10, default 5
  consentAcceptedAt?: string | null;
}

export interface CycleLogInput {
  id: string;
  periodStartDate: string; // YYYY-MM-DD
  periodEndDate?: string | null;
}

export interface CyclePhaseStatus {
  trackingEnabled: boolean;
  hasLogs: boolean;
  cycleDay: number | null;
  phase: CyclePhase | null;
  /** Calm human summary of the phase when Discrete Mode is OFF. */
  phaseCue: string;
  /** Neutral label shown on Overview when Discrete Mode is ON (ADR-023). */
  discreteLabel: string;
  lastPeriodStart: string | null;
  nextPeriodDate: string | null;
  daysUntilNextPeriod: number | null;
  isPeriodActive: boolean;
  avgCycleLength: number;
  avgPeriodLength: number;
}

export interface CycleCalendarDayInfo {
  date: string;
  cycleDay: number | null;
  phase: CyclePhase | null;
  isLoggedPeriod: boolean;
  isPredictedPeriod: boolean;
}

export const CYCLE_NON_MEDICAL_DISCLAIMER =
  'Personal wellness & planning guide only — not medical advice, diagnosis, or contraception.';

export function clampCycleLength(value: number): number {
  if (!Number.isFinite(value)) return 28;
  return Math.max(20, Math.min(45, Math.round(value)));
}

export function clampPeriodLength(value: number): number {
  if (!Number.isFinite(value)) return 5;
  return Math.max(2, Math.min(10, Math.round(value)));
}

export function getDiscreteCycleLabel(phase: CyclePhase | null): string {
  switch (phase) {
    case 'Menstrual':
      return 'Rest day · Gentle pace';
    case 'Follicular':
      return 'Fresh energy · Good focus';
    case 'Ovulatory':
      return 'Peak energy · Strong momentum';
    case 'Luteal':
      return 'Steady pace · Wind-down care';
    default:
      return 'Check-in ready';
  }
}

export function getCyclePhaseCue(phase: CyclePhase | null): string {
  switch (phase) {
    case 'Menstrual':
      return 'Energy is naturally softer right now. Keep tasks light and protect rest.';
    case 'Follicular':
      return 'Energy is rising — a great window for starting fresh projects and deep study.';
    case 'Ovulatory':
      return 'Peak clarity and social energy — ideal for presentations, errands, or big milestones.';
    case 'Luteal':
      return 'Steady focus for wrapping things up, then ease off as your next cycle approaches.';
    default:
      return 'Log your latest period start date to see your gentle phase estimate.';
  }
}

/**
 * Classifies a 1-based cycle day into one of the four phases for a custom cycle length (20..45)
 * and period length (2..10).
 *
 * Standard biological phase pacing:
 * - Menstrual: Day 1 .. avgPeriodLength
 * - Ovulatory window: centered around `ovulationDay = max(avgPeriodLength + 2, avgCycleLength - 14)` (3-day window: ovulationDay - 1 .. ovulationDay + 1)
 * - Follicular: between end of Menstrual and start of Ovulatory
 * - Luteal: after Ovulatory until end of cycle
 */
export function classifyCycleDayPhase(
  cycleDay: number,
  avgCycleLength: number,
  avgPeriodLength: number
): CyclePhase {
  const safeCycle = clampCycleLength(avgCycleLength);
  const safePeriod = Math.min(clampPeriodLength(avgPeriodLength), safeCycle - 6);
  const normalizedDay = ((Math.max(1, Math.round(cycleDay)) - 1) % safeCycle) + 1;

  if (normalizedDay <= safePeriod) {
    return 'Menstrual';
  }

  const ovulationDay = Math.max(safePeriod + 2, safeCycle - 14);
  const ovulatoryStart = Math.max(safePeriod + 1, ovulationDay - 1);
  const ovulatoryEnd = Math.min(safeCycle - 1, ovulationDay + 1);

  if (normalizedDay < ovulatoryStart) {
    return 'Follicular';
  }
  if (normalizedDay <= ovulatoryEnd) {
    return 'Ovulatory';
  }
  return 'Luteal';
}

/** Computes the current cycle day, phase, and next predicted period for a target calendar date. */
export function computeCycleStatus(
  targetDate: string,
  settings: CycleSettingsInput,
  logs: readonly CycleLogInput[]
): CyclePhaseStatus {
  const avgCycleLength = clampCycleLength(settings.avgCycleLength);
  const avgPeriodLength = clampPeriodLength(settings.avgPeriodLength);

  if (!settings.trackingEnabled) {
    return {
      trackingEnabled: false,
      hasLogs: logs.length > 0,
      cycleDay: null,
      phase: null,
      phaseCue: 'Menstrual cycle tracking is off. Turn it on anytime to sync your energy & planning.',
      discreteLabel: 'Check-in ready',
      lastPeriodStart: null,
      nextPeriodDate: null,
      daysUntilNextPeriod: null,
      isPeriodActive: false,
      avgCycleLength,
      avgPeriodLength,
    };
  }

  const sorted = [...logs]
    .filter((l) => l.periodStartDate <= targetDate)
    .sort((a, b) => (a.periodStartDate < b.periodStartDate ? 1 : -1));

  if (sorted.length === 0) {
    return {
      trackingEnabled: true,
      hasLogs: false,
      cycleDay: null,
      phase: null,
      phaseCue: getCyclePhaseCue(null),
      discreteLabel: getDiscreteCycleLabel(null),
      lastPeriodStart: null,
      nextPeriodDate: null,
      daysUntilNextPeriod: null,
      isPeriodActive: false,
      avgCycleLength,
      avgPeriodLength,
    };
  }

  const latest = sorted[0];
  const elapsedDays = diffCalendarDays(latest.periodStartDate, targetDate);
  const rawCycleDay = elapsedDays + 1;

  // Check if explicitly inside a logged period start..end window
  const loggedPeriodActive =
    latest.periodEndDate != null
      ? targetDate >= latest.periodStartDate && targetDate <= latest.periodEndDate
      : rawCycleDay >= 1 && rawCycleDay <= avgPeriodLength;

  // Compute observed cycle day wrapped if user hasn't logged a late period yet (keeps estimates smooth)
  const phase = loggedPeriodActive
    ? 'Menstrual'
    : classifyCycleDayPhase(rawCycleDay, avgCycleLength, avgPeriodLength);

  // Next predicted period is the next multiple of avgCycleLength strictly after targetDate
  const cyclesPassed = Math.max(1, Math.floor(elapsedDays / avgCycleLength) + 1);
  const nextPeriodDate = addCalendarDays(latest.periodStartDate, cyclesPassed * avgCycleLength);
  const daysUntilNextPeriod = diffCalendarDays(targetDate, nextPeriodDate);

  return {
    trackingEnabled: true,
    hasLogs: true,
    cycleDay: rawCycleDay,
    phase,
    phaseCue: getCyclePhaseCue(phase),
    discreteLabel: getDiscreteCycleLabel(phase),
    lastPeriodStart: latest.periodStartDate,
    nextPeriodDate,
    daysUntilNextPeriod,
    isPeriodActive: loggedPeriodActive,
    avgCycleLength,
    avgPeriodLength,
  };
}

/** Builds a day-by-day phase map for a specific YYYY-MM month (1..12) for the Energy & Cycle calendar. */
export function buildCycleCalendarMap(
  year: number,
  month: number,
  settings: CycleSettingsInput,
  logs: readonly CycleLogInput[]
): CycleCalendarDayInfo[] {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  const results: CycleCalendarDayInfo[] = [];

  const avgCycleLength = clampCycleLength(settings.avgCycleLength);
  const avgPeriodLength = clampPeriodLength(settings.avgPeriodLength);
  const allSortedDesc = [...logs].sort((a, b) =>
    a.periodStartDate < b.periodStartDate ? 1 : -1
  );

  for (let day = 1; day <= daysInMonth; day++) {
    const dd = String(day).padStart(2, '0');
    const dateStr = `${year}-${mm}-${dd}`;

    if (!settings.trackingEnabled || allSortedDesc.length === 0) {
      results.push({
        date: dateStr,
        cycleDay: null,
        phase: null,
        isLoggedPeriod: false,
        isPredictedPeriod: false,
      });
      continue;
    }

    const isLoggedPeriod = logs.some((log) => {
      const end = log.periodEndDate || addCalendarDays(log.periodStartDate, avgPeriodLength - 1);
      return dateStr >= log.periodStartDate && dateStr <= end;
    });

    const status = computeCycleStatus(dateStr, settings, logs);
    const isPredictedPeriod =
      !isLoggedPeriod && status.cycleDay != null && status.cycleDay > avgCycleLength && ((status.cycleDay - 1) % avgCycleLength) < avgPeriodLength;

    results.push({
      date: dateStr,
      cycleDay: status.cycleDay,
      phase: status.phase,
      isLoggedPeriod,
      isPredictedPeriod,
    });
  }

  return results;
}
