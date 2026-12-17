/**
 * Pure Huawei Health Kit Cloud REST API normalization & OAuth scope constants (ADR-018, ADR-020).
 * Data minimization: read-only scopes for exactly the data Chestlist shows (ADR-047).
 */

import type { SleepStages } from './types.ts';

import {
  createHuaweiExportAccumulator,
  HUAWEI_SUMMARY_FORMAT,
  toManilaDate,
  type HuaweiSleepStage,
  looksLikeRawHuaweiExport,
  MAX_SUMMARY_ACTIVITIES,
  MAX_SUMMARY_DAYS,
  type FitnessActivityKind,
  type HuaweiExportSummary,
  type HuaweiSummaryActivity,
  type HuaweiSummaryDay,
} from './huaweiExport';

export const HUAWEI_OAUTH_AUTHORIZE_URL =
  'https://oauth-login.cloud.huawei.com/oauth2/v3/authorize';
export const HUAWEI_OAUTH_TOKEN_URL = 'https://oauth-login.cloud.huawei.com/oauth2/v3/token';
export const HUAWEI_HEALTHKIT_POLYMERIZE_URL =
  'https://health-api.cloud.huawei.com/healthkit/v1/sampleSet:polymerize';

/** Health Service Kit cloud data types Chestlist reads (all covered by HUAWEI_MIN_SCOPES). */
export const HUAWEI_CLOUD_DATA_TYPES = [
  'com.huawei.continuous.steps.delta',
  'com.huawei.continuous.sleep.fragment',
  'com.huawei.instantaneous.resting_heart_rate',
  'com.huawei.instantaneous.stress',
] as const;

export const HUAWEI_MIN_SCOPES = [
  'https://www.huawei.com/healthkit/sleep.read',
  'https://www.huawei.com/healthkit/step.read',
  'https://www.huawei.com/healthkit/heartrate.read',
  'https://www.huawei.com/healthkit/stress.read',
  // Recorded workouts (walks, runs, rides) incl. their summary stats (distance, steps)
  'https://www.huawei.com/healthkit/activityrecord.read',
  // ADR-047: daily distance and calories, and menstrual period dates (only used with cycle consent).
  // Active hours, intensity, daily summary, goals and achievements scopes are added once their
  // exact URLs are confirmed from the Health Kit console.
  'https://www.huawei.com/healthkit/distance.read',
  'https://www.huawei.com/healthkit/calories.read',
  'https://www.huawei.com/healthkit/reproductive.read',
] as const;

export interface HuaweiNormalizedDayMetrics {
  logDate: string; // YYYY-MM-DD (Asia/Manila)
  sleepMinutes: number | null;
  bedtime: string | null;
  wakeTime: string | null;
  sleepScore: number | null;
  sleepStages: SleepStages | null;
  restingHr: number | null;
  stressScore: number | null;
  steps: number | null;
}

/**
 * Safely normalizes Huawei Health Kit sample values into Chestlist's DailyEnergyLog bounds.
 * Clamps out-of-range or NaN values cleanly so external API anomalies never corrupt storage.
 */
export function normalizeHuaweiDayMetrics(
  raw: Partial<HuaweiNormalizedDayMetrics> & { logDate: string }
): HuaweiNormalizedDayMetrics {
  const clampInt = (val: unknown, min: number, max: number): number | null => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return null;
    const rounded = Math.round(val);
    if (rounded < min || rounded > max) return null;
    return rounded;
  };

  const validTime = (val: unknown): string | null => {
    if (typeof val !== 'string') return null;
    const trimmed = val.trim().slice(0, 5);
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed) ? trimmed : null;
  };

  const stages = raw.sleepStages
    ? {
        deepMin: clampInt(raw.sleepStages.deepMin, 0, 1440) ?? undefined,
        lightMin: clampInt(raw.sleepStages.lightMin, 0, 1440) ?? undefined,
        remMin: clampInt(raw.sleepStages.remMin, 0, 1440) ?? undefined,
        awakeMin: clampInt(raw.sleepStages.awakeMin, 0, 1440) ?? undefined,
      }
    : null;

  const hasAnyStage =
    stages != null &&
    (stages.deepMin != null ||
      stages.lightMin != null ||
      stages.remMin != null ||
      stages.awakeMin != null);

  return {
    logDate: raw.logDate,
    sleepMinutes: clampInt(raw.sleepMinutes, 0, 1440),
    bedtime: validTime(raw.bedtime),
    wakeTime: validTime(raw.wakeTime),
    sleepScore: clampInt(raw.sleepScore, 0, 100),
    sleepStages: hasAnyStage ? stages : null,
    restingHr: clampInt(raw.restingHr, 30, 220),
    stressScore: clampInt(raw.stressScore, 0, 100),
    steps: clampInt(raw.steps, 0, 200000),
  };
}

