import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { computeCycleStatus } from '@chestlist/domain/cycle';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import { computeDailyFocusCapacityMinutes } from '@chestlist/domain/energy';
import {
  buildHuaweiAuthorizeUrl,
  describeHuaweiActivityPayloadShape,
  describeHuaweiCloudPayloadShape,
  HUAWEI_CLOUD_DATA_TYPES,
  HUAWEI_HEALTHKIT_POLYMERIZE_URL,
  HUAWEI_MIN_SCOPES,
  HUAWEI_OAUTH_TOKEN_URL,
  parseHuaweiCloudActivities,
  parseHuaweiCloudSamples,
} from '@chestlist/domain/huawei';
import { toManilaDate } from '@chestlist/domain/huaweiExport';
import type { ServerConfig } from '../../config.ts';
import {
  applyHuaweiGoals,
  HUAWEI_CALORIES_TYPE,
  HUAWEI_DAILY_POLYMERIZE_URL,
  HUAWEI_DAILY_SUMMARY_TYPE,
  HUAWEI_DISTANCE_TYPE,
  HUAWEI_GOAL_CONFIG_IDS,
  HUAWEI_GOALS_URL,
  HUAWEI_HEALTH_RECORDS_URL,
  HUAWEI_MENSTRUAL_RECORD_TYPE,
  mergeHuaweiPeriods,
  movementRings,
  movementYearTotals,
  parseHuaweiGoals,
  parseHuaweiMovementDays,
  parseHuaweiPeriods,
  type HuaweiGoalKey,
} from '@chestlist/domain/huaweiMovement';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import type { LifeStore } from '../../services/lifeStore.ts';
import type { PhaseFStore } from '../../services/phaseFStore.ts';
import { createHonoAuthMiddleware, readJsonBodySafe, type HonoAuthEnv } from '../middleware.ts';

export interface HuaweiOAuthTokenExchangeResult {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number;
  scopes: string[];
}

export interface HuaweiCloudClient {
  exchangeAuthCode(input: {
    code: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  }): Promise<HuaweiOAuthTokenExchangeResult>;
  refreshAccessToken(input: {
    refreshToken: string;
    clientId: string;
    clientSecret: string;
  }): Promise<HuaweiOAuthTokenExchangeResult>;
  /** Raw `sampleSet:polymerize` response for one time window (parsed by the domain layer). */
  fetchSamples(input: {
    accessToken: string;
    clientId: string;
    startMs: number;
    endMs: number;
  }): Promise<unknown>;
  /** Raw `activityRecords` response (recorded workouts) for a time range of at most 30 days. */
  fetchActivityRecords(input: {
    accessToken: string;
    clientId: string;
    startMs: number;
    endMs: number;
  }): Promise<unknown>;
  /** ADR-047: raw `sampleSet:dailyPolymerize` response for one data type over whole days. */
  fetchDailyStats?(input: {
    accessToken: string;
    clientId: string;
    dataType: string;
    startDay: string;
    endDay: string;
  }): Promise<unknown>;
  /** ADR-047: raw `sampleSet:polymerize` response for the given data types. */
  fetchSampleTypes?(input: {
    accessToken: string;
    clientId: string;
    dataTypes: string[];
    startMs: number;
    endMs: number;
  }): Promise<unknown>;
  /** ADR-047: raw activity-goal (`sampleConfigs`, type 9002) response for one goal id. */
  fetchGoal?(input: { accessToken: string; clientId: string; goalId: string }): Promise<unknown>;
  /** ADR-047: raw `healthRecords` response for one record type. */
  fetchHealthRecords?(input: {
    accessToken: string;
    clientId: string;
    dataType: string;
    startMs: number;
    endMs: number;
  }): Promise<unknown>;
}

function huaweiHeaders(accessToken: string, clientId: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json;charset=UTF-8',
    'x-client-id': clientId,
    'x-version': '1.0.0',
    'x-caller-trace-id': crypto.randomUUID(),
  };
}

