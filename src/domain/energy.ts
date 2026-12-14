/**
 * Pure Sleep Quality, Energy Capacity, and Deterministic Day Plan calculators (R-45, ADR-018).
 * Zero network, zero storage, zero browser APIs.
 */

import { addCalendarDays } from './dates';
import type { CyclePhase } from './cycle';

export type EnergyLevel = 'rest' | '30' | '50' | '100';

export type WeatherKind = 'Sunny' | 'Partly Cloudy' | 'Cloudy' | 'Rainy' | 'Stormy' | 'Breezy';

export const CANONICAL_MOODS = [
  'Happy',
  'Calm',
  'Excited',
  'Grateful',
  'Inspired',
  'Tired',
  'Anxious',
  'Sad',
  'Frustrated',
  'Yearning',
] as const;

export type CanonicalMood = (typeof CANONICAL_MOODS)[number];

export const WEATHER_OPTIONS: readonly WeatherKind[] = [
  'Sunny',
  'Partly Cloudy',
  'Cloudy',
  'Rainy',
  'Stormy',
  'Breezy',
];

export interface SleepQualityGuide {
  band: 'short' | 'light' | 'sweet_spot' | 'long' | 'unlogged';
  label: string;
  shortHint: string;
  tone: 'alert' | 'warning' | 'secondary' | 'primary' | 'muted';
  hoursFormatted: string;
}

export interface EnergyPreset {
  level: EnergyLevel;
  label: string;
  shortLabel: string;
  baseCapacityMinutes: number;
  description: string;
}

export const ENERGY_PRESETS: readonly EnergyPreset[] = [
  {
    level: 'rest',
    label: 'Rest Mode',
    shortLabel: 'Rest',
    baseCapacityMinutes: 30,
    description: 'Low battery — keep only one tiny essential and rest guilt-free.',
  },
  {
    level: '30',
    label: 'Gentle 30%',
    shortLabel: '30%',
    baseCapacityMinutes: 90,
    description: 'Light focus — 1 to 2 small wins with generous breaks.',
  },
  {
    level: '50',
    label: 'Steady 50%',
    shortLabel: '50%',
    baseCapacityMinutes: 180,
    description: 'Balanced pace — a comfortable 3-hour focus budget.',
  },
  {
    level: '100',
    label: 'Full 100%',
    shortLabel: '100%',
    baseCapacityMinutes: 300,
    description: 'Clear and charged — great day for deep work and big goals.',
  },
];

/**
 * Minutes asleep between a bedtime and a wake-up time (HH:MM, 24h), crossing midnight when
 * needed. Null when either is missing or invalid, or the span is under 15 minutes or over 18 hours.
 */