/**
 * Builds the official Huawei Account Kit OAuth 2.0 consent URL with minimal Health Kit scopes.
 */
export function buildHuaweiAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    scope: HUAWEI_MIN_SCOPES.join(' '),
    access_type: 'offline',
    state: input.state,
  });
  return `${HUAWEI_OAUTH_AUTHORIZE_URL}?${params.toString()}`;
}

function toManilaDateFromTimestamp(ms: number): string | null {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  // Handle seconds vs milliseconds timestamps safely
  const normalizedMs = ms < 1e12 ? ms * 1000 : ms;
  const manilaMs = normalizedMs + 8 * 60 * 60 * 1000;
  const d = new Date(manilaMs);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  if (y < 2018 || y > 2100) return null;
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toManilaHHMM(ms: number): string | null {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const normalizedMs = ms < 1e12 ? ms * 1000 : ms;
  const manilaMs = normalizedMs + 8 * 60 * 60 * 1000;
  const d = new Date(manilaMs);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function parseDateValue(raw: unknown): string | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const compact = trimmed.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
    const parsedMs = Date.parse(trimmed);
    if (!Number.isNaN(parsedMs)) return toManilaDateFromTimestamp(parsedMs);
  }
  if (typeof raw === 'number') {
    if (raw >= 20180101 && raw <= 21001231 && Number.isInteger(raw)) {
      const s = String(raw);
      return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
    }
    return toManilaDateFromTimestamp(raw);
  }
  return null;
}

/**
 * Daily metrics only (kept for existing callers). See `parseHuaweiImport` for workouts too.
 */
export function parseHuaweiHealthExportJson(rawJson: unknown): HuaweiNormalizedDayMetrics[] {
  return parseHuaweiImport(rawJson).days;
}

export interface HuaweiImportResult {
  days: HuaweiNormalizedDayMetrics[];
  activities: HuaweiSummaryActivity[];
}

const ACTIVITY_KINDS: readonly FitnessActivityKind[] = ['walk', 'run', 'hike', 'cycle', 'other'];

function sanitizeSummaryActivity(raw: unknown): HuaweiSummaryActivity | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  const externalId = typeof a.externalId === 'string' ? a.externalId.trim().slice(0, 120) : '';
  const date = typeof a.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : null;
  const startMs = typeof a.startAt === 'string' ? Date.parse(a.startAt) : Number.NaN;
  const duration =
    typeof a.durationMinutes === 'number' ? Math.round(a.durationMinutes) : Number.NaN;
  if (!externalId || !date || Number.isNaN(startMs) || !(duration >= 1 && duration <= 24 * 60)) {
    return null;
  }
  const kind = ACTIVITY_KINDS.includes(a.kind as FitnessActivityKind)
    ? (a.kind as FitnessActivityKind)
    : 'other';
  const intOrNull = (val: unknown, max: number): number | null =>
    typeof val === 'number' && Number.isFinite(val) && val > 0 && val <= max
      ? Math.round(val)
      : null;
  return {
    externalId,
    date,
    kind,
    startAt: new Date(startMs).toISOString(),
    durationMinutes: duration,
    distanceMeters: intOrNull(a.distanceMeters, 500000),
    steps: intOrNull(a.steps, 200000),
  };
}

function summaryDayToMetrics(day: HuaweiSummaryDay): HuaweiNormalizedDayMetrics {
  const hasStages =
    day.deepMin != null || day.lightMin != null || day.remMin != null || day.awakeMin != null;
  return normalizeHuaweiDayMetrics({
    logDate: day.date,
    sleepMinutes: day.sleepMinutes ?? null,
    bedtime: day.bedtime ?? null,
    wakeTime: day.wakeTime ?? null,
    sleepScore: null,
    sleepStages: hasStages
      ? { deepMin: day.deepMin, lightMin: day.lightMin, remMin: day.remMin, awakeMin: day.awakeMin }
      : null,
    restingHr: day.restingHr ?? null,
    stressScore: day.stressScore ?? null,
    steps: day.steps ?? null,
  });
}

