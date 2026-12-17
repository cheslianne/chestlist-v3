/**
 * Huawei Health Kit movement, goals and cycle data (ADR-047). Pure, zero I/O.
 *
 * Field names follow Huawei's REST data model and what other open-source Health Kit clients
 * observed live; every reader is defensive (unknown shapes yield nothing, never throw) because
 * Chestlist can only verify the exact payloads once Health Kit test rights are granted.
 */
import { addCalendarDays, diffCalendarDays } from './dates.ts';
import type { FitnessActivity } from './types.ts';

/** Daily statistics endpoint (one data type per request). */
export const HUAWEI_DAILY_POLYMERIZE_URL =
  'https://health-api.cloud.huawei.com/healthkit/v2/sampleSet:dailyPolymerize';
/** Activity goals ("Querying Activity Goals"), type 9002. */
export const HUAWEI_GOALS_URL = 'https://health-api.cloud.huawei.com/healthkit/v2/sampleConfigs';
/** Health records (menstrual cycle). */
export const HUAWEI_HEALTH_RECORDS_URL =
  'https://health-api.cloud.huawei.com/healthkit/v2/healthRecords';

export const HUAWEI_DAILY_SUMMARY_TYPE = 'com.huawei.daily_activity_summary';
export const HUAWEI_DISTANCE_TYPE = 'com.huawei.continuous.distance.delta';
export const HUAWEI_CALORIES_TYPE = 'com.huawei.continuous.calories.burnt';
export const HUAWEI_MENSTRUAL_RECORD_TYPE = 'com.huawei.health.record.menstrual_cycle';

/** Goal configuration ids documented for `sampleConfigs?type=9002&id=…`. */
export const HUAWEI_GOAL_CONFIG_IDS = {
  steps: '900200006',
  activeCalories: '900200007',
  activeMinutes: '900200008',
  activeHours: '900200009',
} as const;
export type HuaweiGoalKey = keyof typeof HUAWEI_GOAL_CONFIG_IDS;

export interface HuaweiMovementDay {
  logDate: string; // YYYY-MM-DD (Asia/Manila)
  steps: number | null;
  distanceMeters: number | null;
  activeCalories: number | null;
  activeMinutes: number | null;
  activeHours: number | null;
  stepsGoal: number | null;
  activeCaloriesGoal: number | null;
  activeMinutesGoal: number | null;
  activeHoursGoal: number | null;
}

export type HuaweiGoals = Partial<Record<HuaweiGoalKey, number>>;

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

function manilaDate(ms: number): string {
  return new Date(ms + MANILA_OFFSET_MS).toISOString().slice(0, 10);
}

function toEpochMs(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n > 1e17) return Math.round(n / 1e6);
  if (n > 1e14) return Math.round(n / 1e3);
  if (n < 1e11) return Math.round(n * 1e3);
  return Math.round(n);
}

