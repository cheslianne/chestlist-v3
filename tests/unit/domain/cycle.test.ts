import { describe, expect, it } from 'vitest';
import {
  buildCycleCalendarMap,
  classifyCycleDayPhase,
  computeCycleStatus,
  getDiscreteCycleLabel,
} from '../../../src/domain/cycle';

describe('domain/cycle (R-43, ADR-020, ADR-023)', () => {
  it('classifies all 4 phases cleanly across a standard 28-day / 5-day cycle', () => {
    expect(classifyCycleDayPhase(1, 28, 5)).toBe('Menstrual');
    expect(classifyCycleDayPhase(5, 28, 5)).toBe('Menstrual');
    expect(classifyCycleDayPhase(8, 28, 5)).toBe('Follicular');
    expect(classifyCycleDayPhase(14, 28, 5)).toBe('Ovulatory');
    expect(classifyCycleDayPhase(22, 28, 5)).toBe('Luteal');
  });

  it('handles custom short (21-day) and long (40-day) cycles smoothly', () => {
    expect(classifyCycleDayPhase(4, 21, 4)).toBe('Menstrual');
    expect(classifyCycleDayPhase(7, 21, 4)).toBe('Ovulatory');
    expect(classifyCycleDayPhase(16, 21, 4)).toBe('Luteal');

    expect(classifyCycleDayPhase(6, 40, 6)).toBe('Menstrual');
    expect(classifyCycleDayPhase(18, 40, 6)).toBe('Follicular');
    expect(classifyCycleDayPhase(26, 40, 6)).toBe('Ovulatory');
    expect(classifyCycleDayPhase(35, 40, 6)).toBe('Luteal');
  });

  it('returns tracking disabled when user has not opted in', () => {
    const status = computeCycleStatus(
      '2026-12-09',
      { trackingEnabled: false, avgCycleLength: 28, avgPeriodLength: 5 },
      [{ id: '1', periodStartDate: '2026-12-01' }]
    );
    expect(status.trackingEnabled).toBe(false);
    expect(status.phase).toBeNull();
    expect(status.cycleDay).toBeNull();
  });

  it('computes current day, phase, next predicted period, and Discrete Mode neutral copy', () => {
    const status = computeCycleStatus(
      '2026-12-09',
      { trackingEnabled: true, avgCycleLength: 28, avgPeriodLength: 5 },
      [{ id: '1', periodStartDate: '2026-12-08' }]
    );
    expect(status.cycleDay).toBe(2);
    expect(status.phase).toBe('Menstrual');
    expect(status.isPeriodActive).toBe(true);
    expect(status.nextPeriodDate).toBe('2027-01-05');
    expect(status.daysUntilNextPeriod).toBe(27);
    expect(status.discreteLabel).toBe('Rest day · Gentle pace');
    expect(getDiscreteCycleLabel('Follicular')).not.toContain('Follicular');
  });

  it('builds a full calendar map for a month with logged period days flagged', () => {
    const map = buildCycleCalendarMap(
      2026,
      12,
      { trackingEnabled: true, avgCycleLength: 28, avgPeriodLength: 5 },
      [{ id: '1', periodStartDate: '2026-12-03', periodEndDate: '2026-12-07' }]
    );
    expect(map).toHaveLength(31);
    const dec4 = map.find((d) => d.date === '2026-12-04');
    const dec16 = map.find((d) => d.date === '2026-12-16');
    expect(dec4?.isLoggedPeriod).toBe(true);
    expect(dec4?.phase).toBe('Menstrual');
    expect(dec16?.phase).toBe('Ovulatory');
  });
});