function hasAnyDayMetric(day: HuaweiNormalizedDayMetrics): boolean {
  return (
    day.sleepMinutes != null ||
    day.steps != null ||
    day.restingHr != null ||
    day.stressScore != null
  );
}

function fromSummary(summary: Partial<HuaweiExportSummary>): HuaweiImportResult {
  const days = (Array.isArray(summary.days) ? summary.days : [])
    .filter(
      (d): d is HuaweiSummaryDay =>
        !!d &&
        typeof d === 'object' &&
        typeof d.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(d.date)
    )
    .map(summaryDayToMetrics)
    .filter(hasAnyDayMetric)
    .sort((a, b) => (a.logDate < b.logDate ? 1 : -1))
    .slice(0, MAX_SUMMARY_DAYS);

  const activities = (Array.isArray(summary.activities) ? summary.activities : [])
    .map(sanitizeSummaryActivity)
    .filter((a): a is HuaweiSummaryActivity => a !== null)
    .slice(0, MAX_SUMMARY_ACTIVITIES);

  return { days, activities };
}

/**
 * Accepts any of:
 * 1. Chestlist's compact summary (built in the browser from the Huawei ZIP) — preferred path.
 * 2. One raw JSON file from the real Huawei export (Health detail / Sport per minute / Motion path).
 * 3. A hand-made array of daily summaries (legacy generic keys).
 */
export function parseHuaweiImport(rawJson: unknown): HuaweiImportResult {
  if (
    rawJson &&
    typeof rawJson === 'object' &&
    (rawJson as Record<string, unknown>).format === HUAWEI_SUMMARY_FORMAT
  ) {
    return fromSummary(rawJson as Partial<HuaweiExportSummary>);
  }

  if (looksLikeRawHuaweiExport(rawJson)) {
    const acc = createHuaweiExportAccumulator();
    acc.addRecords(rawJson);
    return fromSummary(acc.finish());
  }

  return { days: parseGenericHuaweiDays(rawJson), activities: [] };
}

