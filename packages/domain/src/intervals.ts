/**
 * Huawei watch data that arrives through Intervals.icu (ADR-069). Pure, zero I/O.
 * Every reader is defensive: unknown shapes give nothing and never throw.
 */
import type { DailyEnergyLog, FitnessActivityKind } from './types.ts';

export interface WatchDay {
  logDate: string; // YYYY-MM-DD, the day she woke up
  sleepMinutes: number | null;
  sleepScore: number | null;
  restingHr: number | null;
  steps: number | null;
}

export interface WatchWorkout {
  externalId: string;
  activityDate: string;
  kind: FitnessActivityKind;
  startAt: string;
  durationMinutes: number;
  distanceMeters: number | null;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

/** A whole number in range, or null. Zero counts as "no data" because Intervals.icu may send it. */
function inRange(raw: unknown, min: number, max: number): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const n = Math.round(raw);
  return n >= min && n <= max ? n : null;
}

function rows(payload: unknown): Record<string, unknown>[] {
  return Array.isArray(payload)
    ? payload.filter((r): r is Record<string, unknown> => r != null && typeof r === 'object')
    : [];
}

/** `GET /athlete/0/wellness`: one record per day, `id` is the date. Days without data are left out. */
export function parseIntervalsWellness(payload: unknown): WatchDay[] {
  const out: WatchDay[] = [];
  for (const r of rows(payload)) {
    if (typeof r.id !== 'string' || !DAY_RE.test(r.id)) continue;
    const sleepSecs = inRange(r.sleepSecs, 60, 24 * 3600);
    const day: WatchDay = {
      logDate: r.id,
      sleepMinutes: sleepSecs == null ? null : Math.round(sleepSecs / 60),
      sleepScore: inRange(r.sleepScore, 1, 100),
      restingHr: inRange(r.restingHR, 30, 220),
      steps: inRange(r.steps, 1, 200_000),
    };
    if (day.sleepMinutes ?? day.sleepScore ?? day.restingHr ?? day.steps) out.push(day);
  }
  return out.sort((a, b) => a.logDate.localeCompare(b.logDate));
}

function workoutKind(type: string): FitnessActivityKind {
  if (/hik/i.test(type)) return 'hike';
  if (/walk/i.test(type)) return 'walk';
  if (/run/i.test(type)) return 'run';
  if (/ride|cycl/i.test(type)) return 'cycle';
  return 'other';
}

/** `GET /athlete/0/activities`. Routes and heart rate are not read. */
export function parseIntervalsActivities(payload: unknown): WatchWorkout[] {
  const out: WatchWorkout[] = [];
  for (const r of rows(payload)) {
    const id = typeof r.id === 'string' || typeof r.id === 'number' ? String(r.id) : '';
    // `start_date` is UTC. The local time has no zone; Chestlist days are Manila days.
    const startMs =
      typeof r.start_date === 'string'
        ? Date.parse(r.start_date)
        : typeof r.start_date_local === 'string'
          ? Date.parse(`${r.start_date_local.replace(/Z$/, '')}+08:00`)
          : Number.NaN;
    const secs = inRange(r.moving_time, 1, 24 * 3600) ?? inRange(r.elapsed_time, 1, 24 * 3600);
    if (!id || !Number.isFinite(startMs) || secs == null) continue;
    out.push({
      externalId: `icu:${id}`.slice(0, 120),
      activityDate: new Date(startMs + MANILA_OFFSET_MS).toISOString().slice(0, 10),
      kind: workoutKind(typeof r.type === 'string' ? r.type : ''),
      startAt: new Date(startMs).toISOString(),
      durationMinutes: Math.max(1, Math.round(secs / 60)),
      distanceMeters: inRange(r.distance, 1, 1_000_000),
    });
  }
  return out;
}

export type WatchDayPatch = Partial<
  Pick<DailyEnergyLog, 'sleepMinutes' | 'sleepScore' | 'restingHr' | 'steps' | 'source'>
>;

/**
 * What to change in a saved day, or null for nothing. Sleep she typed, sleep from a screenshot and
 * sleep with a bedtime (the export ZIP) stay. Steps only go up, so a fuller count is never lost.
 */
export function mergeWatchDay(
  day: WatchDay,
  saved:
    | Pick<
        DailyEnergyLog,
        'sleepMinutes' | 'sleepScore' | 'bedtime' | 'restingHr' | 'steps' | 'source'
      >
    | null
    | undefined
): WatchDayPatch | null {
  const patch: WatchDayPatch = {};
  const fromWatch = saved?.source === 'huawei_api';
  const sleepOpen = saved?.sleepMinutes == null || (fromWatch && !saved.bedtime);
  // Intervals.icu gives one total per day, naps included. A nap raises the total but not the
  // night's score, so the lower number saved earlier that day is the night sleep to keep.
  const napAdded =
    fromWatch &&
    saved.sleepMinutes != null &&
    day.sleepMinutes != null &&
    day.sleepMinutes > saved.sleepMinutes &&
    day.sleepScore != null &&
    day.sleepScore === saved.sleepScore;
  if (sleepOpen && !napAdded && day.sleepMinutes != null) {
    if (day.sleepMinutes !== saved?.sleepMinutes) patch.sleepMinutes = day.sleepMinutes;
    if (day.sleepScore != null && day.sleepScore !== saved?.sleepScore)
      patch.sleepScore = day.sleepScore;
  }
  if (
    day.restingHr != null &&
    day.restingHr !== saved?.restingHr &&
    (saved?.restingHr == null || fromWatch)
  )
    patch.restingHr = day.restingHr;
  if (day.steps != null && day.steps > (saved?.steps ?? 0)) patch.steps = day.steps;
  if (Object.keys(patch).length === 0) return null;
  // The label describes the sleep: keep it when the saved sleep is hers.
  if (sleepOpen) patch.source = 'huawei_api';
  return patch;
}
