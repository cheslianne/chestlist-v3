import { describe, expect, it } from 'vitest';
import {
  buildHuaweiAuthorizeUrl,
  describeHuaweiActivityPayloadShape,
  describeHuaweiCloudPayloadShape,
  inferActivityKind,
  HUAWEI_CLOUD_DATA_TYPES,
  HUAWEI_MIN_SCOPES,
  HUAWEI_OAUTH_AUTHORIZE_URL,
  normalizeHuaweiDayMetrics,
  parseHuaweiCloudActivities,
  parseHuaweiCloudSamples,
  parseHuaweiHealthExportJson,
} from '@chestlist/domain/huawei';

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

  it('asks only for data Huawei opens to individual developers (ADR-068)', () => {
    expect([...HUAWEI_MIN_SCOPES].map((s) => s.split('/').pop()).sort()).toEqual([
      'activityrecord.read',
      'calories.read',
      'dailyactivitysummary.read',
      'distance.read',
      'step.read',
    ]);
    // One locked type in the daily request would make Huawei refuse the steps too.
    expect([...HUAWEI_CLOUD_DATA_TYPES]).toEqual(['com.huawei.continuous.steps.delta']);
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

describe('Domain: Health Service Kit cloud responses', () => {
  const MANILA = 8 * 60 * 60 * 1000;
  const ms = (isoLocal: string) => Date.parse(`${isoLocal}:00Z`) - MANILA;
  const payload = (points: object[]) => ({ group: [{ sampleSet: [{ samplePoints: points }] }] });
  const pt = (type: string, start: number, end: number, value: object[]) => ({
    dataTypeName: `com.huawei.${type}`,
    startTime: start,
    endTime: end,
    value,
  });

  it('reads nanosecond sleep fragments by stage and counts the night on the wake-up date', () => {
    const toNs = (iso: string) => ms(iso) * 1e6;
    const days = parseHuaweiCloudSamples([
      payload([
        pt('continuous.sleep.fragment', toNs('2026-12-12T23:30'), toNs('2026-12-13T02:00'), [
          { fieldName: 'sleep_state', integerValue: 3 },
        ]),
        pt('continuous.sleep.fragment', toNs('2026-12-13T02:00'), toNs('2026-12-13T06:30'), [
          { fieldName: 'sleep_state', integerValue: 1 },
        ]),
        pt('continuous.sleep.fragment', toNs('2026-12-13T14:00'), toNs('2026-12-13T15:00'), [
          { fieldName: 'sleep_state', integerValue: 5 },
        ]),
      ]),
    ]);
    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({
      logDate: '2026-12-13',
      sleepMinutes: 420,
      bedtime: '23:30',
      wakeTime: '06:30',
      sleepStages: { deepMin: 150, lightMin: 270, remMin: 0, awakeMin: 0 },
    });
  });

  it('sums step deltas per Manila day, de-duplicates overlapping windows, and accepts millisecond times', () => {
    const a = pt('continuous.steps.delta', ms('2026-12-13T07:00'), ms('2026-12-13T08:00'), [
      { fieldName: 'steps_delta', integerValue: 4000 },
    ]);
    const b = pt('continuous.steps.delta', ms('2026-12-13T23:30'), ms('2026-12-13T23:59'), [
      { fieldName: 'steps_delta', integerValue: 1500 },
    ]);
    // The same point returned again by the next day's overlapping window is counted once
    const days = parseHuaweiCloudSamples([payload([a, b]), payload([b])]);
    expect(days).toEqual([expect.objectContaining({ logDate: '2026-12-13', steps: 5500 })]);
  });

  it('falls back to the first numeric field when resting heart rate or stress field names differ', () => {
    const days = parseHuaweiCloudSamples([
      payload([
        pt('instantaneous.resting_heart_rate', ms('2026-12-13T07:00'), ms('2026-12-13T07:00'), [
          { fieldName: 'unexpected_name', floatValue: 61 },
        ]),
        pt('instantaneous.stress', ms('2026-12-13T09:00'), ms('2026-12-13T09:00'), [
          { fieldName: 'score', integerValue: 20 },
        ]),
        pt('instantaneous.stress', ms('2026-12-13T15:00'), ms('2026-12-13T15:00'), [
          { fieldName: 'score', integerValue: 40 },
        ]),
      ]),
    ]);
    expect(days[0]).toMatchObject({ logDate: '2026-12-13', restingHr: 61, stressScore: 30 });
  });

  it('describes response structure for logs without exposing any values', () => {
    const shape = describeHuaweiCloudPayloadShape([
      payload([
        pt('instantaneous.resting_heart_rate', ms('2026-12-13T07:00'), ms('2026-12-13T07:00'), [
          { fieldName: 'resting_heart_rate', floatValue: 61 },
        ]),
      ]),
    ]);
    expect(shape).toBe('com.huawei.instantaneous.resting_heart_rate[resting_heart_rate] x1');
    expect(shape).not.toContain('61');
    expect(describeHuaweiCloudPayloadShape([{}])).toBe('no sample points');
  });
});

describe('Domain: Health Service Kit exercise records', () => {
  it('labels workouts from the name first, then from speed', () => {
    const base = { durationMinutes: 60, distanceMeters: 5000, steps: 6000 };
    expect(inferActivityKind({ ...base, name: 'Outdoor Walk' })).toBe('walk');
    expect(inferActivityKind({ ...base, name: 'Mountain hike' })).toBe('hike');
    expect(inferActivityKind({ ...base, name: '' })).toBe('walk'); // 5 km/h
    expect(inferActivityKind({ ...base, name: '', distanceMeters: 10000 })).toBe('run');
    expect(inferActivityKind({ ...base, name: '', distanceMeters: 18000, steps: null })).toBe(
      'cycle'
    );
    expect(inferActivityKind({ ...base, name: '', distanceMeters: null })).toBe('other');
  });

  it('reads documented activityRecords fields and keeps only summary stats', () => {
    const start = Date.parse('2026-12-12T10:00:00Z');
    const [walk] = parseHuaweiCloudActivities([
      {
        activityRecord: [
          {
            id: 'abc',
            name: 'Walk',
            startTime: start,
            endTime: start + 90 * 60000,
            activeTime: 80 * 60000,
            activityType: 7,
            activitySummary: {
              dataSummary: [
                {
                  dataTypeName: 'com.huawei.continuous.distance.total',
                  value: [{ fieldName: 'distance', floatValue: 6400.4 }],
                },
                {
                  dataTypeName: 'com.huawei.continuous.steps.total',
                  value: [{ fieldName: 'steps', integerValue: 8000 }],
                },
              ],
            },
          },
          { id: 'broken', startTime: start, endTime: start - 1 },
        ],
      },
    ]);
    expect(walk).toEqual({
      externalId: 'hk:abc',
      date: '2026-12-12',
      kind: 'walk',
      startAt: '2026-12-12T10:00:00.000Z',
      durationMinutes: 80,
      distanceMeters: 6400,
      steps: 8000,
    });
    expect(
      describeHuaweiActivityPayloadShape([
        {
          activityRecord: [{ activityType: 7, name: 'Walk', activitySummary: { dataSummary: [] } }],
        },
      ])
    ).toBe('type=7 name="Walk" summary=[] x1');
  });
});