function parseGenericHuaweiDays(rawJson: unknown): HuaweiNormalizedDayMetrics[] {
  const byDate = new Map<
    string,
    {
      sleepMinutes: number | null;
      bedtime: string | null;
      wakeTime: string | null;
      sleepScore: number | null;
      deepMin: number | null;
      lightMin: number | null;
      remMin: number | null;
      awakeMin: number | null;
      hrSum: number;
      hrCount: number;
      stressSum: number;
      stressCount: number;
      steps: number | null;
    }
  >();

  const ensureDay = (logDate: string) => {
    let entry = byDate.get(logDate);
    if (!entry) {
      entry = {
        sleepMinutes: null,
        bedtime: null,
        wakeTime: null,
        sleepScore: null,
        deepMin: null,
        lightMin: null,
        remMin: null,
        awakeMin: null,
        hrSum: 0,
        hrCount: 0,
        stressSum: 0,
        stressCount: 0,
        steps: null,
      };
      byDate.set(logDate, entry);
    }
    return entry;
  };

  const numOrNull = (val: unknown): number | null => {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '') {
      const n = Number(val);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };

  const ingestRecord = (rec: Record<string, unknown>) => {
    const startMs = numOrNull(rec.startTime ?? rec.fallAsleepTime ?? rec.start_time);
    const endMs = numOrNull(rec.endTime ?? rec.wakeupTime ?? rec.end_time);
    const dateKey =
      parseDateValue(rec.logDate ?? rec.date ?? rec.recordDay ?? rec.day) ??
      (endMs ? toManilaDateFromTimestamp(endMs) : null) ??
      (startMs ? toManilaDateFromTimestamp(startMs) : null);

    // Handle nested Huawei Health samplePoints / sampleSet structures
    const samplePoints = Array.isArray(rec.samplePoints) ? rec.samplePoints : null;
    if (samplePoints) {
      for (const pt of samplePoints) {
        if (pt && typeof pt === 'object') {
          ingestRecord(pt as Record<string, unknown>);
        }
      }
    }

    if (!dateKey) return;
    const day = ensureDay(dateKey);

    // Try JSON-stringified Huawei `value` field if present (official Huawei export stores details as stringified JSON!)
    let detail: Record<string, unknown> = rec;
    if (typeof rec.value === 'string' && rec.value.trim().startsWith('{')) {
      try {
        const parsedVal = JSON.parse(rec.value) as Record<string, unknown>;
        if (parsedVal && typeof parsedVal === 'object') {
          detail = { ...rec, ...parsedVal };
        }
      } catch {
        // ignore malformed nested string
      }
    } else if (rec.value && typeof rec.value === 'object' && !Array.isArray(rec.value)) {
      detail = { ...rec, ...(rec.value as Record<string, unknown>) };
    }

    // Sleep metrics (Huawei keys: allSleepTime, totalSleepTime, sleepMinutes, sleepHours, sleepScore, deepSleepTime, etc.)
    const sleepMinsRaw = numOrNull(
      detail.sleepMinutes ??
        detail.allSleepTime ??
        detail.totalSleepTime ??
        detail.sleep_minutes ??
        detail.sleepTime
    );
    const sleepHoursRaw = numOrNull(detail.sleepHours ?? detail.sleep_hours);
    const effectiveSleepMins =
      sleepMinsRaw != null
        ? sleepMinsRaw
        : sleepHoursRaw != null
          ? Math.round(sleepHoursRaw * 60)
          : null;

    if (effectiveSleepMins != null && effectiveSleepMins > 0 && effectiveSleepMins <= 1440) {
      day.sleepMinutes = Math.max(day.sleepMinutes ?? 0, Math.round(effectiveSleepMins));
    }

    const scoreRaw = numOrNull(detail.sleepScore ?? detail.sleep_score ?? detail.score);
    if (scoreRaw != null && scoreRaw >= 1 && scoreRaw <= 100 && effectiveSleepMins != null) {
      day.sleepScore = Math.round(scoreRaw);
    }

    const deepRaw = numOrNull(detail.deepMin ?? detail.deepSleepTime ?? detail.deep_sleep_time);
    const lightRaw = numOrNull(detail.lightMin ?? detail.shallowSleepTime ?? detail.lightSleepTime);
    const remRaw = numOrNull(detail.remMin ?? detail.dreamTime ?? detail.remSleepTime);
    const awakeRaw = numOrNull(detail.awakeMin ?? detail.awakeTime ?? detail.wakeUpTime);
    if (deepRaw != null && deepRaw >= 0) day.deepMin = Math.round(deepRaw);
    if (lightRaw != null && lightRaw >= 0) day.lightMin = Math.round(lightRaw);
    if (remRaw != null && remRaw >= 0) day.remMin = Math.round(remRaw);
    if (awakeRaw != null && awakeRaw >= 0) day.awakeMin = Math.round(awakeRaw);

    if (typeof detail.bedtime === 'string') {
      day.bedtime = detail.bedtime;
    } else if (startMs && effectiveSleepMins != null) {
      day.bedtime = toManilaHHMM(startMs);
    }
    if (typeof detail.wakeTime === 'string') {
      day.wakeTime = detail.wakeTime;
    } else if (endMs && effectiveSleepMins != null) {
      day.wakeTime = toManilaHHMM(endMs);
    }

    // Steps (Huawei keys: steps, step, totalSteps, stepCount)
    const stepsRaw = numOrNull(
      detail.steps ?? detail.step ?? detail.totalSteps ?? detail.stepCount
    );
    if (stepsRaw != null && stepsRaw >= 0 && stepsRaw <= 200000) {
      day.steps = Math.max(day.steps ?? 0, Math.round(stepsRaw));
    }

    // Resting HR (Huawei keys: restingHr, resting_hr, restHeartRate, avgHeartRate, heartRate)
    const hrRaw = numOrNull(
      detail.restingHr ?? detail.resting_hr ?? detail.restHeartRate ?? detail.avgHeartRate
    );
    if (hrRaw != null && hrRaw >= 30 && hrRaw <= 220) {
      day.hrSum += hrRaw;
      day.hrCount += 1;
    }

    // Stress (Huawei keys: stressScore, stress_score, avgStress, stress)
    const stressRaw = numOrNull(
      detail.stressScore ?? detail.stress_score ?? detail.avgStress ?? detail.stress
    );
    if (stressRaw != null && stressRaw >= 1 && stressRaw <= 100) {
      day.stressSum += stressRaw;
      day.stressCount += 1;
    }
  };

  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    if (Array.isArray(obj.data)) {
      visit(obj.data);
    } else if (Array.isArray(obj.records)) {
      visit(obj.records);
    } else if (Array.isArray(obj.days)) {
      visit(obj.days);
    } else if (Array.isArray(obj.sampleSets)) {
      visit(obj.sampleSets);
    } else {
      ingestRecord(obj);
    }
  };

  visit(rawJson);

  const normalized: HuaweiNormalizedDayMetrics[] = [];
  for (const [logDate, day] of byDate.entries()) {
    const hasAnyMetric =
      day.sleepMinutes != null || day.steps != null || day.hrCount > 0 || day.stressCount > 0;
    if (!hasAnyMetric) continue;

    normalized.push(
      normalizeHuaweiDayMetrics({
        logDate,
        sleepMinutes: day.sleepMinutes,
        bedtime: day.bedtime,
        wakeTime: day.wakeTime,
        sleepScore: day.sleepScore,
        sleepStages:
          day.deepMin != null || day.lightMin != null || day.remMin != null || day.awakeMin != null
            ? {
                deepMin: day.deepMin ?? undefined,
                lightMin: day.lightMin ?? undefined,
                remMin: day.remMin ?? undefined,
                awakeMin: day.awakeMin ?? undefined,
              }
            : null,
        restingHr: day.hrCount > 0 ? day.hrSum / day.hrCount : null,
        stressScore: day.stressCount > 0 ? day.stressSum / day.stressCount : null,
        steps: day.steps,
      })
    );
  }

  // Sort newest first and cap to most recent 90 days
  return normalized.sort((a, b) => (a.logDate < b.logDate ? 1 : -1)).slice(0, 90);
}