/** `20261217` or `2026-12-17` → `2026-12-17`. */
function toIsoDay(raw: unknown): string | null {
  const s = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function num(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  return Number.isFinite(n) ? n : null;
}

interface Point {
  dataTypeName: string;
  day: string;
  fields: Map<string, number>;
}

/** Walks any `group[].sampleSet[]` / `sampleSet[]` / `samplePoints[]` shape. */
function collectPoints(payload: unknown, out: Point[]): void {
  if (!payload || typeof payload !== 'object') return;
  const obj = payload as Record<string, unknown>;
  const sets: unknown[] = [];
  if (Array.isArray(obj.group)) {
    for (const g of obj.group) {
      const ss = g && typeof g === 'object' ? (g as Record<string, unknown>).sampleSet : null;
      if (Array.isArray(ss)) sets.push(...ss);
    }
  }
  if (Array.isArray(obj.sampleSet)) sets.push(...obj.sampleSet);
  if (Array.isArray(obj.samplePoints)) sets.push({ samplePoints: obj.samplePoints });
  for (const set of sets) {
    const pts =
      set && typeof set === 'object' ? (set as Record<string, unknown>).samplePoints : null;
    if (!Array.isArray(pts)) continue;
    for (const pt of pts) {
      if (!pt || typeof pt !== 'object') continue;
      const p = pt as Record<string, unknown>;
      const startMs = toEpochMs(p.startTime);
      const day = toIsoDay(p.day ?? p.recordDay) ?? (startMs != null ? manilaDate(startMs) : null);
      if (!day || typeof p.dataTypeName !== 'string') continue;
      const fields = new Map<string, number>();
      for (const v of Array.isArray(p.value) ? p.value : []) {
        if (!v || typeof v !== 'object') continue;
        const f = v as Record<string, unknown>;
        const n = [f.integerValue, f.floatValue, f.longValue, f.intValue]
          .map(num)
          .find((x) => x != null);
        if (typeof f.fieldName === 'string' && n != null) fields.set(f.fieldName, n);
      }
      out.push({ dataTypeName: p.dataTypeName, day, fields });
    }
  }
}

function first(fields: Map<string, number>, names: string[]): number | null {
  for (const n of names) {
    const v = fields.get(n);
    if (v != null) return v;
  }
  return null;
}

const clampInt = (v: number | null, max: number): number | null =>
  v == null || v < 0 ? null : Math.min(max, Math.round(v));

function emptyDay(logDate: string): HuaweiMovementDay {
  return {
    logDate,
    steps: null,
    distanceMeters: null,
    activeCalories: null,
    activeMinutes: null,
    activeHours: null,
    stepsGoal: null,
    activeCaloriesGoal: null,
    activeMinutesGoal: null,
    activeHoursGoal: null,
  };
}

/**
 * Daily movement from `dailyPolymerize` (daily activity summary) and `polymerize` (distance,
 * calories) responses. Summary values win over summed atomic samples for the same day.
 */
export function parseHuaweiMovementDays(payloads: unknown[]): HuaweiMovementDay[] {
  const points: Point[] = [];
  for (const p of payloads) collectPoints(p, points);

  const days = new Map<string, HuaweiMovementDay>();
  const summed = new Map<string, { distance: number; calories: number }>();
  const day = (d: string) => {
    let row = days.get(d);
    if (!row) days.set(d, (row = emptyDay(d)));
    return row;
  };

  for (const pt of points) {
    const name = pt.dataTypeName;
    if (name.includes('daily_activity_summary')) {
      const row = day(pt.day);
      const f = pt.fields;
      row.steps = clampInt(first(f, ['steps', 'step']), 200_000) ?? row.steps;
      row.activeCalories =
        clampInt(first(f, ['activeCalories', 'active_calories', 'calories']), 20_000) ??
        row.activeCalories;
      row.activeMinutes =
        clampInt(first(f, ['exerciseTime', 'exercise_time', 'activeMinutes']), 1440) ??
        row.activeMinutes;
      row.activeHours = clampInt(first(f, ['activeHours', 'active_hours']), 24) ?? row.activeHours;
      row.distanceMeters =
        clampInt(first(f, ['distance', 'distanceMeters']), 500_000) ?? row.distanceMeters;
      row.stepsGoal = clampInt(first(f, ['stepsGoal', 'steps_goal']), 200_000) ?? row.stepsGoal;
      row.activeCaloriesGoal =
        clampInt(first(f, ['activeCaloriesGoal', 'active_calories_goal']), 20_000) ??
        row.activeCaloriesGoal;
      row.activeMinutesGoal =
        clampInt(first(f, ['exerciseTimeGoal', 'exercise_time_goal']), 1440) ??
        row.activeMinutesGoal;
      row.activeHoursGoal =
        clampInt(first(f, ['activeHoursGoal', 'active_hours_goal']), 24) ?? row.activeHoursGoal;
    } else if (name.includes('distance')) {
      const v = first(pt.fields, ['distance', 'distance_delta', 'distance_total']);
      if (v != null && v >= 0) {
        const s = summed.get(pt.day) ?? { distance: 0, calories: 0 };
        s.distance += v;
        summed.set(pt.day, s);
      }
    } else if (name.includes('calories.burnt')) {
      const v = first(pt.fields, ['calories', 'calories_total', 'calories_burnt']);
      if (v != null && v >= 0) {
        const s = summed.get(pt.day) ?? { distance: 0, calories: 0 };
        s.calories += v;
        summed.set(pt.day, s);
      }
    }
  }

  for (const [d, s] of summed) {
    const row = day(d);
    if (row.distanceMeters == null && s.distance > 0)
      row.distanceMeters = clampInt(s.distance, 500_000);
    if (row.activeCalories == null && s.calories > 0)
      row.activeCalories = clampInt(s.calories, 20_000);
  }
  return [...days.values()].sort((a, b) => a.logDate.localeCompare(b.logDate));
}

/** Goals from `sampleConfigs?type=9002&id=…` responses, one per goal id. */
export function parseHuaweiGoals(responses: Partial<Record<HuaweiGoalKey, unknown>>): HuaweiGoals {
  const goals: HuaweiGoals = {};
  const max: Record<HuaweiGoalKey, number> = {
    steps: 200_000,
    activeCalories: 20_000,
    activeMinutes: 1440,
    activeHours: 24,
  };
  for (const key of Object.keys(HUAWEI_GOAL_CONFIG_IDS) as HuaweiGoalKey[]) {
    const value = findGoalValue(responses[key], 0);
    const v = clampInt(value, max[key]);
    if (v != null && v > 0) goals[key] = v;
  }
  return goals;
}

function findGoalValue(node: unknown, depth: number): number | null {
  if (depth > 6 || node == null) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const v = findGoalValue(item, depth + 1);
      if (v != null) return v;
    }
    return null;
  }
  if (typeof node !== 'object') return null;
  const obj = node as Record<string, unknown>;
  for (const key of ['value', 'goalValue', 'targetValue']) {
    const v = num(obj[key]);
    if (v != null) return v;
  }
  for (const key of [
    'metricGoal',
    'goals',
    'goal',
    'sampleConfig',
    'sampleConfigs',
    'data',
    'configs',
  ]) {
    const v = findGoalValue(obj[key], depth + 1);
    if (v != null) return v;
  }
  return null;
}

