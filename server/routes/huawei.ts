import crypto from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { ServerConfig } from '../config.ts';
import type { AuthenticatedRequest } from '../middleware/authJwt.ts';
import type { LifeStore } from '../services/lifeStore.ts';
import type { PhaseFStore } from '../services/phaseFStore.ts';
import { getManilaDateString } from '../../src/domain/dates.ts';
import { computeCycleStatus } from '../../src/domain/cycle.ts';
import { computeDailyFocusCapacityMinutes } from '../../src/domain/energy.ts';
import {
  buildHuaweiAuthorizeUrl,
  HUAWEI_HEALTHKIT_POLYMERIZE_URL,
  HUAWEI_MIN_SCOPES,
  HUAWEI_OAUTH_TOKEN_URL,
  normalizeHuaweiDayMetrics,
  type HuaweiNormalizedDayMetrics,
} from '../../src/domain/huawei.ts';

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
  fetchDayMetrics(input: {
    accessToken: string;
    logDate: string;
  }): Promise<HuaweiNormalizedDayMetrics>;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATE_TTL_MS = 10 * 60 * 1000;

export const HUAWEI_OAUTH_COOKIE_NAME = 'chestlist_huawei_oauth';

/**
 * Signs the OAuth state with the user id AND a per-browser nonce. The nonce is also kept in an
 * HttpOnly cookie, so a state minted for one account cannot be completed in someone else's browser
 * (which would attach the victim's Huawei Health tokens to the attacker's Chestlist account).
 */
function signOAuthState(userId: string, browserNonce: string, secretHex: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      exp: Date.now() + STATE_TTL_MS,
      bn: crypto.createHash('sha256').update(browserNonce).digest('base64url'),
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', secretHex)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyOAuthState(state: string, browserNonce: string, secretHex: string): string | null {
  const parts = state.split('.');
  if (parts.length !== 2 || !browserNonce) return null;
  const [payloadB64, sig] = parts;
  const expected = crypto
    .createHmac('sha256', secretHex)
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
      bn?: string;
    };
    if (!parsed.uid || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    const nonceHash = crypto.createHash('sha256').update(browserNonce).digest('base64url');
    const x = Buffer.from(parsed.bn || '', 'utf8');
    const y = Buffer.from(nonceHash, 'utf8');
    if (x.length !== y.length || !crypto.timingSafeEqual(x, y)) return null;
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

    async fetchDayMetrics({ accessToken, logDate }) {
      // Query Manila calendar day bounds [00:00..23:59:59 UTC+8] via Huawei polymerize endpoint
      const [y, m, d] = logDate.split('-').map(Number);
      const startTime = Date.UTC(y, m - 1, d, 0, 0, 0) - 8 * 60 * 60 * 1000;
      const endTime = startTime + 24 * 60 * 60 * 1000 - 1;

      const res = await fetch(HUAWEI_HEALTHKIT_POLYMERIZE_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          polymerizeWith: [
            { dataTypeName: 'com.huawei.continuous.steps.delta' },
            { dataTypeName: 'com.huawei.continuous.sleep.fragment' },
            { dataTypeName: 'com.huawei.instantaneous.heart_rate' },
            { dataTypeName: 'com.huawei.instantaneous.stress' },
          ],
          startTime,
          endTime,
        }),
      });

      if (!res.ok) {
        throw new Error('Huawei Health Kit cloud sync returned an error.');
      }

      const payload = (await res.json()) as {
        group?: Array<{
          sampleSet?: Array<{
            dataCollectorId?: string;
            samplePoints?: Array<{ value?: Array<{ intValue?: number; floatValue?: number }> }>;
          }>;
        }>;
      };

      let stepsTotal = 0;
      let hasSteps = false;
      let hrSum = 0;
      let hrCount = 0;
      let stressSum = 0;
      let stressCount = 0;
      let sleepMinutesTotal = 0;

      for (const grp of payload.group ?? []) {
        for (const set of grp.sampleSet ?? []) {
          const cid = (set.dataCollectorId || '').toLowerCase();
          for (const pt of set.samplePoints ?? []) {
            const firstVal = pt.value?.[0];
            const num =
              typeof firstVal?.intValue === 'number'
                ? firstVal.intValue
                : typeof firstVal?.floatValue === 'number'
                  ? firstVal.floatValue
                  : null;
            if (num == null) continue;
            if (cid.includes('steps')) {
              stepsTotal += num;
              hasSteps = true;
            } else if (cid.includes('heart_rate')) {
              hrSum += num;
              hrCount += 1;
            } else if (cid.includes('stress')) {
              stressSum += num;
              stressCount += 1;
            } else if (cid.includes('sleep')) {
              sleepMinutesTotal += num;
            }
          }
        }
      }

      return normalizeHuaweiDayMetrics({
        logDate,
        sleepMinutes: sleepMinutesTotal > 0 ? sleepMinutesTotal : null,
        steps: hasSteps ? stepsTotal : null,
        restingHr: hrCount > 0 ? hrSum / hrCount : null,
        stressScore: stressCount > 0 ? stressSum / stressCount : null,
      });
    },
  };
}

