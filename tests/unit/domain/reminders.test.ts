import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REMINDER_SETTINGS as S,
  dueReminders,
  formatPeso,
  normalizeReminderSettings,
  waterSlots,
  weekStart,
  type ReminderContext,
} from '../../../src/domain/reminders';

const at = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
const ctx = (over: Partial<ReminderContext> = {}): ReminderContext => ({
  date: '2026-12-15',
  minutesNow: at('08:02'),
  weekday: 2,
  morningDone: false,
  nightDone: false,
  waterCups: 0,
  waterGoal: 8,
  debts: [],
  week: { spentCentavos: 0, budgetCentavos: null, checkinStreak: 0, steps: null },
  ...over,
});
const keys = (c: ReminderContext, sent: string[] = []) =>
  dueReminders(S, c, new Set(sent)).map((r) => r.key);

describe('reminders (ADR-039)', () => {
  it('reminds about the morning check-in from 8 AM until it is done, once', () => {
    expect(keys(ctx({ minutesNow: at('07:59') }))).toEqual([]);
    expect(keys(ctx())).toContain('checkin-morning:2026-12-15');
    expect(keys(ctx({ morningDone: true }))).not.toContain('checkin-morning:2026-12-15');
    expect(keys(ctx(), ['checkin-morning:2026-12-15'])).not.toContain('checkin-morning:2026-12-15');
    expect(keys(ctx({ minutesNow: at('10:30') }))).not.toContain('checkin-morning:2026-12-15');
  });

  it('reminds about the night check-in at 9 PM, never after midnight', () => {
    expect(keys(ctx({ minutesNow: at('21:00') }))).toContain('checkin-night:2026-12-15');
    expect(keys(ctx({ minutesNow: at('21:00'), nightDone: true }))).toEqual([]);
  });

  it('sends water reminders every 2 hours from 9 AM to 7 PM, skipping when on track', () => {
    expect(waterSlots(S)).toEqual([9, 11, 13, 15, 17, 19].map((h) => h * 60));
    expect(keys(ctx({ minutesNow: at('11:05'), waterCups: 1 }))).toEqual(['water:2026-12-15:11']);
    expect(keys(ctx({ minutesNow: at('11:05'), waterCups: 2 }))).toEqual([]);
    const body = dueReminders(S, ctx({ minutesNow: at('13:00'), waterCups: 2 }), new Set())[0].body;
    expect(body).toBe("You're at 2 of 8 glasses. One now keeps you on track.");
  });

  it('reminds about a bill 3 days before, with the amount, during the day only', () => {
    const debts = [
      { id: 'd1', title: 'Meralco', remainingCentavos: 124_000, dueDate: '2026-12-18' },
    ];
    const r = dueReminders(
      S,
      ctx({ minutesNow: at('09:10'), morningDone: true, waterGoal: 0, debts }),
      new Set()
    );
    expect(r).toEqual([
      expect.objectContaining({
        key: 'bill:d1:2026-12-18:3',
        title: 'Meralco is due in 3 days',
        body: '₱1,240 left to pay · due Dec 18.',
        url: '/?open=debts',
      }),
    ]);
    expect(keys(ctx({ minutesNow: at('08:30'), morningDone: true, debts }))).toEqual([]);
    expect(
      keys(
        ctx({
          minutesNow: at('09:10'),
          morningDone: true,
          waterGoal: 0,
          debts: [{ ...debts[0], remainingCentavos: 0 }],
        })
      )
    ).toEqual([]);
  });

  it('sends the Sunday summary at 7 PM', () => {
    const r = dueReminders(
      S,
      ctx({
        date: '2026-12-20',
        weekday: 0,
        minutesNow: at('19:01'),
        morningDone: true,
        nightDone: true,
        waterGoal: 0,
        week: { spentCentavos: 320_000, budgetCentavos: 400_000, checkinStreak: 5, steps: 42_100 },
      }),
      new Set()
    );
    expect(r.map((x) => x.body)).toEqual([
      'Spent ₱3,200 of ₱4,000 · 5-day check-in streak · 42,100 steps. Ready for Sunday Reset?',
    ]);
  });

  it('keeps settings safe and fills gaps', () => {
    expect(
      normalizeReminderSettings({
        morningTime: '7:00',
        waterEveryHours: 9,
        billDaysBefore: [0, 3, 3, 99],
      })
    ).toMatchObject({
      morningTime: '08:00',
      waterEveryHours: 2,
      billDaysBefore: [3, 0],
    });
    expect(formatPeso(12_345)).toBe('₱123.45');
    expect(weekStart('2026-12-20')).toBe('2026-12-14');
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
  });
});
