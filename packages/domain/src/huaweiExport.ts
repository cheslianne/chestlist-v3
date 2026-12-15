/**
 * Pure reader for the REAL Huawei Health "Request your data" export (Privacy Center ZIP).
 *
 * The export holds ~60+ JSON files and can exceed 200 MB, far beyond the import endpoint's 5 MB cap,
 * so the browser feeds each file's records into this accumulator and uploads only the small
 * per-day summary it produces (data minimization, RA 10173). Zero I/O: no fetch, DOM, or Supabase.
 *
 * Record shapes handled (verified against a real Dec 2026 export):
 * - Health detail data:      { type, samplePoints: [{ key, startTime, endTime, value }] }
 *     300002 SPORT_GOAL_ACHIEVEMENT_DATA → value.stepUserValue (official daily step total)
 *     9      PROFESSIONAL_SLEEP_DEEP | _SHALLOW | _DREAM | _WAKE (| _NOON naps, ignored)
 *     500024 RESTING_HEART_RATE → value.restBpm
 *     500026 STRESS → value.stressScore
 * - Sport per minute merged: { recordDay, sportDataUserData: [{ sportBasicInfos: [{ steps }] }] }
 *     (fallback daily steps when the official goal record is missing)
 * - Motion path detail data: { type: 30001, summaryData: { sportType, totalTime, totalDistance, ... } }
 *     recorded workouts (outdoor walks, runs, hikes, rides)
 */

import type { FitnessActivityKind } from './types.ts';

export const HUAWEI_SUMMARY_FORMAT = 'chestlist-huawei-summary';
export const HUAWEI_SUMMARY_VERSION = 1;
export const MAX_SUMMARY_DAYS = 400;
export const MAX_SUMMARY_ACTIVITIES = 2000;

/** Health detail data types worth parsing; every other type is skipped without JSON.parse. */
export const HUAWEI_WANTED_HEALTH_TYPES = [9, 300002, 500024, 500026] as const;

export type { FitnessActivityKind };

export interface HuaweiSummaryDay {
  date: string; // YYYY-MM-DD (Asia/Manila)
  steps?: number;
  sleepMinutes?: number;
  bedtime?: string; // HH:MM
  wakeTime?: string; // HH:MM
  deepMin?: number;
  lightMin?: number;
  remMin?: number;
  awakeMin?: number;
  restingHr?: number;
  stressScore?: number;
}

export interface HuaweiSummaryActivity {
  externalId: string;
  date: string; // YYYY-MM-DD (Asia/Manila) of the start time
  kind: FitnessActivityKind;
  startAt: string; // ISO timestamp
  durationMinutes: number;
  distanceMeters: number | null;
  steps: number | null;
}

export interface HuaweiExportSummary {
  format: typeof HUAWEI_SUMMARY_FORMAT;
  version: typeof HUAWEI_SUMMARY_VERSION;
  range: { from: string; to: string } | null;
  days: HuaweiSummaryDay[];
  activities: HuaweiSummaryActivity[];
}

/** Huawei `summaryData.sportType` → Chestlist activity kind. Unknown types stay `other`. */
const SPORT_TYPE_KINDS: Record<number, FitnessActivityKind> = {
  257: 'walk', // Outdoor walking
  142: 'walk', // Walking machine
  282: 'hike',
  258: 'run', // Outdoor running
  264: 'run', // Indoor running
  280: 'run', // Trail run
  259: 'cycle', // Outdoor cycling
  265: 'cycle', // Indoor cycling
};

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const SLEEP_SESSION_GAP_MS = 60 * 60 * 1000;
const MIN_MAIN_SLEEP_MINUTES = 60;

const SLEEP_STAGE_KEYS: Record<string, keyof SleepStageTotals> = {
  PROFESSIONAL_SLEEP_DEEP: 'deep',
  PROFESSIONAL_SLEEP_SHALLOW: 'light',
  PROFESSIONAL_SLEEP_DREAM: 'rem',
  PROFESSIONAL_SLEEP_WAKE: 'awake',
};

interface SleepStageTotals {
  deep: number;
  light: number;
  rem: number;
  awake: number;
}