// ---------------------------------------------------------------------------------------------
// Health Service Kit cloud (REST) responses
// ---------------------------------------------------------------------------------------------

/** Documented `sleep_state` codes of com.huawei.continuous.sleep.fragment; 5 (nap) is skipped. */
const CLOUD_SLEEP_STATES: Record<number, HuaweiSleepStage> = {
  1: 'light',
  2: 'rem',
  3: 'deep',
  4: 'awake',
};

const RESTING_HR_FIELDS = ['resting_heart_rate', 'rest_heart_rate', 'bpm', 'avg', 'last'];
const STRESS_FIELDS = ['score', 'stress_score', 'stress_avg', 'avg', 'stress', 'last'];

interface CloudSamplePoint {
  dataTypeName: string;
  startMs: number;
  endMs: number;
  fields: Map<string, number>;
}

/** Huawei returns sample times in nanoseconds; tolerate milliseconds and seconds too. */
function toEpochMs(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n > 1e17) return Math.round(n / 1e6);
  if (n > 1e14) return Math.round(n / 1e3);
  if (n < 1e11) return Math.round(n * 1e3);
  return Math.round(n);
}

function collectCloudPoints(payload: unknown, out: CloudSamplePoint[]): void {
  if (!payload || typeof payload !== 'object') return;
  const obj = payload as Record<string, unknown>;
  const sampleSets: unknown[] = [];
  if (Array.isArray(obj.group)) {
    for (const grp of obj.group) {
      if (
        grp &&
        typeof grp === 'object' &&
        Array.isArray((grp as Record<string, unknown>).sampleSet)
      ) {
        sampleSets.push(...((grp as Record<string, unknown>).sampleSet as unknown[]));
      }
    }
  }
  if (Array.isArray(obj.sampleSet)) sampleSets.push(...obj.sampleSet);

  for (const set of sampleSets) {
    if (!set || typeof set !== 'object') continue;
    const points = (set as Record<string, unknown>).samplePoints;
    if (!Array.isArray(points)) continue;
    for (const pt of points) {
      if (!pt || typeof pt !== 'object') continue;
      const p = pt as Record<string, unknown>;
      const startMs = toEpochMs(p.startTime);
      const endMs = toEpochMs(p.endTime) ?? startMs;
      if (startMs == null || endMs == null || typeof p.dataTypeName !== 'string') continue;
      const fields = new Map<string, number>();
      for (const v of Array.isArray(p.value) ? p.value : []) {
        if (!v || typeof v !== 'object') continue;
        const f = v as Record<string, unknown>;
        const num = [f.integerValue, f.floatValue, f.longValue, f.intValue].find(
          (x): x is number => typeof x === 'number' && Number.isFinite(x)
        );
        if (typeof f.fieldName === 'string' && num !== undefined) fields.set(f.fieldName, num);
      }
      out.push({ dataTypeName: p.dataTypeName, startMs, endMs, fields });
    }
  }
}

