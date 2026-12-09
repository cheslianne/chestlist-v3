import { describe, expect, it } from 'vitest';
import {
  buildDeterministicDayPlan,
  classifySleepQuality,
  computeDailyFocusCapacityMinutes,
  computePersonalPatternStats,
} from '../../../src/domain/energy';

describe('domain/energy (R-45, ADR-018)', () => {
  it('classifies all four sleep quality bands accurately', () => {
    expect(classifySleepQuality(300).band).toBe('short'); // 5h
    expect(classifySleepQuality(390).band).toBe('light'); // 6h 30m
    expect(classifySleepQuality(480).band).toBe('sweet_spot'); // 8h
    expect(classifySleepQuality(585).band).toBe('long'); // 9h 45m
    expect(classifySleepQuality(null).band).toBe('unlogged');
  });

  it('adjusts daily focus capacity gently for low sleep and Menstrual phase', () => {
    const steadyWellRested = computeDailyFocusCapacityMinutes({
      energyLevel: '50',
      sleepMinutes: 480,
      cyclePhase: 'Follicular',
    });
    const steadyShortSleepMenstrual = computeDailyFocusCapacityMinutes({
      energyLevel: '50',
      sleepMinutes: 300,
      cyclePhase: 'Menstrual',
    });
    const restMode = computeDailyFocusCapacityMinutes({
      energyLevel: 'rest',
      sleepMinutes: 300,
      cyclePhase: 'Menstrual',
    });

    expect(steadyWellRested).toBeGreaterThan(steadyShortSleepMenstrual);
    expect(restMode).toBeLessThanOrEqual(45);
    expect(restMode).toBeGreaterThanOrEqual(15);
  });

  it('builds a gentle deterministic day plan with Top 3 limits and deferrals', () => {
    const plan = buildDeterministicDayPlan({
      date: '2026-12-09',
      energyLevel: '30',
      sleepMinutes: 330,
      cyclePhase: 'Menstrual',
      cycleDay: 2,
      discreteMode: false,
      tasks: [
        { id: 't1', title: 'Submit lab report', priority: 'very_high', estimatedMinutes: 45, isTopThree: true },
        { id: 't2', title: 'Review quiz notes', priority: 'high', estimatedMinutes: 30 },
        { id: 't3', title: 'Clean desk drawer', priority: 'low', estimatedMinutes: 40 },
        { id: 't4', title: 'Sort bookmarks', priority: 'low', estimatedMinutes: 30 },
      ],
    });

    expect(plan.suggestedTop3TaskIds.length).toBeLessThanOrEqual(2);
    expect(plan.suggestedTop3TaskIds[0]).toBe('t1');
    expect(plan.suggestedBlocks.length).toBe(plan.suggestedTop3TaskIds.length);
    expect(plan.suggestedDeferrals.length).toBeGreaterThan(0);
    expect(plan.energyContext).toContain('Menstrual Day 2');

    // Discrete Mode omits explicit cycle phase name from energyContext
    const discretePlan = buildDeterministicDayPlan({
      date: '2026-12-09',
      energyLevel: '30',
      sleepMinutes: 330,
      cyclePhase: 'Menstrual',
      cycleDay: 2,
      discreteMode: true,
      tasks: [],
    });
    expect(discretePlan.energyContext).not.toContain('Menstrual');
  });

  it('computes personal pattern statistics over multi-day energy logs', () => {
    const stats = computePersonalPatternStats([
      { logDate: '2026-12-07', sleepMinutes: 480, energyLevel: '100', mood: 'Calm', weather: 'Sunny' },
      { logDate: '2026-12-08', sleepMinutes: 420, energyLevel: '50', mood: 'Calm', weather: 'Rainy' },
      { logDate: '2026-12-09', sleepMinutes: 300, energyLevel: '30', mood: 'Tired', weather: 'Rainy' },
    ]);

    expect(stats.daysTracked).toBe(3);
    expect(stats.avgSleepMinutes).toBe(400);
    expect(stats.sweetSpotSleepDays).toBe(2);
    expect(stats.topMood).toBe('Calm');
    expect(stats.topWeather).toBe('Rainy');
    expect(stats.highEnergyDaysCount).toBe(1);
    expect(stats.restDaysCount).toBe(1);
  });
});
