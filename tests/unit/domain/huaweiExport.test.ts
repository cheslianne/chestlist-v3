import { describe, expect, it } from 'vitest';
import {
  createHuaweiExportAccumulator,
  HUAWEI_SUMMARY_FORMAT,
  peekHealthDetailType,
  shouldParseHealthDetailFile,
} from '../../../src/domain/huaweiExport';
import { parseHuaweiImport } from '../../../src/domain/huawei';

// Fixtures mirror the real Huawei Health "Request your data" record shapes (Dec 2026 export),
// with synthetic values. Timestamps are strings in the real export.
const MANILA = 8 * 60 * 60 * 1000;
const at = (isoLocal: string) => String(Date.parse(`${isoLocal}:00Z`) - MANILA);

const stepGoalRecord = (dayLocal: string, steps: number) => ({
  appType: 1,
  dataId: 2,
  deviceCode: 1,
  type: 300002,
  samplePoints: [
    {
      key: 'SPORT_GOAL_ACHIEVEMENT_DATA',
      startTime: at(`${dayLocal}T00:00`),
      endTime: String(Number(at(`${dayLocal}T23:59`)) + 59999),
      fieldsMetadata: '{}',
      value: JSON.stringify({ stepUserValue: steps, stepGoalValue: 10000 }),
    },
  ],
});

const sleepSegment = (key: string, startLocal: string, endLocal: string) => ({
  key,
  startTime: at(startLocal),
  endTime: at(endLocal),
  unit: '0',
  value: '',
});

const sleepRecord = {
  type: 9,
  samplePoints: [
    sleepSegment('PROFESSIONAL_SLEEP_SHALLOW', '2026-12-08T23:30', '2026-12-09T01:00'),
    sleepSegment('PROFESSIONAL_SLEEP_DEEP', '2026-12-09T01:00', '2026-12-09T02:30'),
    sleepSegment('PROFESSIONAL_SLEEP_WAKE', '2026-12-09T02:30', '2026-12-09T02:40'),
    sleepSegment('PROFESSIONAL_SLEEP_DREAM', '2026-12-09T02:40', '2026-12-09T04:00'),
    sleepSegment('PROFESSIONAL_SLEEP_SHALLOW', '2026-12-09T04:00', '2026-12-09T06:30'),
    // Afternoon nap: ignored for main sleep
    sleepSegment('PROFESSIONAL_SLEEP_NOON', '2026-12-09T13:00', '2026-12-09T13:40'),
  ],
};

const restingHrRecord = {
  type: 500024,
  samplePoints: [
    {
      key: 'RESTING_HEART_RATE',
      startTime: at('2026-12-09T08:00'),
      endTime: at('2026-12-09T08:01'),
      value: '{"restBpm":64}',
    },
  ],
};

const stressRecord = {
  type: 500026,
  samplePoints: [
    {
      key: 'STRESS',
      startTime: at('2026-12-09T09:00'),
      endTime: at('2026-12-09T09:01'),
      value: '{"stressScore":30}',
    },
    {
      key: 'STRESS',
      startTime: at('2026-12-09T15:00'),
      endTime: at('2026-12-09T15:01'),
      value: '{"stressScore":40}',
    },
  ],
};

const walkRecord = {
  type: 30001,
  recordId: 'rec-1',
  startTime: Number(at('2026-12-08T18:14')),
  endTime: Number(at('2026-12-08T19:55')),
  summaryData: {
    sportType: 257,
    sportId: 'gps_maptracking_test_1',
    totalTime: 101 * 60000,
    totalDistance: 8112,
    totalSteps: 10386,
  },
};

const perMinuteRecord = {
  recordDay: 20261207,
  timeZone: '+0800',
  sportDataUserData: [
    { deviceCode: 1, startTime: 1, sportType: 5, sportBasicInfos: [{ steps: 1200 }] },
    { deviceCode: 1, startTime: 1, sportType: 5, sportBasicInfos: [{ steps: 1200 }] }, // duplicate
    { deviceCode: 1, startTime: 2, sportType: 4, sportBasicInfos: [{ steps: 300 }] },
  ],
};