/** Fills each day's missing goals from the account-level goals. */
export function applyHuaweiGoals(
  days: HuaweiMovementDay[],
  goals: HuaweiGoals
): HuaweiMovementDay[] {
  return days.map((d) => ({
    ...d,
    stepsGoal: d.stepsGoal ?? goals.steps ?? null,
    activeCaloriesGoal: d.activeCaloriesGoal ?? goals.activeCalories ?? null,
    activeMinutesGoal: d.activeMinutesGoal ?? goals.activeMinutes ?? null,
    activeHoursGoal: d.activeHoursGoal ?? goals.activeHours ?? null,
  }));
}

// ---------------------------------------------------------------------------------------------
// Menstrual cycle (health records)
// ---------------------------------------------------------------------------------------------

/** Documented `status` of com.huawei.health.record.menstrual_cycle that marks a period day. */
const PERIOD_STATUS = 1;

export interface HuaweiPeriod {
  startDate: string;
  endDate: string;
}

/**
 * Period days (status 1) from health-record responses, grouped into periods of consecutive
 * days (a 1-day gap is tolerated). Fertile-window and other statuses are ignored.
 */
export function parseHuaweiPeriods(payloads: unknown[]): HuaweiPeriod[] {
  const days = new Set<string>();
  const visit = (node: unknown, depth: number) => {
    if (depth > 8 || node == null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const n of node) visit(n, depth + 1);
      return;
    }
    const obj = node as Record<string, unknown>;
    const status = recordField(obj, 'status');
    const day =
      toIsoDay(obj.recordDay) ??
      toIsoDay(recordFieldRaw(obj, 'recordDay')) ??
      (toEpochMs(obj.startTime) != null ? manilaDate(toEpochMs(obj.startTime)!) : null);
    if (status === PERIOD_STATUS && day) days.add(day);
    for (const v of Object.values(obj)) if (v && typeof v === 'object') visit(v, depth + 1);
  };
  for (const p of payloads) visit(p, 0);

  const sorted = [...days].sort();
  const periods: HuaweiPeriod[] = [];
  for (const d of sorted) {
    const last = periods[periods.length - 1];
    if (last && diffCalendarDays(last.endDate, d) <= 2) last.endDate = d;
    else periods.push({ startDate: d, endDate: d });
  }
  return periods;
}

function recordFieldRaw(obj: Record<string, unknown>, name: string): unknown {
  if (obj[name] != null && typeof obj[name] !== 'object') return obj[name];
  for (const key of ['value', 'fieldValues', 'fields']) {
    const list = obj[key];
    if (!Array.isArray(list)) continue;
    for (const f of list) {
      if (f && typeof f === 'object' && (f as Record<string, unknown>).fieldName === name) {
        const r = f as Record<string, unknown>;
        return r.integerValue ?? r.intValue ?? r.longValue ?? r.floatValue ?? r.stringValue;
      }
    }
  }
  return null;
}

function recordField(obj: Record<string, unknown>, name: string): number | null {
  return num(recordFieldRaw(obj, name));
}

