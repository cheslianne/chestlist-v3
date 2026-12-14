import { describe, expect, it } from 'vitest';
import {
  cleanDisplayName,
  describeReminderSettings,
  formatClock,
  needsFirstUseSetup,
  normalizeWaterGoal,
  parsePesoInput,
  planningYear,
  sameTitle,
} from '../../../src/domain/firstUse';
import { DEFAULT_REMINDER_SETTINGS } from '../../../src/domain/reminders';

describe('first-use setup rules', () => {
  it('is needed until finished or skipped', () => {
    expect(needsFirstUseSetup(null)).toBe(true);
    expect(needsFirstUseSetup(undefined)).toBe(true);
    expect(needsFirstUseSetup('2026-12-14T09:00:00Z')).toBe(false);
  });

  it('keeps the water goal between 1 and 20 glasses', () => {
    expect(normalizeWaterGoal(10)).toBe(10);
    expect(normalizeWaterGoal('6')).toBe(6);
    expect(normalizeWaterGoal(7.6)).toBe(8);
    expect(normalizeWaterGoal(0)).toBe(8);
    expect(normalizeWaterGoal(21)).toBe(8);
    expect(normalizeWaterGoal(null)).toBe(8);
    expect(normalizeWaterGoal('abc')).toBe(8);
  });

  it('cleans the display name', () => {
    expect(cleanDisplayName('  Ches   Miranda ')).toBe('Ches Miranda');
    expect(cleanDisplayName('   ')).toBeNull();
    expect(cleanDisplayName('a'.repeat(60))).toHaveLength(40);
  });

  it('reads peso amounts into centavos', () => {
    expect(parsePesoInput('1500')).toBe(150000);
    expect(parsePesoInput('1,500.50')).toBe(150050);
    expect(parsePesoInput('₱ 2,000')).toBe(200000);
    expect(parsePesoInput('')).toBeNull();
    expect(parsePesoInput('0')).toBeNull();
    expect(parsePesoInput('-5')).toBeNull();
    expect(parsePesoInput('12.345')).toBeNull();
    expect(parsePesoInput('abc')).toBeNull();
  });

  it('formats clock times for people', () => {
    expect(formatClock('08:00')).toBe('8:00 AM');
    expect(formatClock('21:30')).toBe('9:30 PM');
    expect(formatClock('00:15')).toBe('12:15 AM');
    expect(formatClock('12:00')).toBe('12:00 PM');
  });

  it('summarizes the reminders that are on', () => {
    expect(describeReminderSettings(DEFAULT_REMINDER_SETTINGS)).toEqual([
      'Check-ins at 8:00 AM and 9:00 PM',
      'Water every 2 hours, 9:00 AM to 7:00 PM',
      'Bills and debts 3 days before',
      'Sunday summary at 7:00 PM',
    ]);
    expect(
      describeReminderSettings({
        ...DEFAULT_REMINDER_SETTINGS,
        checkins: false,
        water: false,
        sunday: false,
        billDaysBefore: [0, 3, 1],
      })
    ).toEqual(['Bills and debts 3 days before, 1 day before and on the due date']);
  });

  it('plans for next year during December', () => {
    expect(planningYear('2026-12-14')).toBe(2027);
    expect(planningYear('2027-01-01')).toBe(2027);
    expect(planningYear('2027-11-30')).toBe(2027);
  });

  it('compares titles ignoring case and spaces', () => {
    expect(sameTitle('Read 10 pages', '  read  10 PAGES ')).toBe(true);
    expect(sameTitle('Read', 'Journal')).toBe(false);
  });
});
