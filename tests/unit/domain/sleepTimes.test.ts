import { describe, expect, it } from 'vitest';
import { sleepMinutesBetween } from '../../../src/domain/energy';

describe('sleepMinutesBetween (bedtime + wake-up fill the sleep hours)', () => {
  it('crosses midnight', () => {
    expect(sleepMinutesBetween('23:30', '07:15')).toBe(465);
  });
  it('works for a same-day nap', () => {
    expect(sleepMinutesBetween('13:00', '14:30')).toBe(90);
  });
  it('ignores missing, invalid or unrealistic times', () => {
    expect(sleepMinutesBetween('', '07:00')).toBeNull();
    expect(sleepMinutesBetween('25:00', '07:00')).toBeNull();
    expect(sleepMinutesBetween('07:00', '07:05')).toBeNull();
    expect(sleepMinutesBetween('03:00', '23:00')).toBeNull();
  });
});
