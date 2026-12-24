import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import { computeCycleStatus } from '@chestlist/domain/cycle';
import { computeDailyFocusCapacityMinutes } from '@chestlist/domain/energy';
import {
  mergeWatchDay,
  parseIntervalsActivities,
  parseIntervalsWellness,
} from '@chestlist/domain/intervals';
import type { ServerConfig } from '../../config.ts';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import type { LifeStore } from '../../services/lifeStore.ts';
import { createHonoAuthMiddleware, createValidationHook, type HonoAuthEnv } from '../middleware.ts';

const API_BASE = 'https://intervals.icu/api/v1/athlete/0';
const TIMEOUT_MS = 15_000;
/** One request covers the whole range, so each sync re-reads the last month. */
const SYNC_DAYS = 30;
/** Longest gap one sync fills when Chestlist was not opened for a while (Huawei shares a year). */
const MAX_DAYS = 365;
const AUTO_COOLDOWN_MS = 15 * 60 * 1000;
/** Same walk already saved from the Huawei export or cloud. */
const SAME_WORKOUT_MS = 2 * 60 * 1000;

export class IntervalsKeyError extends Error {}

export interface IntervalsClient {
  fetchWellness(oldest: string, newest: string): Promise<unknown>;
  fetchActivities(oldest: string, newest: string): Promise<unknown>;
}

export function createIntervalsClient(
  apiKey: string,
  fetchFn: typeof fetch = fetch
): IntervalsClient {
  const get = async (path: string, oldest: string, newest: string): Promise<unknown> => {
    const res = await fetchFn(`${API_BASE}/${path}?${new URLSearchParams({ oldest, newest })}`, {
      headers: { Authorization: `Basic ${Buffer.from(`API_KEY:${apiKey}`).toString('base64')}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) throw new IntervalsKeyError();
    // Status only: bodies hold health data (SECURITY.md §7).
    if (!res.ok) throw new Error(`Intervals.icu ${path} returned HTTP ${res.status}`);
    return (await res.json()) as unknown;
  };
  return {
    fetchWellness: (oldest, newest) => get('wellness', oldest, newest),
    fetchActivities: (oldest, newest) => get('activities', oldest, newest),
  };
}

const syncSchema = z.object({ auto: z.boolean().optional() });

/** ADR-069: her Huawei sleep, resting heart rate, steps and workouts, read from Intervals.icu. */
export function createHonoIntervalsRouter(options: {
  config: ServerConfig;
  lifeStore: LifeStore;
  verifyToken: TokenVerifier;
  client?: IntervalsClient;
}) {
  const { config, lifeStore } = options;
  const auth = createHonoAuthMiddleware(options.verifyToken);
  const client = options.client ?? createIntervalsClient(config.intervalsApiKey);
  /** In memory: a restart only means one extra sync. */
  const lastSync = new Map<string, number>();
  const lastTry = new Map<string, number>();

  // The key opens one person's health data, so it only ever serves that person's account.
  const isOwner = (email = '') =>
    Boolean(config.intervalsApiKey && config.intervalsUserEmail) &&
    email.trim().toLowerCase() === config.intervalsUserEmail;

  return new Hono<HonoAuthEnv>()
    .get('/status', auth, (c) => {
      const { userId, email } = c.get('auth');
      const at = lastSync.get(userId);
      return c.json(
        {
          data: {
            connected: isOwner(email),
            lastSyncedAt: at ? new Date(at).toISOString() : null,
          },
          error: null,
        },
        200
      );
    })
    .post(
      '/sync',
      auth,
      zValidator('json', syncSchema, createValidationHook('VALIDATION_ERROR', 'That sync request was not valid.')),
      async (c) => {
        const { userId, email } = c.get('auth');
        if (!isOwner(email)) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INTERVALS_NOT_CONNECTED',
                message: 'Intervals.icu is not set up for this account.',
              },
            },
            400
          );
        }
        const now = Date.now();
        if (c.req.valid('json').auto && now - (lastTry.get(userId) ?? 0) < AUTO_COOLDOWN_MS) {
          return c.json(
            { data: { skipped: true, daysUpdated: 0, workoutsAdded: 0 }, error: null },
            200
          );
        }
        lastTry.set(userId, now);

        try {
          const today = getManilaDateString();
          const month = addCalendarDays(today, -(SYNC_DAYS - 1));
          const yearAgo = addCalendarDays(today, -(MAX_DAYS - 1));
          const newestStepDay = (await lifeStore.listStepHistory(userId, yearAgo, today)).reduce(
            (max, d) => (d.date > max ? d.date : max),
            yearAgo
          );
          const from = newestStepDay < month ? newestStepDay : month;

          const days = parseIntervalsWellness(await client.fetchWellness(from, today)).filter(
            (d) => d.logDate >= from && d.logDate <= today
          );
          const [logs, cycleSettings, cycleLogs] = await Promise.all([
            lifeStore.listDailyEnergyLogs(userId, from, today),
            lifeStore.getCycleSettings(userId),
            lifeStore.listCycleLogs(userId),
          ]);
          const logByDate = new Map(logs.map((l) => [l.logDate, l]));

          const entries = days.flatMap((day) => {
            const saved = logByDate.get(day.logDate);
            const patch = mergeWatchDay(day, saved);
            if (!patch) return [];
            return [
              {
                logDate: day.logDate,
                patch: {
                  ...patch,
                  recommendedCapacityMinutes: computeDailyFocusCapacityMinutes({
                    energyLevel: saved?.energyLevel ?? null,
                    sleepMinutes: patch.sleepMinutes ?? saved?.sleepMinutes ?? null,
                    cyclePhase: computeCycleStatus(day.logDate, cycleSettings, cycleLogs).phase,
                  }),
                },
              },
            ];
          });
          await lifeStore.upsertDailyEnergyLogsBulk(userId, entries);

          // Workouts are a bonus: a failure here never loses the sleep and steps above.
          let workoutsAdded = 0;
          try {
            const found = parseIntervalsActivities(await client.fetchActivities(from, today));
            const saved = await lifeStore.listFitnessActivities(
              userId,
              addCalendarDays(from, -1),
              addCalendarDays(today, 1)
            );
            const starts = saved.map((a) => new Date(a.startAt).getTime());
            const fresh = found.filter(
              (a) => !starts.some((t) => Math.abs(t - Date.parse(a.startAt)) <= SAME_WORKOUT_MS)
            );
            workoutsAdded = await lifeStore.upsertFitnessActivities(
              userId,
              fresh.map((a) => ({ ...a, steps: null, source: 'huawei_api' as const }))
            );
          } catch {
            console.warn('[intervals-sync] workouts skipped this run');
          }

          lastSync.set(userId, Date.now());
          // Counts only (SECURITY.md §7).
          console.info(`[intervals-sync] days ${entries.length}, workouts ${workoutsAdded}`);
          return c.json(
            { data: { skipped: false, daysUpdated: entries.length, workoutsAdded }, error: null },
            200
          );
        } catch (err) {
          const badKey = err instanceof IntervalsKeyError;
          console.warn(
            `[intervals-sync] failed: ${badKey ? 'key refused' : 'request or save error'}`
          );
          return c.json(
            {
              data: null,
              error: badKey
                ? {
                    code: 'INTERVALS_KEY_REFUSED',
                    message:
                      'Intervals.icu did not accept the API key. Check INTERVALS_API_KEY in Render.',
                  }
                : {
                    code: 'INTERVALS_SYNC_ERROR',
                    message: 'Could not reach Intervals.icu right now. Try again shortly.',
                  },
            },
            502
          );
        }
      }
    );
}