export interface CycleLogLike {
  periodStartDate: string;
  periodEndDate: string | null;
  source?: 'manual' | 'huawei_api';
}

/**
 * Which Huawei periods to save: skips any that overlap a period she logged herself (manual
 * always wins), and keeps updating periods that came from Huawei before.
 */
export function mergeHuaweiPeriods(
  huawei: HuaweiPeriod[],
  existing: CycleLogLike[]
): HuaweiPeriod[] {
  const overlaps = (a: HuaweiPeriod, b: CycleLogLike) => {
    const bEnd = b.periodEndDate ?? addCalendarDays(b.periodStartDate, 6);
    return a.startDate <= bEnd && b.periodStartDate <= a.endDate;
  };
  return huawei.filter(
    (p) => !existing.some((e) => (e.source ?? 'manual') === 'manual' && overlaps(p, e))
  );
}

// ---------------------------------------------------------------------------------------------
// Today's movement rings & year totals (Wrapped)
// ---------------------------------------------------------------------------------------------

export interface MovementRing {
  key: 'steps' | 'activeCalories' | 'activeMinutes';
  label: string;
  value: number;
  goal: number | null;
  /** 0–1, capped at 1; null when there is no goal. */
  progress: number | null;
  unit: string;
}

export function movementRings(
  day: Pick<
    HuaweiMovementDay,
    | 'steps'
    | 'activeCalories'
    | 'activeMinutes'
    | 'stepsGoal'
    | 'activeCaloriesGoal'
    | 'activeMinutesGoal'
  >
): MovementRing[] {
  const ring = (
    key: MovementRing['key'],
    label: string,
    unit: string,
    value: number | null,
    goal: number | null
  ): MovementRing => ({
    key,
    label,
    unit,
    value: value ?? 0,
    goal: goal && goal > 0 ? goal : null,
    progress: goal && goal > 0 ? Math.min(1, (value ?? 0) / goal) : null,
  });
  return [
    ring('steps', 'Steps', 'steps', day.steps, day.stepsGoal),
    ring('activeCalories', 'Active calories', 'kcal', day.activeCalories, day.activeCaloriesGoal),
    ring('activeMinutes', 'Active minutes', 'min', day.activeMinutes, day.activeMinutesGoal),
  ];
}

export interface MovementYearTotals {
  year: number;
  totalSteps: number;
  totalKm: number;
  walkingKm: number;
  runningKm: number;
  /** Days the step goal was reached (Huawei goal for that day, else the fallback goal). */
  goalDays: number;
  bestStepDay: { date: string; steps: number } | null;
  longestWalk: { date: string; km: number; minutes: number } | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function movementYearTotals(
  year: number,
  days: ReadonlyArray<
    Pick<HuaweiMovementDay, 'logDate' | 'steps' | 'distanceMeters' | 'stepsGoal'>
  >,
  activities: ReadonlyArray<
    Pick<FitnessActivity, 'activityDate' | 'kind' | 'distanceMeters' | 'durationMinutes'>
  >,
  fallbackStepGoal: number | null = null
): MovementYearTotals {
  const prefix = `${year}-`;
  let totalSteps = 0;
  let meters = 0;
  let goalDays = 0;
  let best: MovementYearTotals['bestStepDay'] = null;
  for (const d of days) {
    if (!d.logDate.startsWith(prefix)) continue;
    const steps = d.steps ?? 0;
    totalSteps += steps;
    meters += d.distanceMeters ?? 0;
    const goal = d.stepsGoal ?? fallbackStepGoal;
    if (goal && steps >= goal) goalDays += 1;
    if (steps > 0 && (!best || steps > best.steps)) best = { date: d.logDate, steps };
  }
  let walkM = 0;
  let runM = 0;
  let longest: MovementYearTotals['longestWalk'] = null;
  for (const a of activities) {
    if (!a.activityDate.startsWith(prefix)) continue;
    const m = a.distanceMeters ?? 0;
    if (a.kind === 'walk' || a.kind === 'hike') {
      walkM += m;
      if (m > 0 && (!longest || m / 1000 > longest.km))
        longest = { date: a.activityDate, km: round1(m / 1000), minutes: a.durationMinutes };
    } else if (a.kind === 'run') runM += m;
  }
  return {
    year,
    totalSteps,
    totalKm: round1(meters / 1000),
    walkingKm: round1(walkM / 1000),
    runningKm: round1(runM / 1000),
    goalDays,
    bestStepDay: best,
    longestWalk: longest,
  };
}