export function sleepMinutesBetween(bedtime: string, wakeTime: string): number | null {
  const parse = (t: string) => {
    const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(t.trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const bed = parse(bedtime);
  const wake = parse(wakeTime);
  if (bed == null || wake == null) return null;
  const minutes = (wake - bed + 1440) % 1440;
  return minutes >= 15 && minutes <= 18 * 60 ? minutes : null;
}

export function formatSleepDuration(sleepMinutes: number | null | undefined): string {
  if (sleepMinutes == null || !Number.isFinite(sleepMinutes) || sleepMinutes <= 0) {
    return 'Not logged';
  }
  const safe = Math.round(sleepMinutes);
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

/**
 * Color-coded Sleep Quality Guide (PRD §4.3):
 * - < 5.5h (< 330m): Short sleep — protect recovery
 * - 5.5h – 6.9h (330..419m): Light sleep — gentle pace
 * - 7.0h – 9.0h (420..540m): Restorative sweet spot
 * - > 9.0h (> 540m): Extra recovery sleep
 */
export function classifySleepQuality(sleepMinutes: number | null | undefined): SleepQualityGuide {
  if (sleepMinutes == null || !Number.isFinite(sleepMinutes) || sleepMinutes <= 0) {
    return {
      band: 'unlogged',
      label: 'No sleep logged yet',
      shortHint: 'Add your sleep hours or import a Huawei Health screenshot.',
      tone: 'muted',
      hoursFormatted: '—',
    };
  }

  const mins = Math.round(sleepMinutes);
  const hoursFormatted = formatSleepDuration(mins);

  if (mins < 330) {
    return {
      band: 'short',
      label: 'Short Sleep (< 5.5h)',
      shortHint: 'Keep today extra gentle — lower your focus load and rest early.',
      tone: 'alert',
      hoursFormatted,
    };
  }
  if (mins < 420) {
    return {
      band: 'light',
      label: 'Light Sleep (5.5–6.9h)',
      shortHint: 'A bit short of your sweet spot — pace your blocks with breaks.',
      tone: 'warning',
      hoursFormatted,
    };
  }
  if (mins <= 540) {
    return {
      band: 'sweet_spot',
      label: 'Sweet Spot (7–9h)',
      shortHint: 'Well rested — steady clarity for your Top 3 priorities.',
      tone: 'secondary',
      hoursFormatted,
    };
  }
  return {
    band: 'long',
    label: 'Deep Recovery (> 9h)',
    shortHint: 'Your body took extra recovery time — ease smoothly into the day.',
    tone: 'primary',
    hoursFormatted,
  };
}

/**
 * Deterministic daily focus capacity calculation (R-45).
 * Combines chosen energy level, sleep duration, and optional cycle phase.
 */
export function computeDailyFocusCapacityMinutes(input: {
  energyLevel?: EnergyLevel | null;
  sleepMinutes?: number | null;
  cyclePhase?: CyclePhase | null;
}): number {
  const level = input.energyLevel ?? '50';
  const preset = ENERGY_PRESETS.find((p) => p.level === level) ?? ENERGY_PRESETS[2];
  let capacity = preset.baseCapacityMinutes;

  // Sleep adjustments
  if (input.sleepMinutes != null && Number.isFinite(input.sleepMinutes) && input.sleepMinutes > 0) {
    if (input.sleepMinutes < 330) {
      capacity = Math.round(capacity * 0.65);
    } else if (input.sleepMinutes < 420) {
      capacity = Math.round(capacity * 0.85);
    } else if (input.sleepMinutes >= 450 && input.sleepMinutes <= 540 && level !== 'rest') {
      capacity = Math.round(capacity * 1.05);
    }
  }

  // Gentle cycle phase adjustment (non-medical planning hint)
  if (input.cyclePhase === 'Menstrual') {
    capacity = Math.round(capacity * 0.8);
  } else if (input.cyclePhase === 'Luteal') {
    capacity = Math.round(capacity * 0.92);
  } else if (input.cyclePhase === 'Ovulatory' && level !== 'rest') {
    capacity = Math.round(capacity * 1.05);
  }

  // Always snap to clean 15-minute increments with a safe floor of 20m and ceiling of 360m
  const clamped = Math.max(20, Math.min(360, capacity));
  return Math.round(clamped / 15) * 15 || 30;
}

export interface DayPlanTaskCandidate {
  id: string;
  title: string;
  priority: 'very_high' | 'high' | 'medium' | 'low';
  estimatedMinutes?: number | null;
  isTopThree?: boolean;
  dueDate?: string | null;
}

export interface SuggestedDeferral {
  taskId: string;
  title: string;
  suggestedDate: string;
  reason: string;
}

export interface SuggestedTimeBlock {
  taskId?: string | null;
  title: string;
  startMinute: number;
  endMinute: number;
  priority: 'very_high' | 'high' | 'medium' | 'low';
}

export interface DayPlanProposal {
  date: string;
  recommendedCapacityMinutes: number;
  energyContext: string;
  summary: string;
  gentleHabitFocus: string;
  suggestedTop3TaskIds: string[];
  suggestedDeferrals: SuggestedDeferral[];
  suggestedBlocks: SuggestedTimeBlock[];
  source: 'groq' | 'gemini' | 'deterministic';
  disclaimer: string;
}

const PRIORITY_WEIGHT: Record<DayPlanTaskCandidate['priority'], number> = {
  very_high: 4,
  high: 3,
  medium: 2,
  low: 1,
};

/**
 * Deterministic fallback Energy Day Coach plan (works offline or without GEMINI_API_KEY,
 * and also serves as the grounded baseline for Gemini refinement).
 */
export function buildDeterministicDayPlan(input: {
  date: string;
  energyLevel?: EnergyLevel | null;
  sleepMinutes?: number | null;
  cyclePhase?: CyclePhase | null;
  cycleDay?: number | null;
  discreteMode?: boolean;
  tasks: readonly DayPlanTaskCandidate[];
}): DayPlanProposal {
  const capacity = computeDailyFocusCapacityMinutes({
    energyLevel: input.energyLevel,
    sleepMinutes: input.sleepMinutes,
    cyclePhase: input.cyclePhase,
  });

  const level = input.energyLevel ?? '50';
  const preset = ENERGY_PRESETS.find((p) => p.level === level) ?? ENERGY_PRESETS[2];
  const sleepPart =
    input.sleepMinutes && input.sleepMinutes > 0
      ? `${formatSleepDuration(input.sleepMinutes)} sleep`
      : 'Sleep not logged';
  const cyclePart =
    input.cyclePhase && !input.discreteMode
      ? ` · ${input.cyclePhase}${input.cycleDay ? ` Day ${input.cycleDay}` : ''}`
      : '';
  const energyContext = `${preset.label} · ${sleepPart}${cyclePart}`;

  // Rank tasks: Top 3 flag first, then priority, then earliest due date
  const ranked = [...input.tasks].sort((a, b) => {
    if (Boolean(a.isTopThree) !== Boolean(b.isTopThree)) return a.isTopThree ? -1 : 1;
    const pDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
    if (pDiff !== 0) return pDiff;
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return 0;
  });

  const maxTopCount = level === 'rest' ? 1 : level === '30' ? 2 : 3;
  const topTasks: DayPlanTaskCandidate[] = [];
  const deferredTasks: DayPlanTaskCandidate[] = [];
  let usedMinutes = 0;

  for (const task of ranked) {
    const est = Math.max(15, Math.min(120, task.estimatedMinutes || 30));
    if (topTasks.length < maxTopCount && usedMinutes + est <= capacity + 15) {
      topTasks.push(task);
      usedMinutes += est;
    } else if (ranked.length > maxTopCount) {
      deferredTasks.push(task);
    }
  }

  // Schedule gentle blocks starting at 9:30 AM (570) or 10:00 AM (600) for rest days
  let cursor = level === 'rest' || level === '30' ? 600 : 570;
  const suggestedBlocks: SuggestedTimeBlock[] = topTasks.map((task) => {
    const dur = Math.max(20, Math.min(90, task.estimatedMinutes || (level === 'rest' ? 25 : 45)));
    const block: SuggestedTimeBlock = {
      taskId: task.id,
      title: task.title,
      startMinute: cursor,
      endMinute: Math.min(1380, cursor + dur),
      priority: task.priority,
    };
    cursor += dur + 20; // Always include a 20-minute breather between blocks
    return block;
  });

  const deferDays = input.cyclePhase === 'Menstrual' ? 2 : 1;
  const deferTarget = addCalendarDays(input.date, deferDays);
  const suggestedDeferrals: SuggestedDeferral[] = deferredTasks.slice(0, 3).map((t) => ({
    taskId: t.id,
    title: t.title,
    suggestedDate: deferTarget,
    reason:
      level === 'rest' || level === '30'
        ? 'Protects today’s lighter energy budget'
        : 'Keeps today focused on your Top 3 without overwhelm',
  }));

  const summary =
    level === 'rest'
      ? 'Today is a rest-first day. Pick just one tiny must-do, hydrate well, and let the rest wait.'
      : level === '30'
        ? `Aim for about ${formatSleepDuration(capacity)} of gentle focus across ${topTasks.length || 1} key win${topTasks.length === 1 ? '' : 's'}, with plenty of breathing room.`
        : level === '50'
          ? `You have a steady ${formatSleepDuration(capacity)} focus window today — clear your Top ${topTasks.length || 3} and save extra errands for later.`
          : `You’re well-charged with ${formatSleepDuration(capacity)} of deep focus capacity — tackle your highest-priority block first while momentum is fresh.`;

  const gentleHabitFocus =
    level === 'rest' || level === '30'
      ? 'Just water, gentle stretching, and an early wind-down count as a full win today.'
      : 'Stack one easy 5-minute habit right after your morning focus block to keep your streak warm.';

  return {
    date: input.date,
    recommendedCapacityMinutes: capacity,
    energyContext,
    summary,
    gentleHabitFocus,
    suggestedTop3TaskIds: topTasks.map((t) => t.id),
    suggestedDeferrals,
    suggestedBlocks,
    source: 'deterministic',
    disclaimer: 'Personal planning helper only — not medical advice.',
  };
}

export interface EnergyLogSummaryInput {
  logDate: string;
  sleepMinutes?: number | null;
  energyLevel?: EnergyLevel | null;
  mood?: string | null;
  weather?: string | null;
}

export interface PersonalPatternStats {
  daysTracked: number;
  avgSleepMinutes: number | null;
  sweetSpotSleepDays: number;
  moodCounts: Record<string, number>;
  weatherCounts: Record<string, number>;
  topMood: string | null;
  topWeather: string | null;
  highEnergyDaysCount: number;
  restDaysCount: number;
  highlights: string[];
}

/**
 * @param checkinMoodsByDate Mood labels ticked in the night check-in, by date (ADR-034).
 *   They are the day's moods; an older picker mood on the log only counts for days
 *   without check-in moods, so past history is kept.
 */
export function computePersonalPatternStats(
  logs: readonly EnergyLogSummaryInput[],
  checkinMoodsByDate: Readonly<Record<string, readonly string[]>> = {}
): PersonalPatternStats {
  const sleepValues = logs
    .map((l) => l.sleepMinutes)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  const avgSleepMinutes =
    sleepValues.length > 0
      ? Math.round(sleepValues.reduce((acc, v) => acc + v, 0) / sleepValues.length)
      : null;

  const sweetSpotSleepDays = sleepValues.filter((m) => m >= 420 && m <= 540).length;

  const moodCounts: Record<string, number> = {};
  const weatherCounts: Record<string, number> = {};
  let highEnergyDaysCount = 0;
  let restDaysCount = 0;

  const logDates = new Set(logs.map((l) => l.logDate));
  for (const [date, moods] of Object.entries(checkinMoodsByDate)) {
    for (const mood of moods) moodCounts[mood] = (moodCounts[mood] || 0) + 1;
    if (moods.length > 0) logDates.add(date);
  }

  for (const log of logs) {
    const fromCheckin = checkinMoodsByDate[log.logDate]?.length ?? 0;
    if (log.mood && fromCheckin === 0) {
      moodCounts[log.mood] = (moodCounts[log.mood] || 0) + 1;
    }
    if (log.weather) {
      weatherCounts[log.weather] = (weatherCounts[log.weather] || 0) + 1;
    }
    if (log.energyLevel === '100') highEnergyDaysCount += 1;
    if (log.energyLevel === 'rest' || log.energyLevel === '30') restDaysCount += 1;
  }

  const topMood =
    Object.entries(moodCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const topWeather =
    Object.entries(weatherCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const highlights: string[] = [];
  if (avgSleepMinutes != null) {
    highlights.push(
      `Average sleep over ${sleepValues.length} logged day${sleepValues.length === 1 ? '' : 's'} is ${formatSleepDuration(avgSleepMinutes)} (${sweetSpotSleepDays} in the 7–9h sweet spot).`
    );
  }
  if (topMood) {
    highlights.push(
      `Your most frequent check-in mood was ${topMood} (${moodCounts[topMood]} day${moodCounts[topMood] === 1 ? '' : 's'}).`
    );
  }
  if (highEnergyDaysCount > 0 || restDaysCount > 0) {
    highlights.push(
      `You logged ${highEnergyDaysCount} full-energy day${highEnergyDaysCount === 1 ? '' : 's'} and ${restDaysCount} gentler rest/30% day${restDaysCount === 1 ? '' : 's'}.`
    );
  }
  if (highlights.length === 0) {
    highlights.push(
      'Log a few days of sleep, energy, and mood to unlock personal pacing insights.'
    );
  }

  return {
    daysTracked: logDates.size,
    avgSleepMinutes,
    sweetSpotSleepDays,
    moodCounts,
    weatherCounts,
    topMood,
    topWeather,
    highEnergyDaysCount,
    restDaysCount,
    highlights,
  };
}
