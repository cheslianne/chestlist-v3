/**
 * Pure Huawei Health Kit Cloud REST API normalization & OAuth scope constants (ADR-018, ADR-020).
 * Data minimization: requests ONLY sleep, steps, resting HR, and stress read scopes.
 */

import type { SleepStages } from '../types';

export const HUAWEI_OAUTH_AUTHORIZE_URL =
  'https://oauth-login.cloud.huawei.com/oauth2/v3/authorize';
export const HUAWEI_OAUTH_TOKEN_URL =
  'https://oauth-login.cloud.huawei.com/oauth2/v3/token';
export const HUAWEI_HEALTHKIT_POLYMERIZE_URL =
  'https://health-api.cloud.huawei.com/healthkit/v1/sampleSet:polymerize';

export const HUAWEI_MIN_SCOPES = [
  'https://www.huawei.com/healthkit/sleep.read',
  'https://www.huawei.com/healthkit/step.read',
  'https://www.huawei.com/healthkit/heartrate.read',
  'https://www.huawei.com/healthkit/stress.read',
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