function pickField(fields: Map<string, number>, preferred: string[]): number | null {
  for (const name of preferred) {
    const v = fields.get(name);
    if (v !== undefined) return v;
  }
  const first = fields.values().next();
  return first.done ? null : first.value;
}

/**
 * Turns Health Service Kit `sampleSet:polymerize` responses into daily metrics, reusing the export
 * reader's rules (sleep counted on the wake-up date, naps excluded) so both sources agree.
 */
export function parseHuaweiCloudSamples(payloads: unknown[]): HuaweiNormalizedDayMetrics[] {
  const points: CloudSamplePoint[] = [];
  for (const payload of payloads) collectCloudPoints(payload, points);

  const acc = createHuaweiExportAccumulator();
  for (const pt of points) {
    if (pt.dataTypeName.includes('steps')) {
      const steps = pt.fields.get('steps_delta') ?? pt.fields.get('steps');
      if (steps != null) acc.addStepDelta(pt.startMs, pt.endMs, steps);
    } else if (pt.dataTypeName.includes('sleep.fragment')) {
      const stage = CLOUD_SLEEP_STATES[pt.fields.get('sleep_state') ?? -1];
      if (stage) acc.addSleepSegment(pt.startMs, pt.endMs, stage);
    } else if (pt.dataTypeName.includes('resting_heart_rate')) {
      const bpm = pickField(pt.fields, RESTING_HR_FIELDS);
      if (bpm != null) acc.addRestingHr(pt.endMs, bpm);
    } else if (pt.dataTypeName.includes('stress')) {
      const score = pickField(pt.fields, STRESS_FIELDS);
      if (score != null) acc.addStress(pt.endMs, score);
    }
  }
  return fromSummary(acc.finish()).days;
}

/**
 * Structure-only description of cloud responses (data types, field names, point counts) — never
 * values — so the first real sync can be checked against this parser without logging biometrics.
 */
export function describeHuaweiCloudPayloadShape(payloads: unknown[]): string {
  const points: CloudSamplePoint[] = [];
  for (const payload of payloads) collectCloudPoints(payload, points);
  const shapes = new Map<string, number>();
  for (const pt of points) {
    const key = `${pt.dataTypeName}[${[...pt.fields.keys()].sort().join(',')}]`;
    shapes.set(key, (shapes.get(key) ?? 0) + 1);
  }
  return shapes.size === 0
    ? 'no sample points'
    : [...shapes.entries()].map(([k, n]) => `${k} x${n}`).join('; ');
}

// ---------------------------------------------------------------------------------------------
// Health Service Kit cloud exercise records (GET /healthkit/v2/activityRecords)
// ---------------------------------------------------------------------------------------------

/**
 * Huawei does not publish its numeric workout-type codes in an accessible form, so the kind is
 * read from the record name first, then guessed from speed. The streak counts any workout, so
 * the kind only affects the label shown in Recent workouts.
 */
export function inferActivityKind(input: {
  name: string;
  durationMinutes: number;
  distanceMeters: number | null;
  steps: number | null;
}): FitnessActivityKind {
  const name = input.name.toLowerCase();
  if (/hik/.test(name)) return 'hike';
  if (/walk/.test(name)) return 'walk';
  if (/run|jog/.test(name)) return 'run';
  if (/cycl|bik|ride/.test(name)) return 'cycle';
  if (input.distanceMeters == null || input.distanceMeters <= 0) return 'other';
  const kmh = input.distanceMeters / 1000 / (input.durationMinutes / 60);
  const hasSteps = (input.steps ?? 0) > 0;
  if (hasSteps && kmh < 7.5) return 'walk';
  if (hasSteps && kmh < 20) return 'run';
  if (!hasSteps && kmh >= 8) return 'cycle';
  return 'other';
}