interface SleepSegment {
  startMs: number;
  endMs: number;
  stage: keyof SleepStageTotals;
}

function toNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function parseValueObject(val: unknown): Record<string, unknown> | null {
  if (isRecord(val)) return val;
  if (typeof val !== 'string' || !val.trim().startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(val);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function toManilaDate(ms: number): string {
  return new Date(ms + MANILA_OFFSET_MS).toISOString().slice(0, 10);
}

function toManilaHHMM(ms: number): string {
  return new Date(ms + MANILA_OFFSET_MS).toISOString().slice(11, 16);
}

function compactDayToIso(raw: unknown): string | null {
  const n = toNumber(raw);
  if (n == null || !Number.isInteger(n) || n < 20180101 || n > 21001231) return null;
  const s = String(n);
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

/**
 * Cheap pre-check on a raw file's text: returns the Health detail `type` of the first record, or
 * null when it can't tell. Each Health detail file holds a single type, so the browser can skip
 * the large heart-rate files (often 50 MB+) without parsing them.
 */
export function peekHealthDetailType(fileText: string): number | null {
  const head = fileText.slice(0, 20000);
  if (!head.includes('"samplePoints"')) return null;
  const match = head.match(/"type"\s*:\s*(\d+)/);
  return match ? Number(match[1]) : null;
}

export function shouldParseHealthDetailFile(fileText: string): boolean {
  const type = peekHealthDetailType(fileText);
  if (type == null) return true;
  return (HUAWEI_WANTED_HEALTH_TYPES as readonly number[]).includes(type);
}

export type HuaweiSleepStage = keyof SleepStageTotals;

export interface HuaweiExportAccumulator {
  /** Raw records from the "Request your data" export files. */
  addRecords(records: unknown): void;
  /** Health Kit cloud samples (see `parseHuaweiCloudSamples` in `huawei.ts`). */
  addStepDelta(startMs: number, endMs: number, steps: number): void;
  addSleepSegment(startMs: number, endMs: number, stage: HuaweiSleepStage): void;
  addRestingHr(atMs: number, bpm: number): void;
  addStress(atMs: number, score: number): void;
  finish(): HuaweiExportSummary;
}

export function createHuaweiExportAccumulator(): HuaweiExportAccumulator {
  const officialSteps = new Map<string, number>();
  const minuteSteps = new Map<string, number>();
  const seenMinuteKeys = new Set<string>();
  const restingHr = new Map<string, number[]>();
  const stress = new Map<string, number[]>();
  const sleepSegments = new Map<string, SleepSegment>();
  const activities = new Map<string, HuaweiSummaryActivity>();

  const pushValue = (map: Map<string, number[]>, date: string, value: number) => {
    const list = map.get(date);
    if (list) list.push(value);
    else map.set(date, [value]);
  };

  const addSleepSegment = (startMs: number, endMs: number, stage: HuaweiSleepStage) => {
    if (!(endMs > startMs)) return;
    sleepSegments.set(`${startMs}:${stage}`, { startMs, endMs, stage });
  };

  const addRestingHr = (atMs: number, bpm: number) => {
    if (bpm >= 30 && bpm <= 220) pushValue(restingHr, toManilaDate(atMs), bpm);
  };

  const addStress = (atMs: number, score: number) => {
    if (score >= 1 && score <= 100) pushValue(stress, toManilaDate(atMs), score);
  };

  const addStepDelta = (startMs: number, endMs: number, steps: number) => {
    if (!(steps > 0) || steps > 200000) return;
    const key = `cloud:${startMs}:${endMs}`;
    if (seenMinuteKeys.has(key)) return;
    seenMinuteKeys.add(key);
    const date = toManilaDate(startMs);
    minuteSteps.set(date, (minuteSteps.get(date) ?? 0) + Math.round(steps));
  };

  const addHealthDetail = (rec: Record<string, unknown>) => {
    const type = toNumber(rec.type);
    const points = Array.isArray(rec.samplePoints) ? rec.samplePoints : [];
    for (const pt of points) {
      if (!isRecord(pt)) continue;
      const startMs = toNumber(pt.startTime);
      const endMs = toNumber(pt.endTime);
      if (endMs == null) continue;
      const key = typeof pt.key === 'string' ? pt.key : '';

      if (type === 300002 || key === 'SPORT_GOAL_ACHIEVEMENT_DATA') {
        const steps = toNumber(parseValueObject(pt.value)?.stepUserValue);
        if (steps == null || steps < 0 || steps > 200000) continue;
        // The daily goal record spans the whole Manila day; use its end to pick the date.
        const date = toManilaDate(endMs);
        officialSteps.set(date, Math.max(officialSteps.get(date) ?? 0, Math.round(steps)));
        continue;
      }

      const stage = SLEEP_STAGE_KEYS[key];
      if (stage && startMs != null) {
        addSleepSegment(startMs, endMs, stage);
        continue;
      }

      if (key === 'RESTING_HEART_RATE') {
        const bpm = toNumber(parseValueObject(pt.value)?.restBpm);
        if (bpm != null) addRestingHr(endMs, bpm);
        continue;
      }

      if (key === 'STRESS') {
        const score = toNumber(parseValueObject(pt.value)?.stressScore);
        if (score != null) addStress(endMs, score);
      }
    }
  };

  const addSportPerMinute = (rec: Record<string, unknown>) => {
    const date = compactDayToIso(rec.recordDay);
    if (!date || !Array.isArray(rec.sportDataUserData)) return;
    for (const minute of rec.sportDataUserData) {
      if (!isRecord(minute)) continue;
      const dedupeKey = `${String(minute.deviceCode)}:${String(minute.startTime)}:${String(minute.sportType)}`;
      if (seenMinuteKeys.has(dedupeKey)) continue;
      seenMinuteKeys.add(dedupeKey);
      const infos = Array.isArray(minute.sportBasicInfos) ? minute.sportBasicInfos : [];
      let steps = 0;
      for (const info of infos) {
        if (isRecord(info)) steps += Math.max(0, toNumber(info.steps) ?? 0);
      }
      if (steps > 0) minuteSteps.set(date, (minuteSteps.get(date) ?? 0) + steps);
    }
  };

  const addMotionPath = (rec: Record<string, unknown>) => {
    const summary = parseValueObject(rec.summaryData);
    if (!summary) return;
    const startMs = toNumber(rec.startTime) ?? toNumber(summary.startTime);
    const totalTimeMs = toNumber(summary.totalTime);
    if (startMs == null || totalTimeMs == null || totalTimeMs <= 0) return;
    const sportType = toNumber(summary.sportType);
    const externalIdRaw = summary.sportId ?? rec.recordId ?? `${startMs}`;
    const distance = toNumber(summary.totalDistance);
    const steps = toNumber(summary.totalSteps);
    const activity: HuaweiSummaryActivity = {
      externalId: String(externalIdRaw).slice(0, 120),
      date: toManilaDate(startMs),
      kind: (sportType != null && SPORT_TYPE_KINDS[sportType]) || 'other',
      startAt: new Date(startMs).toISOString(),
      durationMinutes: Math.max(1, Math.round(totalTimeMs / 60000)),
      distanceMeters: distance != null && distance > 0 ? Math.round(distance) : null,
      steps: steps != null && steps > 0 ? Math.round(steps) : null,
    };
    activities.set(activity.externalId, activity);
  };

  const addRecord = (rec: unknown) => {
    if (!isRecord(rec)) return;
    if (Array.isArray(rec.samplePoints)) addHealthDetail(rec);
    else if (Array.isArray(rec.sportDataUserData)) addSportPerMinute(rec);
    else if (rec.summaryData != null) addMotionPath(rec);
  };

  const buildSleepByDate = () => {
    const segments = [...sleepSegments.values()].sort((a, b) => a.startMs - b.startMs);
    const byDate = new Map<string, { startMs: number; endMs: number; totals: SleepStageTotals }>();
    let current: { startMs: number; endMs: number; totals: SleepStageTotals } | null = null;

    const closeSession = () => {
      if (!current) return;
      const asleep = current.totals.deep + current.totals.light + current.totals.rem;
      if (asleep >= MIN_MAIN_SLEEP_MINUTES) {
        const date = toManilaDate(current.endMs);
        const prev = byDate.get(date);
        const prevAsleep = prev ? prev.totals.deep + prev.totals.light + prev.totals.rem : -1;
        if (asleep > prevAsleep) byDate.set(date, current);
      }
      current = null;
    };

    for (const seg of segments) {
      if (!current || seg.startMs - current.endMs > SLEEP_SESSION_GAP_MS) {
        closeSession();
        current = {
          startMs: seg.startMs,
          endMs: seg.endMs,
          totals: { deep: 0, light: 0, rem: 0, awake: 0 },
        };
      }
      current.endMs = Math.max(current.endMs, seg.endMs);
      current.totals[seg.stage] += (seg.endMs - seg.startMs) / 60000;
    }
    closeSession();
    return byDate;
  };

  const average = (list: number[] | undefined): number | undefined =>
    list && list.length > 0 ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : undefined;

  return {
    addStepDelta,
    addSleepSegment,
    addRestingHr,
    addStress,

    addRecords(records: unknown) {
      if (Array.isArray(records)) {
        for (const rec of records) addRecord(rec);
      } else {
        addRecord(records);
      }
    },

    finish(): HuaweiExportSummary {
      const sleepByDate = buildSleepByDate();
      const dates = new Set<string>([
        ...officialSteps.keys(),
        ...minuteSteps.keys(),
        ...sleepByDate.keys(),
        ...restingHr.keys(),
        ...stress.keys(),
      ]);

      const days: HuaweiSummaryDay[] = [];
      for (const date of dates) {
        const day: HuaweiSummaryDay = { date };
        const steps = officialSteps.get(date) ?? minuteSteps.get(date);
        // A zero official total before the watch was worn carries no information; keep real zeros
        // only when the per-minute data agrees there was no movement recorded.
        if (steps != null && (steps > 0 || minuteSteps.has(date))) day.steps = steps;

        const sleep = sleepByDate.get(date);
        if (sleep) {
          const { deep, light, rem, awake } = sleep.totals;
          day.sleepMinutes = Math.round(deep + light + rem);
          day.deepMin = Math.round(deep);
          day.lightMin = Math.round(light);
          day.remMin = Math.round(rem);
          day.awakeMin = Math.round(awake);
          day.bedtime = toManilaHHMM(sleep.startMs);
          day.wakeTime = toManilaHHMM(sleep.endMs);
        }

        const hr = average(restingHr.get(date));
        if (hr != null) day.restingHr = hr;
        const stressAvg = average(stress.get(date));
        if (stressAvg != null) day.stressScore = stressAvg;

        if (Object.keys(day).length > 1) days.push(day);
      }

      days.sort((a, b) => (a.date < b.date ? 1 : -1));
      const keptDays = days.slice(0, MAX_SUMMARY_DAYS);
      const keptActivities = [...activities.values()]
        .sort((a, b) => (a.startAt < b.startAt ? 1 : -1))
        .slice(0, MAX_SUMMARY_ACTIVITIES);

      const allDates = [
        ...keptDays.map((d) => d.date),
        ...keptActivities.map((a) => a.date),
      ].sort();
      return {
        format: HUAWEI_SUMMARY_FORMAT,
        version: HUAWEI_SUMMARY_VERSION,
        range:
          allDates.length > 0 ? { from: allDates[0], to: allDates[allDates.length - 1] } : null,
        days: keptDays,
        activities: keptActivities,
      };
    },
  };
}

/** True for one of Huawei's raw export record shapes (as opposed to a hand-made daily summary). */
export function looksLikeRawHuaweiExport(raw: unknown): boolean {
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (!isRecord(first)) return false;
  if (Array.isArray(first.sportDataUserData)) return true;
  if (first.summaryData != null && first.startTime != null) return true;
  if (!Array.isArray(first.samplePoints)) return false;
  const pt = first.samplePoints[0];
  return isRecord(pt) && typeof pt.key === 'string';
}
