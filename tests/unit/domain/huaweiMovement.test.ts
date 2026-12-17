import { describe, expect, it } from 'vitest';
import {
  applyHuaweiGoals,
  mergeHuaweiPeriods,
  movementRings,
  movementYearTotals,
  parseHuaweiGoals,
  parseHuaweiMovementDays,
  parseHuaweiPeriods,
} from '@chestlist/domain/huaweiMovement';

const field = (fieldName: string, v: number) => ({ fieldName, integerValue: v });
// 2026-12-16 08:00 Manila in nanoseconds
const ns = (iso: string) => Date.parse(iso) * 1e6;

describe('parseHuaweiMovementDays (ADR-047)', () => {
  it('reads the daily activity summary with its goals', () => {
    const payload = {
      group: [
        {
          sampleSet: [
            {
              samplePoints: [
                {
                  dataTypeName: 'com.huawei.daily_activity_summary',
                  startTime: ns('2026-12-16T00:00:00+08:00'),
                  value: [
                    field('steps', 8123),
                    field('activeCalories', 312),
                    field('exerciseTime', 41),
                    field('activeHours', 9),
                    field('stepsGoal', 10000),
                    field('activeCaloriesGoal', 400),
                    field('exerciseTimeGoal', 30),
                    field('activeHoursGoal', 12),
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const [day] = parseHuaweiMovementDays([payload]);
    expect(day).toMatchObject({
      logDate: '2026-12-16',
      steps: 8123,
      activeCalories: 312,
      activeMinutes: 41,
      activeHours: 9,
      stepsGoal: 10000,
      activeCaloriesGoal: 400,
      activeMinutesGoal: 30,
      activeHoursGoal: 12,
    });
  });

  it('sums distance and calorie samples per Manila day', () => {
    const payload = {
      sampleSet: [
        {
          samplePoints: [
            {
              dataTypeName: 'com.huawei.continuous.distance.delta',
              startTime: ns('2026-12-16T07:00:00+08:00'),
              value: [{ fieldName: 'distance', floatValue: 1200.4 }],
            },
            {
              dataTypeName: 'com.huawei.continuous.distance.delta',
              startTime: ns('2026-12-16T18:00:00+08:00'),
              value: [{ fieldName: 'distance', floatValue: 800 }],
            },
            {
              dataTypeName: 'com.huawei.continuous.calories.burnt',
              startTime: ns('2026-12-16T18:00:00+08:00'),
              value: [{ fieldName: 'calories', floatValue: 150 }],
            },
            // 00:30 Manila on the 17th is still the 16th in UTC; must land on the 17th
            {
              dataTypeName: 'com.huawei.continuous.distance.delta',
              startTime: ns('2026-12-17T00:30:00+08:00'),
              value: [{ fieldName: 'distance', floatValue: 100 }],
            },
          ],
        },
      ],
    };
    const days = parseHuaweiMovementDays([payload]);
    expect(days.map((d) => [d.logDate, d.distanceMeters, d.activeCalories])).toEqual([
      ['2026-12-16', 2000, 150],
      ['2026-12-17', 100, null],
    ]);
  });

  it('ignores junk without throwing', () => {
    expect(
      parseHuaweiMovementDays([null, 'x', { group: 5 }, { sampleSet: [{ samplePoints: [{}] }] }])
    ).toEqual([]);
  });
});

describe('Huawei goals', () => {
  it('reads goal values from sampleConfigs responses and fills missing day goals', () => {
    const goals = parseHuaweiGoals({
      steps: { sampleConfigs: [{ id: '900200006', goals: [{ metricGoal: { value: 8000 } }] }] },
      activeCalories: { value: 350 },
      activeMinutes: null,
      activeHours: { data: [{ goalValue: 'nope' }] },
    });
    expect(goals).toEqual({ steps: 8000, activeCalories: 350 });
    const [d] = applyHuaweiGoals(
      [
        {
          logDate: '2026-12-16',
          steps: 9000,
          distanceMeters: null,
          activeCalories: null,
          activeMinutes: null,
          activeHours: null,
          stepsGoal: null,
          activeCaloriesGoal: 500,
          activeMinutesGoal: null,
          activeHoursGoal: null,
        },
      ],
      goals
    );
    expect(d.stepsGoal).toBe(8000);
    expect(d.activeCaloriesGoal).toBe(500);
  });
});

describe('Huawei periods', () => {
  const rec = (day: string, status: number) => ({
    dataType: 'com.huawei.health.record.menstrual_cycle',
    value: [
      { fieldName: 'recordDay', integerValue: Number(day.replaceAll('-', '')) },
      { fieldName: 'status', integerValue: status },
    ],
  });

  it('groups period days (status 1) and ignores fertile days', () => {
    const payload = {
      healthRecords: [
        rec('2026-11-20', 1),
        rec('2026-11-21', 1),
        rec('2026-11-23', 1), // 1-day gap tolerated
        rec('2026-11-30', 4), // fertile window
        rec('2026-12-18', 1),
      ],
    };
    expect(parseHuaweiPeriods([payload])).toEqual([
      { startDate: '2026-11-20', endDate: '2026-11-23' },
      { startDate: '2026-12-18', endDate: '2026-12-18' },
    ]);
  });

  it('never overrides a period she logged herself', () => {
    const huawei = [
      { startDate: '2026-11-20', endDate: '2026-11-24' },
      { startDate: '2026-12-18', endDate: '2026-12-22' },
    ];
    const kept = mergeHuaweiPeriods(huawei, [
      { periodStartDate: '2026-11-21', periodEndDate: null, source: 'manual' },
      { periodStartDate: '2026-12-18', periodEndDate: '2026-12-21', source: 'huawei_api' },
    ]);
    expect(kept).toEqual([{ startDate: '2026-12-18', endDate: '2026-12-22' }]);
  });
});

describe('movement rings and year totals', () => {
  it('shows progress against goals, capped at 100%', () => {
    const rings = movementRings({
      steps: 12000,
      stepsGoal: 10000,
      activeCalories: 200,
      activeCaloriesGoal: 400,
      activeMinutes: 10,
      activeMinutesGoal: null,
    });
    expect(rings.map((r) => r.progress)).toEqual([1, 0.5, null]);
  });

  it('adds up the year for Wrapped', () => {
    const t = movementYearTotals(
      2027,
      [
        { logDate: '2026-12-31', steps: 99999, distanceMeters: 50000, stepsGoal: 1 },
        { logDate: '2027-01-01', steps: 8000, distanceMeters: 6000, stepsGoal: 10000 },
        { logDate: '2027-01-02', steps: 12000, distanceMeters: 9000, stepsGoal: 10000 },
        { logDate: '2027-01-03', steps: 6000, distanceMeters: 4500, stepsGoal: null },
      ],
      [
        { activityDate: '2027-01-02', kind: 'walk', distanceMeters: 5200, durationMinutes: 62 },
        { activityDate: '2027-01-03', kind: 'run', distanceMeters: 3000, durationMinutes: 20 },
        { activityDate: '2027-01-05', kind: 'walk', distanceMeters: 2000, durationMinutes: 25 },
      ],
      5000
    );
    expect(t).toEqual({
      year: 2027,
      totalSteps: 26000,
      totalKm: 19.5,
      walkingKm: 7.2,
      runningKm: 3,
      goalDays: 2,
      bestStepDay: { date: '2027-01-02', steps: 12000 },
      longestWalk: { date: '2027-01-02', km: 5.2, minutes: 62 },
    });
  });
});