/** Status only: response bodies may echo health data (SECURITY.md §7). */
async function huaweiJson(res: Response, label: string): Promise<unknown> {
  if (res.status === 401) throw new HuaweiCloudAuthError();
  if (!res.ok) {
    console.warn(`[huawei-sync] ${label} returned HTTP ${res.status}`);
    throw new Error(`Huawei ${label} request failed.`);
  }
  return (await res.json()) as unknown;
}

const HUAWEI_ACTIVITY_RECORDS_URL =
  'https://health-api.cloud.huawei.com/healthkit/v2/activityRecords';

/** Thrown by the cloud client when Huawei rejects the access token (reconnect needed). */
/** Huawei answered 403: the app's Health Kit access is not approved (or a scope is missing). */
export class HuaweiCloudForbiddenError extends Error {
  constructor() {
    super('Huawei Health Kit access is not approved yet.');
    this.name = 'HuaweiCloudForbiddenError';
  }
}

export class HuaweiCloudAuthError extends Error {
  constructor() {
    super('Huawei rejected the access token.');
    this.name = 'HuaweiCloudAuthError';
  }
}

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Each day's window starts 6h early so the night before (bedtime) is included. */
const SLEEP_LOOKBACK_MS = 6 * 60 * 60 * 1000;
const DEFAULT_SYNC_DAYS = 3;
const MAX_SYNC_DAYS = 7;
/** Catch-up limit when the last sync (or the last imported day) is far back. */
const MAX_CATCH_UP_DAYS = 30;
/** A cloud workout starting within 2 minutes of an existing one is the same walk. */
const SAME_WORKOUT_WINDOW_MS = 2 * 60 * 1000;
const AUTO_SYNC_COOLDOWN_MS = 15 * 60 * 1000;
/** After a 403 (Health Kit access not approved yet), automatic syncs wait this long. */
const PENDING_RETRY_MS = 6 * 60 * 60 * 1000;

function manilaDayStartMs(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) - MANILA_OFFSET_MS;
}

let loggedCloudShape = false;
let loggedActivityShape = false;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATE_TTL_MS = 10 * 60 * 1000;

function signOAuthState(userId: string, secretHex: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      exp: Date.now() + STATE_TTL_MS,
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secretHex).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyOAuthState(state: string, secretHex: string): string | null {
  const parts = state.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expected = crypto.createHmac('sha256', secretHex).update(payloadB64).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
    };
    if (!parsed.uid || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed.uid;
  } catch {
    return null;
  }
}

/**
 * Default live Huawei Health Kit Cloud REST API adapter (`health-api.cloud.huawei.com`).
 * Used whenever HUAWEI_CLIENT_ID & HUAWEI_CLIENT_SECRET are configured.
 */
