import { describe, expect, it } from 'vitest';
import {
  computePlannedVsActual,
  formatFocusMinutes,
  formatTimerClock,
} from '@chestlist/domain/focus';
import type { FocusSessionRecord, TimeBlock } from '@chestlist/domain/types';

function makeBlock(startMinute: number, endMinute: number, isCompleted = false): TimeBlock {
  return {
    id: `b-${startMinute}`,
    planDate: '2026-12-09',
    taskId: null,
    title: 'Study Block',
    lifeArea: 'career',
    priority: 'high',
    startMinute,
    endMinute,
    color: '#B85D43',
    source: 'manual',
    isCompleted,
  };
}

function makeSession(durationSeconds: number): FocusSessionRecord {
  return {
    id: `s-${durationSeconds}`,
    sessionDate: '2026-12-09',
    timeBlockId: null,
    taskId: null,
    label: 'Quiet focus',
    durationSeconds,
    startedAt: '2026-12-09T01:00:00.000Z',
    endedAt: '2026-12-09T01:25:00.000Z',
  };
}

describe('focus domain calculator (Phase D)', () => {
  it('formats timer clocks cleanly in MM:SS and H:MM:SS', () => {
    expect(formatTimerClock(1500)).toBe('25:00');
    expect(formatTimerClock(65)).toBe('01:05');
    expect(formatTimerClock(0)).toBe('00:00');
    expect(formatTimerClock(3665)).toBe('1:01:05');
    expect(formatTimerClock(-10)).toBe('00:00');
  });

  it('formats minute durations cleanly', () => {
    expect(formatFocusMinutes(0)).toBe('0m');
    expect(formatFocusMinutes(25)).toBe('25m');
    expect(formatFocusMinutes(60)).toBe('1h');
    expect(formatFocusMinutes(95)).toBe('1h 35m');
  });

  it('computes open, steady, and gentle Planned vs. Actual reflections with zero guilt', () => {
    const empty = computePlannedVsActual('2026-12-09', [], []);
    expect(empty.plannedMinutes).toBe(0);
    expect(empty.actualMinutes).toBe(0);
    expect(empty.tone).toBe('open');

    const balanced = computePlannedVsActual(
      '2026-12-09',
      [makeBlock(540, 600)], // 60m planned
      [makeSession(3300)] // 55m focused
    );
    expect(balanced.plannedMinutes).toBe(60);
    expect(balanced.actualMinutes).toBe(55);
    expect(balanced.ratioPct).toBe(92);
    expect(balanced.tone).toBe('steady');
    expect(balanced.summary).toContain('Balanced pace');

    const light = computePlannedVsActual(
      '2026-12-09',
      [makeBlock(540, 660)], // 120m planned
      [makeSession(1500)] // 25m focused
    );
    expect(light.tone).toBe('gentle');
    expect(light.summary).toContain('every quiet block counts');
  });
});