function summaryValue(summary: unknown, dataTypeIncludes: string, fields: string[]): number | null {
  const entries =
    summary && typeof summary === 'object'
      ? (summary as Record<string, unknown>).dataSummary
      : undefined;
  if (!Array.isArray(entries)) return null;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.dataTypeName !== 'string' || !e.dataTypeName.includes(dataTypeIncludes)) continue;
    for (const v of Array.isArray(e.value) ? e.value : []) {
      if (!v || typeof v !== 'object') continue;
      const f = v as Record<string, unknown>;
      const num = [f.integerValue, f.floatValue, f.longValue, f.intValue].find(
        (x): x is number => typeof x === 'number' && Number.isFinite(x)
      );
      if (num !== undefined && (typeof f.fieldName !== 'string' || fields.includes(f.fieldName))) {
        return num;
      }
    }
  }
  return null;
}

/** Turns `activityRecords` responses into Chestlist workouts (no GPS or heart-rate details). */
export function parseHuaweiCloudActivities(payloads: unknown[]): HuaweiSummaryActivity[] {
  const out = new Map<string, HuaweiSummaryActivity>();
  for (const payload of payloads) {
    const records =
      payload && typeof payload === 'object'
        ? (payload as Record<string, unknown>).activityRecord
        : undefined;
    if (!Array.isArray(records)) continue;
    for (const rec of records) {
      if (!rec || typeof rec !== 'object') continue;
      const r = rec as Record<string, unknown>;
      const startMs = toEpochMs(r.startTime);
      const endMs = toEpochMs(r.endTime);
      if (startMs == null || endMs == null || endMs <= startMs) continue;
      const activeMs = typeof r.activeTime === 'number' && r.activeTime > 0 ? r.activeTime : null;
      const durationMinutes = Math.max(1, Math.round((activeMs ?? endMs - startMs) / 60000));
      if (durationMinutes > 24 * 60) continue;
      const distance = summaryValue(r.activitySummary, 'distance', ['distance', 'distance_total']);
      const steps = summaryValue(r.activitySummary, 'steps', ['steps', 'steps_total']);
      const distanceMeters = distance != null && distance > 0 ? Math.round(distance) : null;
      const stepCount = steps != null && steps > 0 ? Math.round(steps) : null;
      const idRaw =
        typeof r.id === 'string' || typeof r.id === 'number' ? String(r.id) : `${startMs}`;
      const externalId = `hk:${idRaw}`.slice(0, 120);
      out.set(externalId, {
        externalId,
        date: toManilaDate(startMs),
        kind: inferActivityKind({
          name: typeof r.name === 'string' ? r.name : '',
          durationMinutes,
          distanceMeters,
          steps: stepCount,
        }),
        startAt: new Date(startMs).toISOString(),
        durationMinutes,
        distanceMeters,
        steps: stepCount,
      });
    }
  }
  return [...out.values()];
}

/** Structure-only description of activityRecords responses (type codes and summary data types). */
export function describeHuaweiActivityPayloadShape(payloads: unknown[]): string {
  const shapes = new Map<string, number>();
  for (const payload of payloads) {
    const records =
      payload && typeof payload === 'object'
        ? (payload as Record<string, unknown>).activityRecord
        : undefined;
    if (!Array.isArray(records)) continue;
    for (const rec of records) {
      if (!rec || typeof rec !== 'object') continue;
      const r = rec as Record<string, unknown>;
      const summary = r.activitySummary as Record<string, unknown> | undefined;
      const types = Array.isArray(summary?.dataSummary)
        ? (summary.dataSummary as Array<Record<string, unknown>>)
            .map((e) => String(e?.dataTypeName ?? '?'))
            .sort()
            .join(',')
        : 'none';
      const key = `type=${String(r.activityType)} name="${typeof r.name === 'string' ? r.name.slice(0, 30) : ''}" summary=[${types}]`;
      shapes.set(key, (shapes.get(key) ?? 0) + 1);
    }
  }
  return shapes.size === 0
    ? 'no exercise records'
    : [...shapes.entries()].map(([k, n]) => `${k} x${n}`).join('; ');
}