function createLiveHuaweiCloudClient(): HuaweiCloudClient {
  return {
    async exchangeAuthCode({ code, clientId, clientSecret, redirectUri }) {
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
      });
      const res = await fetch(HUAWEI_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      if (!res.ok) {
        throw new Error('Huawei token exchange failed.');
      }
      const data = (await res.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        scope?: string;
      };
      if (!data.access_token) throw new Error('Huawei did not return an access token.');
      return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? null,
        expiresInSeconds: Number(data.expires_in) || 3600,
        scopes: data.scope ? data.scope.split(/\s+/).filter(Boolean) : [...HUAWEI_MIN_SCOPES],
      };
    },

    async refreshAccessToken({ refreshToken, clientId, clientSecret }) {
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      });
      const res = await fetch(HUAWEI_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      if (!res.ok) {
        throw new Error('Huawei token refresh failed.');
      }
      const data = (await res.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        scope?: string;
      };
      if (!data.access_token) throw new Error('Huawei refresh did not return an access token.');
      return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? null,
        expiresInSeconds: Number(data.expires_in) || 3600,
        scopes: data.scope ? data.scope.split(/\s+/).filter(Boolean) : [...HUAWEI_MIN_SCOPES],
      };
    },

    async fetchSamples({ accessToken, clientId, startMs, endMs }) {
      const res = await fetch(HUAWEI_HEALTHKIT_POLYMERIZE_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json;charset=UTF-8',
          'x-client-id': clientId,
          'x-version': '1.0.0',
          'x-caller-trace-id': crypto.randomUUID(),
        },
        body: JSON.stringify({
          polymerizeWith: HUAWEI_CLOUD_DATA_TYPES.map((dataTypeName) => ({ dataTypeName })),
          startTime: startMs,
          endTime: endMs,
        }),
      });
      if (res.status === 401) throw new HuaweiCloudAuthError();
      if (res.status === 403) {
        console.warn('[huawei-sync] polymerize returned HTTP 403');
        throw new HuaweiCloudForbiddenError();
      }
      if (!res.ok) {
        // Status only: response bodies may echo health data (SECURITY.md §7).
        console.warn(`[huawei-sync] polymerize returned HTTP ${res.status}`);
        throw new Error('Huawei Health Service Kit cloud sync returned an error.');
      }
      return (await res.json()) as unknown;
    },

    async fetchActivityRecords({ accessToken, clientId, startMs, endMs }) {
      const url = `${HUAWEI_ACTIVITY_RECORDS_URL}?startTime=${startMs}&endTime=${endMs}`;
      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json;charset=UTF-8',
          'x-client-id': clientId,
          'x-version': '1.0.0',
          'x-caller-trace-id': crypto.randomUUID(),
        },
      });
      if (res.status === 401) throw new HuaweiCloudAuthError();
      if (!res.ok) {
        console.warn(`[huawei-sync] activityRecords returned HTTP ${res.status}`);
        throw new Error('Huawei exercise records request failed.');
      }
      return (await res.json()) as unknown;
    },

    async fetchDailyStats({ accessToken, clientId, dataType, startDay, endDay }) {
      const res = await fetch(HUAWEI_DAILY_POLYMERIZE_URL, {
        method: 'POST',
        headers: huaweiHeaders(accessToken, clientId),
        body: JSON.stringify({
          dataTypes: [dataType],
          startDay: startDay.replaceAll('-', ''),
          endDay: endDay.replaceAll('-', ''),
          timeZone: '+0800',
        }),
      });
      return huaweiJson(res, 'dailyPolymerize');
    },

    async fetchSampleTypes({ accessToken, clientId, dataTypes, startMs, endMs }) {
      const res = await fetch(HUAWEI_HEALTHKIT_POLYMERIZE_URL, {
        method: 'POST',
        headers: huaweiHeaders(accessToken, clientId),
        body: JSON.stringify({
          polymerizeWith: dataTypes.map((dataTypeName) => ({ dataTypeName })),
          startTime: startMs,
          endTime: endMs,
        }),
      });
      return huaweiJson(res, 'polymerize (movement)');
    },

    async fetchGoal({ accessToken, clientId, goalId }) {
      const res = await fetch(`${HUAWEI_GOALS_URL}?type=9002&id=${encodeURIComponent(goalId)}`, {
        headers: huaweiHeaders(accessToken, clientId),
      });
      return huaweiJson(res, 'goals');
    },

    async fetchHealthRecords({ accessToken, clientId, dataType, startMs, endMs }) {
      const url = `${HUAWEI_HEALTH_RECORDS_URL}?dataType=${encodeURIComponent(dataType)}&startTime=${startMs}&endTime=${endMs}`;
      const res = await fetch(url, { headers: huaweiHeaders(accessToken, clientId) });
      return huaweiJson(res, 'healthRecords');
    },
  };
}

/** Collects count-only notes for one sync; any step may fail without stopping the others. */
async function optionalStep<T>(label: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof HuaweiCloudAuthError) throw err;
    console.warn(`[huawei-sync] ${label} skipped this run`);
    return null;
  }
}

const syncBodySchema = z.object({
  /** Last day to sync (defaults to today in Asia/Manila). */
  date: z.string().regex(DATE_RE).optional(),
  /** How many days back from `date` to sync, including it. */
  days: z.number().int().min(1).max(MAX_SYNC_DAYS).optional(),
  /** Background sync on app open: skipped if the last sync was under 15 minutes ago. */
  auto: z.boolean().optional(),
});

