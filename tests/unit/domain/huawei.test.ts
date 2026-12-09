import { describe, expect, it } from 'vitest';
import {
  buildHuaweiAuthorizeUrl,
  HUAWEI_MIN_SCOPES,
  HUAWEI_OAUTH_AUTHORIZE_URL,
  normalizeHuaweiDayMetrics,
  parseHuaweiHealthExportJson,
} from '../../../src/domain/huawei';

describe('Domain: Huawei Health Kit Cloud OAuth & Metrics Normalization', () => {
  it('builds Huawei OAuth URL with strictly minimal sleep, step, heart rate, and stress read scopes', () => {
    const urlStr = buildHuaweiAuthorizeUrl({
      clientId: 'client-123',
      redirectUri: 'https://chestlist.app/api/v1/integrations/huawei/callback',
      state: 'signed-state-token',
    });

    expect(urlStr.startsWith(HUAWEI_OAUTH_AUTHORIZE_URL)).toBe(true);
    const parsed = new URL(urlStr);
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('client_id')).toBe('client-123');
    expect(parsed.searchParams.get('access_type')).toBe('offline');
    expect(parsed.searchParams.get('state')).toBe('signed-state-token');

    const scopes = (parsed.searchParams.get('scope') || '').split(' ');
    expect(scopes).toEqual([...HUAWEI_MIN_SCOPES]);
    expect(scopes.every((s) => s.endsWith('.read'))).toBe(true);
  });

  it('normalizes valid Huawei metrics and safely nullifies out-of-range anomalies', () => {
    const clean = normalizeHuaweiDayMetrics({
      logDate: '2026-12-09',
      sleepMinutes: 462.4,
      bedtime: '23:05:12',
      wakeTime: '06:47',
      sleepScore: 84.7,
      sleepStages: { deepMin: 118, lightMin: 240, remMin: 104, awakeMin: 12 },
      restingHr: 61.6,
      stressScore: 31.2,
      steps: 7850.9,
    });

    expect(clean).toEqual({
      logDate: '2026-12-09',
      sleepMinutes: 462,
      bedtime: '23:05',
      wakeTime: '06:47',
      sleepScore: 85,
      sleepStages: { deepMin: 118, lightMin: 240, remMin: 104, awakeMin: 12 },
      restingHr: 62,
      stressScore: 31,
      steps: 7851,
    });

    const malformed = normalizeHuaweiDayMetrics({
      logDate: '2026-12-09',
      sleepMinutes: 99999,
      bedtime: 'not-a-time',
      wakeTime: '29:99',
      sleepScore: -5,
      restingHr: 10,
      stressScore: Number.NaN,
      steps: -42,
      sleepStages: { deepMin: -10, lightMin: 9999 },
    });

    expect(malformed).toEqual({
      logDate: '2026-12-09',
      sleepMinutes: null,
      bedtime: null,
      wakeTime: null,
      sleepScore: null,
      sleepStages: null,
      restingHr: null,
      stressScore: null,
      steps: null,
    });
  });

  it('parses official Huawei Privacy Center JSON export files into normalized daily records', () => {
    const sampleExport = [
      {
        recordDay: 20261209,
        value: JSON.stringify({
          allSleepTime: 455,
          sleepScore: 84,
          deepSleepTime: 115,
          shallowSleepTime: 240,
          dreamTime: 100,
          awakeTime: 12,
        }),
        bedtime: '23:10',
        wakeTime: '06:45',
      },
      {
        date: '2026-12-09',
        steps: 7420,
        restHeartRate: 61,
        avgStress: 30,
      },
      {
        date: '2026-12-08',
        sleepHours: 7.5,
        steps: 6100,
      },
    ];

    const parsed = parseHuaweiHealthExportJson(sampleExport);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      logDate: '2026-12-09',
      sleepMinutes: 455,
      sleepScore: 84,
      steps: 7420,
      restingHr: 61,
      stressScore: 30,
      sleepStages: { deepMin: 115, lightMin: 240, remMin: 100, awakeMin: 12 },
    });
    expect(parsed[1]).toMatchObject({
      logDate: '2026-12-08',
      sleepMinutes: 450,
      steps: 6100,
    });
  });
});