describe('Domain: real Huawei Health export reader', () => {
  it('builds a compact daily summary from real export record shapes', () => {
    const acc = createHuaweiExportAccumulator();
    acc.addRecords([stepGoalRecord('2026-12-08', 21959), stepGoalRecord('2026-12-09', 832)]);
    acc.addRecords([sleepRecord]);
    acc.addRecords([restingHrRecord]);
    acc.addRecords([stressRecord]);
    acc.addRecords([walkRecord]);
    acc.addRecords([perMinuteRecord]);
    const summary = acc.finish();

    expect(summary.format).toBe(HUAWEI_SUMMARY_FORMAT);
    expect(summary.range).toEqual({ from: '2026-12-07', to: '2026-12-09' });

    const dec9 = summary.days.find((d) => d.date === '2026-12-09');
    expect(dec9).toEqual({
      date: '2026-12-09',
      steps: 832,
      sleepMinutes: 410,
      deepMin: 90,
      lightMin: 240,
      remMin: 80,
      awakeMin: 10,
      bedtime: '23:30',
      wakeTime: '06:30',
      restingHr: 64,
      stressScore: 35,
    });
    expect(summary.days.find((d) => d.date === '2026-12-08')?.steps).toBe(21959);
    // Falls back to per-minute steps (deduplicated) when no official daily total exists
    expect(summary.days.find((d) => d.date === '2026-12-07')?.steps).toBe(1500);

    expect(summary.activities).toEqual([
      {
        externalId: 'gps_maptracking_test_1',
        date: '2026-12-08',
        kind: 'walk',
        startAt: new Date(walkRecord.startTime).toISOString(),
        durationMinutes: 101,
        distanceMeters: 8112,
        steps: 10386,
      },
    ]);
  });

  it('drops zero-step days recorded before any movement data exists', () => {
    const acc = createHuaweiExportAccumulator();
    acc.addRecords([stepGoalRecord('2025-12-18', 0)]);
    expect(acc.finish().days).toEqual([]);
  });

  it('skips large unwanted Health detail files without parsing them', () => {
    const heartRateFile = JSON.stringify([{ appType: 1, samplePoints: [], type: 7 }]);
    const sleepFile = JSON.stringify([sleepRecord]);
    expect(peekHealthDetailType(heartRateFile)).toBe(7);
    expect(shouldParseHealthDetailFile(heartRateFile)).toBe(false);
    expect(shouldParseHealthDetailFile(sleepFile)).toBe(true);
    expect(shouldParseHealthDetailFile('[{"recordDay":20261209}]')).toBe(true);
  });

  it('imports a browser-built summary with days and workouts', () => {
    const acc = createHuaweiExportAccumulator();
    acc.addRecords([stepGoalRecord('2026-12-08', 21959), walkRecord, sleepRecord]);
    const result = parseHuaweiImport(JSON.parse(JSON.stringify(acc.finish())));
    expect(result.days.map((d) => d.logDate)).toEqual(['2026-12-09', '2026-12-08']);
    expect(result.days[1].steps).toBe(21959);
    expect(result.days[0]).toMatchObject({
      sleepMinutes: 410,
      bedtime: '23:30',
      wakeTime: '06:30',
      sleepStages: { deepMin: 90, lightMin: 240, remMin: 80, awakeMin: 10 },
    });
    expect(result.activities).toHaveLength(1);
  });

  it('imports one raw Huawei export file directly', () => {
    const result = parseHuaweiImport([stepGoalRecord('2026-12-08', 6400)]);
    expect(result.days).toHaveLength(1);
    expect(result.days[0]).toMatchObject({ logDate: '2026-12-08', steps: 6400 });
  });

  it('rejects malformed summary activities instead of storing junk', () => {
    const result = parseHuaweiImport({
      format: HUAWEI_SUMMARY_FORMAT,
      version: 1,
      days: [{ date: 'not-a-date', steps: 10 }],
      activities: [
        {
          externalId: '',
          date: '2026-12-08',
          startAt: '2026-12-08T10:00:00Z',
          durationMinutes: 30,
        },
        { externalId: 'ok', date: '2026-12-08', startAt: 'nope', durationMinutes: 30 },
        {
          externalId: 'ok2',
          date: '2026-12-08',
          startAt: '2026-12-08T10:00:00Z',
          durationMinutes: 30,
          kind: 'swim',
        },
      ],
    });
    expect(result.days).toEqual([]);
    expect(result.activities).toEqual([
      {
        externalId: 'ok2',
        date: '2026-12-08',
        kind: 'other',
        startAt: '2026-12-08T10:00:00.000Z',
        durationMinutes: 30,
        distanceMeters: null,
        steps: null,
      },
    ]);
  });
});