export function createHonoHuaweiRouter(options: {
  config: ServerConfig;
  phaseFStore: PhaseFStore;
  lifeStore: LifeStore;
  verifyToken: TokenVerifier;
  huaweiClient?: HuaweiCloudClient;
}) {
  /** When Huawei last refused each user. In memory only: a restart just means one extra try. */
  const refusedAt = new Map<string, number>();
  const { config, phaseFStore, lifeStore, verifyToken } = options;
  const huaweiClient = options.huaweiClient ?? createLiveHuaweiCloudClient();
  const auth = createHonoAuthMiddleware(verifyToken);
  const oauthConfigured = Boolean(config.huaweiClientId && config.huaweiClientSecret);

  async function syncHuaweiExtras(input: {
    userId: string;
    accessToken: string;
    startDate: string;
    endDate: string;
    nowMs: number;
  }): Promise<{ movementDays: number; periods: number }> {
    const { userId, accessToken, startDate, endDate, nowMs } = input;
    const clientId = config.huaweiClientId;
    const payloads: unknown[] = [];

    if (huaweiClient.fetchDailyStats) {
      const p = await optionalStep('daily activity summary', () =>
        huaweiClient.fetchDailyStats!({
          accessToken,
          clientId,
          dataType: HUAWEI_DAILY_SUMMARY_TYPE,
          startDay: startDate,
          endDay: endDate,
        })
      );
      if (p) payloads.push(p);
    }
    if (huaweiClient.fetchSampleTypes) {
      const p = await optionalStep('distance & calories', () =>
        huaweiClient.fetchSampleTypes!({
          accessToken,
          clientId,
          dataTypes: [HUAWEI_DISTANCE_TYPE, HUAWEI_CALORIES_TYPE],
          startMs: manilaDayStartMs(startDate),
          endMs: Math.min(manilaDayStartMs(endDate) + DAY_MS - 1, nowMs),
        })
      );
      if (p) payloads.push(p);
    }

    const goalResponses: Partial<Record<HuaweiGoalKey, unknown>> = {};
    if (huaweiClient.fetchGoal) {
      for (const key of Object.keys(HUAWEI_GOAL_CONFIG_IDS) as HuaweiGoalKey[]) {
        goalResponses[key] = await optionalStep(`goal ${key}`, () =>
          huaweiClient.fetchGoal!({ accessToken, clientId, goalId: HUAWEI_GOAL_CONFIG_IDS[key] })
        );
      }
    }

    let movementDays = 0;
    const days = applyHuaweiGoals(
      parseHuaweiMovementDays(payloads),
      parseHuaweiGoals(goalResponses)
    ).filter((d) => d.logDate >= startDate && d.logDate <= endDate);
    if (days.length > 0) movementDays = await lifeStore.upsertMovementDays(userId, days);

    let periods = 0;
    const cycleSettings = await lifeStore.getCycleSettings(userId);
    // Periods are imported only when cycle tracking is on and its consent was accepted.
    if (
      huaweiClient.fetchHealthRecords &&
      cycleSettings.trackingEnabled &&
      cycleSettings.consentAcceptedAt
    ) {
      const records = await optionalStep('menstrual cycle', () =>
        huaweiClient.fetchHealthRecords!({
          accessToken,
          clientId,
          dataType: HUAWEI_MENSTRUAL_RECORD_TYPE,
          startMs: manilaDayStartMs(addCalendarDays(startDate, -45)),
          endMs: Math.min(manilaDayStartMs(endDate) + DAY_MS - 1, nowMs),
        })
      );
      if (records) {
        const existing = await lifeStore.listCycleLogs(userId);
        const toSave = mergeHuaweiPeriods(parseHuaweiPeriods([records]), existing);
        for (const p of toSave) {
          // A period Huawei re-dated replaces its own earlier import instead of duplicating it.
          for (const old of existing) {
            const oldEnd = old.periodEndDate ?? old.periodStartDate;
            if (
              old.source === 'huawei_api' &&
              old.periodStartDate !== p.startDate &&
              old.periodStartDate <= p.endDate &&
              p.startDate <= oldEnd
            ) {
              await lifeStore.deleteCycleLog(userId, old.id);
            }
          }
          await lifeStore.upsertCycleLog(userId, {
            periodStartDate: p.startDate,
            periodEndDate: p.endDate,
            source: 'huawei_api',
          });
          periods += 1;
        }
      }
    }
    // Counts only (SECURITY.md §7).
    console.info(`[huawei-sync] movement days ${movementDays}, periods ${periods}`);
    return { movementDays, periods };
  }

  return (
    new Hono<HonoAuthEnv>()
      // 1. Check Tier 3 Huawei Cloud OAuth Status
      .get('/status', auth, async (c) => {
        try {
          const record = await phaseFStore.getHuaweiIntegration(c.get('auth').userId);
          return c.json(
            {
              data: {
                oauthConfigured,
                status: record?.status ?? 'disconnected',
                scopes: record?.scopes ?? [],
                lastSyncedAt: record?.lastSyncedAt ?? null,
                redirectUri: config.huaweiRedirectUri,
              },
              error: null,
            },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'HUAWEI_STATUS_ERROR',
                message: 'Could not check Huawei Health connection status right now.',
              },
            },
            500
          );
        }
      })
      // 2. Generate Signed OAuth 2.0 Authorization URL
      .get('/auth-url', auth, (c) => {
        if (!oauthConfigured) {
          return c.json(
            {
              data: null,
              error: {
                code: 'HUAWEI_NOT_CONFIGURED',
                message:
                  'Add HUAWEI_CLIENT_ID and HUAWEI_CLIENT_SECRET in your server environment (Huawei AppGallery Connect Developer Sandbox) to enable direct cloud sync.',
              },
            },
            400
          );
        }

        const state = signOAuthState(c.get('auth').userId, config.healthTokenEncryptionKey);
        const authUrl = buildHuaweiAuthorizeUrl({
          clientId: config.huaweiClientId,
          redirectUri: config.huaweiRedirectUri,
          state,
        });

        return c.json(
          {
            data: {
              authUrl,
              scopes: [...HUAWEI_MIN_SCOPES],
              redirectUri: config.huaweiRedirectUri,
            },
            error: null,
          },
          200
        );
      })
      // 3. OAuth 2.0 Callback (CSRF-verified via HMAC state, AES-256-GCM encrypted token storage)
      .get('/callback', async (c) => {
        const code = (c.req.query('code') ?? '').trim();
        const state = (c.req.query('state') ?? '').trim();
        const wantsJson = (c.req.header('accept') ?? '').includes('application/json');

        if (!code || !state) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_HUAWEI_CALLBACK',
                message: 'Missing authorization code or state parameter.',
              },
            },
            400
          );
        }

        const userId = verifyOAuthState(state, config.healthTokenEncryptionKey);
        if (!userId) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INVALID_HUAWEI_STATE',
                message:
                  'Huawei authorization link expired or is invalid. Please try connecting again.',
              },
            },
            400
          );
        }

        try {
          const exchanged = await huaweiClient.exchangeAuthCode({
            code,
            clientId: config.huaweiClientId,
            clientSecret: config.huaweiClientSecret,
            redirectUri: config.huaweiRedirectUri,
          });

          const expiresAt = new Date(
            Date.now() + Math.max(60, exchanged.expiresInSeconds - 60) * 1000
          ).toISOString();

          refusedAt.delete(userId);
          await phaseFStore.saveHuaweiTokens(userId, {
            accessToken: exchanged.accessToken,
            refreshToken: exchanged.refreshToken,
            tokenExpiresAt: expiresAt,
            scopes: exchanged.scopes,
          });

          if (wantsJson) {
            return c.json({ data: { connected: true }, error: null }, 200);
          }

          const redirectTarget = `${config.appUrl.replace(/\/+$/, '')}/?huawei=connected`;
          return c.redirect(redirectTarget, 302);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'HUAWEI_TOKEN_EXCHANGE_FAILED',
                message: 'Could not complete Huawei Health sign-in right now.',
              },
            },
            502
          );
        }
      })
      // 4. Pull Sleep, Steps, HR & Stress from Huawei Health Kit Cloud API
      .post('/sync', auth, async (c) => {
        const rawBody = await readJsonBodySafe(c);
        const parsed = syncBodySchema.safeParse(rawBody ?? {});
        if (!parsed.success) {
          return c.json(
            {
              data: null,
              error: { code: 'INVALID_SYNC_DATE', message: 'Use YYYY-MM-DD date format.' },
            },
            400
          );
        }

        const userId = c.get('auth').userId;
        const today = getManilaDateString();
        const endDate = parsed.data.date && parsed.data.date < today ? parsed.data.date : today;

        try {
          const stored = await phaseFStore.getHuaweiIntegration(userId);
          if (!stored || stored.status !== 'connected' || !stored.accessToken) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'HUAWEI_NOT_CONNECTED',
                  message: 'Connect your Huawei Health account first before syncing.',
                },
              },
              400
            );
          }

          if (
            parsed.data.auto &&
            (Date.now() - (refusedAt.get(userId) ?? 0) < PENDING_RETRY_MS ||
              (stored.lastSyncedAt &&
                Date.now() - new Date(stored.lastSyncedAt).getTime() < AUTO_SYNC_COOLDOWN_MS))
          ) {
            return c.json(
              {
                data: { synced: false, skipped: true, syncedDates: [], logDate: endDate },
                error: null,
              },
              200
            );
          }

          // Explicit `days` syncs exactly that window. Otherwise catch up from the last sync (or, on
          // the first sync, from the newest day already in Chestlist, e.g. a Huawei export import),
          // always covering at least the last 3 days and at most 30.
          let startDate = addCalendarDays(endDate, -((parsed.data.days ?? DEFAULT_SYNC_DAYS) - 1));
          if (parsed.data.days == null) {
            const floor = addCalendarDays(endDate, -(MAX_CATCH_UP_DAYS - 1));
            let anchor: string | null = stored.lastSyncedAt
              ? toManilaDate(new Date(stored.lastSyncedAt).getTime())
              : null;
            if (!anchor) {
              const history = await lifeStore.listStepHistory(userId, floor, endDate);
              anchor = history.reduce<string | null>(
                (latest, d) => (latest == null || d.date > latest ? d.date : latest),
                null
              );
            }
            if (anchor && anchor < startDate) startDate = anchor < floor ? floor : anchor;
          }

          let activeAccessToken = stored.accessToken;
          const isExpired =
            stored.tokenExpiresAt != null &&
            new Date(stored.tokenExpiresAt).getTime() <= Date.now();

          if (isExpired) {
            if (!stored.refreshToken) {
              await phaseFStore.markHuaweiReconnectRequired(userId);
              return c.json(
                {
                  data: null,
                  error: {
                    code: 'HUAWEI_RECONNECT_REQUIRED',
                    message: 'Your Huawei Health session expired. Please reconnect.',
                  },
                },
                401
              );
            }
            try {
              const refreshed = await huaweiClient.refreshAccessToken({
                refreshToken: stored.refreshToken,
                clientId: config.huaweiClientId,
                clientSecret: config.huaweiClientSecret,
              });
              activeAccessToken = refreshed.accessToken;
              await phaseFStore.saveHuaweiTokens(userId, {
                accessToken: refreshed.accessToken,
                refreshToken: refreshed.refreshToken,
                tokenExpiresAt: new Date(
                  Date.now() + Math.max(60, refreshed.expiresInSeconds - 60) * 1000
                ).toISOString(),
                scopes: refreshed.scopes,
              });
            } catch {
              await phaseFStore.markHuaweiReconnectRequired(userId);
              return c.json(
                {
                  data: null,
                  error: {
                    code: 'HUAWEI_RECONNECT_REQUIRED',
                    message: 'Could not refresh Huawei Health access. Please reconnect.',
                  },
                },
                401
              );
            }
          }

          // One request per day (each starting 6h early for the night's sleep); overlaps are
          // deduplicated by the domain parser.
          const payloads: unknown[] = [];
          const nowMs = Date.now();
          for (let date = startDate; date <= endDate; date = addCalendarDays(date, 1)) {
            const dayStart = manilaDayStartMs(date);
            const windowEnd = Math.min(dayStart + DAY_MS - 1, nowMs);
            if (windowEnd <= dayStart - SLEEP_LOOKBACK_MS) continue;
            payloads.push(
              await huaweiClient.fetchSamples({
                accessToken: activeAccessToken,
                clientId: config.huaweiClientId,
                startMs: dayStart - SLEEP_LOOKBACK_MS,
                endMs: windowEnd,
              })
            );
          }

          if (!loggedCloudShape) {
            loggedCloudShape = true;
            console.info(
              `[huawei-sync] response shape: ${describeHuaweiCloudPayloadShape(payloads)}`
            );
          }

          const days = parseHuaweiCloudSamples(payloads).filter(
            (d) => d.logDate >= startDate && d.logDate <= endDate
          );

          // Recorded workouts. Optional: if this permission was not granted, steps & sleep still sync.
          let activitiesSynced = 0;
          try {
            const activityPayload = await huaweiClient.fetchActivityRecords({
              accessToken: activeAccessToken,
              clientId: config.huaweiClientId,
              startMs: manilaDayStartMs(startDate),
              endMs: Math.min(manilaDayStartMs(endDate) + DAY_MS - 1, nowMs),
            });
            if (!loggedActivityShape) {
              loggedActivityShape = true;
              console.info(
                `[huawei-sync] workouts shape: ${describeHuaweiActivityPayloadShape([activityPayload])}`
              );
            }
            const existing = await lifeStore.listFitnessActivities(
              userId,
              addCalendarDays(startDate, -1),
              addCalendarDays(endDate, 1)
            );
            const existingIds = new Set(existing.map((a) => a.externalId));
            const existingStarts = existing.map((a) => new Date(a.startAt).getTime());
            const fresh = parseHuaweiCloudActivities([activityPayload]).filter(
              (a) =>
                existingIds.has(a.externalId) ||
                !existingStarts.some(
                  (t) => Math.abs(t - new Date(a.startAt).getTime()) <= SAME_WORKOUT_WINDOW_MS
                )
            );
            activitiesSynced = await lifeStore.upsertFitnessActivities(
              userId,
              fresh.map((a) => ({
                externalId: a.externalId,
                activityDate: a.date,
                kind: a.kind,
                startAt: a.startAt,
                durationMinutes: a.durationMinutes,
                distanceMeters: a.distanceMeters,
                steps: a.steps,
                source: 'huawei_api' as const,
              }))
            );
          } catch (err) {
            if (err instanceof HuaweiCloudAuthError) throw err;
            console.warn('[huawei-sync] workouts skipped this run');
          }

          // ADR-047: movement, goals and periods. Each is optional (scope may not be granted yet).
          const extra = await syncHuaweiExtras({
            userId,
            accessToken: activeAccessToken,
            startDate,
            endDate,
            nowMs,
          });

          const [existingLogs, cycleSettings, cycleLogs] = await Promise.all([
            lifeStore.listDailyEnergyLogs(userId, startDate, endDate),
            lifeStore.getCycleSettings(userId),
            lifeStore.listCycleLogs(userId),
          ]);
          const existingByDate = new Map(existingLogs.map((log) => [log.logDate, log]));

          await lifeStore.upsertDailyEnergyLogsBulk(
            userId,
            days.map((metrics) => {
              const existing = existingByDate.get(metrics.logDate);
              const cycleStatus = computeCycleStatus(metrics.logDate, cycleSettings, cycleLogs);
              return {
                logDate: metrics.logDate,
                patch: {
                  sleepMinutes: metrics.sleepMinutes ?? undefined,
                  bedtime: metrics.bedtime ?? undefined,
                  wakeTime: metrics.wakeTime ?? undefined,
                  sleepStages: metrics.sleepStages ?? undefined,
                  restingHr: metrics.restingHr ?? undefined,
                  stressScore: metrics.stressScore ?? undefined,
                  steps: metrics.steps ?? undefined,
                  recommendedCapacityMinutes: computeDailyFocusCapacityMinutes({
                    energyLevel: existing?.energyLevel ?? null,
                    sleepMinutes: metrics.sleepMinutes ?? existing?.sleepMinutes ?? null,
                    cyclePhase: cycleStatus.phase,
                  }),
                  source: 'huawei_api',
                },
              };
            })
          );

          await phaseFStore.touchHuaweiLastSynced(userId);
          refusedAt.delete(userId);

          // Counts only — never raw biometric values or tokens (SECURITY.md §7)
          const syncedDates = days.map((d) => d.logDate).sort();
          return c.json(
            {
              data: {
                synced: true,
                skipped: false,
                syncedDates,
                activitiesSynced,
                movementDaysSynced: extra.movementDays,
                periodsImported: extra.periods,
                fromDate: startDate,
                logDate: endDate,
                source: 'huawei_api',
              },
              error: null,
            },
            200
          );
        } catch (err) {
          if (err instanceof HuaweiCloudAuthError) {
            await phaseFStore.markHuaweiReconnectRequired(userId).catch(() => undefined);
            return c.json(
              {
                data: null,
                error: {
                  code: 'HUAWEI_RECONNECT_REQUIRED',
                  message: 'Huawei Health asked you to sign in again. Please reconnect.',
                },
              },
              401
            );
          }
          if (err instanceof HuaweiCloudForbiddenError) {
            refusedAt.set(userId, Date.now());
            return c.json(
              {
                data: null,
                error: {
                  code: 'HUAWEI_ACCESS_PENDING',
                  message:
                    "Huawei hasn't approved Chestlist's Health Kit access yet. Your connection is saved; syncing starts once Huawei approves.",
                },
              },
              403
            );
          }
          return c.json(
            {
              data: null,
              error: {
                code: 'HUAWEI_SYNC_ERROR',
                message: 'Could not pull data from Huawei Health right now. Try again shortly.',
              },
            },
            502
          );
        }
      })
      // ADR-047: Today's movement card + year totals for Wrapped
      .get('/movement', auth, async (c) => {
        const date = c.req.query('date');
        if (!date || !DATE_RE.test(date)) {
          return c.json(
            {
              data: null,
              error: {
                code: 'VALIDATION_ERROR',
                message: 'A valid date (YYYY-MM-DD) is required.',
              },
            },
            400
          );
        }
        try {
          const userId = c.get('auth').userId;
          const year = Number(date.slice(0, 4));
          const [days, activities, fitness] = await Promise.all([
            lifeStore.listMovementDays(userId, `${year}-01-01`, `${year}-12-31`),
            lifeStore.listFitnessActivities(userId, `${year}-01-01`, `${year}-12-31`),
            lifeStore.getFitnessSettings(userId),
          ]);
          const today = days.find((d) => d.logDate === date) ?? null;
          const walks = activities.filter((a) => a.activityDate === date);
          return c.json(
            {
              data: {
                date,
                day: today,
                rings: today ? movementRings(today) : [],
                today: {
                  walkingKm:
                    Math.round(
                      walks
                        .filter((a) => a.kind === 'walk' || a.kind === 'hike')
                        .reduce((s, a) => s + (a.distanceMeters ?? 0), 0) / 100
                    ) / 10,
                  runningKm:
                    Math.round(
                      walks
                        .filter((a) => a.kind === 'run')
                        .reduce((s, a) => s + (a.distanceMeters ?? 0), 0) / 100
                    ) / 10,
                },
                year: movementYearTotals(year, days, activities, fitness.dailyStepGoal),
              },
              error: null,
            },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'HUAWEI_MOVEMENT_ERROR',
                message: 'Could not load your movement right now.',
              },
            },
            500
          );
        }
      })
      // 5. Disconnect & Wipe Encrypted Huawei Tokens Immediately
      .delete('/disconnect', auth, async (c) => {
        try {
          await phaseFStore.disconnectHuawei(c.get('auth').userId);
          return c.json(
            {
              data: {
                oauthConfigured,
                status: 'disconnected',
                scopes: [],
                lastSyncedAt: null,
                redirectUri: config.huaweiRedirectUri,
              },
              error: null,
            },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'HUAWEI_DISCONNECT_ERROR',
                message: 'Could not disconnect Huawei Health right now.',
              },
            },
            500
          );
        }
      })
  );
}