const syncBodySchema = z.object({
  date: z.string().regex(DATE_RE).optional(),
});

export function createHuaweiRouter(options: {
  config: ServerConfig;
  phaseFStore: PhaseFStore;
  lifeStore: LifeStore;
  authJwt: RequestHandler;
  huaweiClient?: HuaweiCloudClient;
}): Router {
  const { config, phaseFStore, lifeStore, authJwt } = options;
  const huaweiClient = options.huaweiClient ?? createLiveHuaweiCloudClient();
  const router = Router();

  const oauthConfigured = Boolean(config.huaweiClientId && config.huaweiClientSecret);

  // 1. Check Tier 3 Huawei Cloud OAuth Status
  router.get('/status', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const record = await phaseFStore.getHuaweiIntegration(req.authUser!.id);
      res.json({
        data: {
          oauthConfigured,
          status: record?.status ?? 'disconnected',
          scopes: record?.scopes ?? [],
          lastSyncedAt: record?.lastSyncedAt ?? null,
          redirectUri: config.huaweiRedirectUri,
        },
        error: null,
      });
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'HUAWEI_STATUS_ERROR',
          message: 'Could not check Huawei Health connection status right now.',
        },
      });
    }
  });

  // 2. Generate Signed OAuth 2.0 Authorization URL
  router.get('/auth-url', authJwt, (req: AuthenticatedRequest, res: Response) => {
    if (!oauthConfigured) {
      res.status(400).json({
        data: null,
        error: {
          code: 'HUAWEI_NOT_CONFIGURED',
          message:
            'Add HUAWEI_CLIENT_ID and HUAWEI_CLIENT_SECRET in your server environment (Huawei AppGallery Connect Developer Sandbox) to enable direct cloud sync.',
        },
      });
      return;
    }

    const browserNonce = crypto.randomBytes(24).toString('base64url');
    res.cookie(HUAWEI_OAUTH_COOKIE_NAME, browserNonce, {
      httpOnly: true,
      secure: config.isProd,
      // Lax so the cookie survives Huawei's top-level redirect back to /callback
      sameSite: 'lax',
      path: '/api/v1/integrations/huawei',
      maxAge: STATE_TTL_MS,
    });
    const state = signOAuthState(req.authUser!.id, browserNonce, config.healthTokenEncryptionKey);
    const authUrl = buildHuaweiAuthorizeUrl({
      clientId: config.huaweiClientId,
      redirectUri: config.huaweiRedirectUri,
      state,
    });

    res.json({
      data: {
        authUrl,
        scopes: [...HUAWEI_MIN_SCOPES],
        redirectUri: config.huaweiRedirectUri,
      },
      error: null,
    });
  });

  // 3. OAuth 2.0 Callback (CSRF-verified via HMAC state, AES-256-GCM encrypted token storage)
  router.get('/callback', async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const wantsJson = req.header('accept')?.includes('application/json');

    if (!code || !state) {
      res.status(400).json({
        data: null,
        error: {
          code: 'INVALID_HUAWEI_CALLBACK',
          message: 'Missing authorization code or state parameter.',
        },
      });
      return;
    }

    const browserNonce =
      typeof req.cookies?.[HUAWEI_OAUTH_COOKIE_NAME] === 'string'
        ? req.cookies[HUAWEI_OAUTH_COOKIE_NAME]
        : '';
    const userId = verifyOAuthState(state, browserNonce, config.healthTokenEncryptionKey);
    if (!userId) {
      res.status(400).json({
        data: null,
        error: {
          code: 'INVALID_HUAWEI_STATE',
          message: 'Huawei authorization link expired or is invalid. Please try connecting again.',
        },
      });
      return;
    }

    // The nonce has done its job; drop it so it is not reused for a later login
    res.clearCookie(HUAWEI_OAUTH_COOKIE_NAME, { path: '/api/v1/integrations/huawei' });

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

      await phaseFStore.saveHuaweiTokens(userId, {
        accessToken: exchanged.accessToken,
        refreshToken: exchanged.refreshToken,
        tokenExpiresAt: expiresAt,
        scopes: exchanged.scopes,
      });

      if (wantsJson) {
        res.json({ data: { connected: true }, error: null });
        return;
      }

      const redirectTarget = `${config.appUrl.replace(/\/+$/, '')}/?huawei=connected`;
      res.redirect(302, redirectTarget);
    } catch {
      res.status(502).json({
        data: null,
        error: {
          code: 'HUAWEI_TOKEN_EXCHANGE_FAILED',
          message: 'Could not complete Huawei Health sign-in right now.',
        },
      });
    }
  });

  // 4. Pull Sleep, Steps, HR & Stress from Huawei Health Kit Cloud API
  router.post('/sync', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = syncBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_SYNC_DATE', message: 'Use YYYY-MM-DD date format.' },
      });
      return;
    }

    const userId = req.authUser!.id;
    const logDate = parsed.data.date || getManilaDateString();

    try {
      const stored = await phaseFStore.getHuaweiIntegration(userId);
      if (!stored || stored.status !== 'connected' || !stored.accessToken) {
        res.status(400).json({
          data: null,
          error: {
            code: 'HUAWEI_NOT_CONNECTED',
            message: 'Connect your Huawei Health account first before syncing.',
          },
        });
        return;
      }

      let activeAccessToken = stored.accessToken;
      const isExpired =
        stored.tokenExpiresAt != null && new Date(stored.tokenExpiresAt).getTime() <= Date.now();

      if (isExpired) {
        if (!stored.refreshToken) {
          await phaseFStore.markHuaweiReconnectRequired(userId);
          res.status(401).json({
            data: null,
            error: {
              code: 'HUAWEI_RECONNECT_REQUIRED',
              message: 'Your Huawei Health session expired. Please reconnect.',
            },
          });
          return;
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
          res.status(401).json({
            data: null,
            error: {
              code: 'HUAWEI_RECONNECT_REQUIRED',
              message: 'Could not refresh Huawei Health access. Please reconnect.',
            },
          });
          return;
        }
      }

      const rawMetrics = await huaweiClient.fetchDayMetrics({
        accessToken: activeAccessToken,
        logDate,
      });
      const metrics = normalizeHuaweiDayMetrics(rawMetrics);

      const [existingLog, cycleSettings, cycleLogs] = await Promise.all([
        lifeStore.getDailyEnergyLog(userId, logDate),
        lifeStore.getCycleSettings(userId),
        lifeStore.listCycleLogs(userId),
      ]);

      const mergedSleep = metrics.sleepMinutes ?? existingLog?.sleepMinutes ?? null;
      const cycleStatus = computeCycleStatus(logDate, cycleSettings, cycleLogs);
      const recommendedCapacityMinutes = computeDailyFocusCapacityMinutes({
        energyLevel: existingLog?.energyLevel ?? null,
        sleepMinutes: mergedSleep,
        cyclePhase: cycleStatus.phase,
      });

      const saved = await lifeStore.upsertDailyEnergyLog(userId, logDate, {
        sleepMinutes: metrics.sleepMinutes ?? undefined,
        bedtime: metrics.bedtime ?? undefined,
        wakeTime: metrics.wakeTime ?? undefined,
        sleepScore: metrics.sleepScore ?? undefined,
        sleepStages: metrics.sleepStages ?? undefined,
        restingHr: metrics.restingHr ?? undefined,
        stressScore: metrics.stressScore ?? undefined,
        steps: metrics.steps ?? undefined,
        recommendedCapacityMinutes,
        source: 'huawei_api',
      });

      await phaseFStore.touchHuaweiLastSynced(userId);

      // Never log raw biometric values or tokens (SECURITY.md §7)
      res.json({
        data: {
          synced: true,
          logDate: saved.logDate,
          source: saved.source,
          recommendedCapacityMinutes: saved.recommendedCapacityMinutes,
        },
        error: null,
      });
    } catch {
      res.status(502).json({
        data: null,
        error: {
          code: 'HUAWEI_SYNC_ERROR',
          message: 'Could not pull data from Huawei Health right now. Try again shortly.',
        },
      });
    }
  });

  // 5. Disconnect & Wipe Encrypted Huawei Tokens Immediately
  router.delete('/disconnect', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await phaseFStore.disconnectHuawei(req.authUser!.id);
      res.json({
        data: {
          oauthConfigured,
          status: 'disconnected',
          scopes: [],
          lastSyncedAt: null,
          redirectUri: config.huaweiRedirectUri,
        },
        error: null,
      });
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'HUAWEI_DISCONNECT_ERROR',
          message: 'Could not disconnect Huawei Health right now.',
        },
      });
    }
  });

  return router;
}
