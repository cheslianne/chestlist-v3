import { describe, expect, it } from 'vitest';
import {
  DAILY_AFFIRMATIONS,
  getAffirmationForDate,
  nextAffirmation,
  resolveDailyAffirmation,
} from '@chestlist/domain/affirmations';
import { summarizeTracker, waterTotals } from '@chestlist/domain/checkins';
import type { CheckinGridDay } from '@chestlist/domain/types';

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

describe('daily affirmations (ADR-045)', () => {
  it('has over 100 unique lines that fit the 280-character note', () => {
    expect(DAILY_AFFIRMATIONS.length).toBeGreaterThanOrEqual(100);
    const texts = DAILY_AFFIRMATIONS.map((a) => a.text);
    expect(new Set(texts).size).toBe(texts.length);
    for (const t of texts) {
      expect(t.length).toBeLessThanOrEqual(280);
    }
  });

  it('gives the same line all day and no repeat within the whole list', () => {
    expect(getAffirmationForDate('2027-01-01')).toEqual(getAffirmationForDate('2027-01-01'));
    const seen = new Set<string>();
    for (let i = 0; i < DAILY_AFFIRMATIONS.length; i += 1) {
      seen.add(getAffirmationForDate(addDays('2027-01-01', i)).text);
    }
    expect(seen.size).toBe(DAILY_AFFIRMATIONS.length);
  });

  it('shows her own note first, otherwise the automatic one', () => {
    expect(resolveDailyAffirmation('  I got this.  ', '2027-01-01')).toEqual({
      text: 'I got this.',
      isAuto: false,
    });
    const auto = resolveDailyAffirmation('', '2027-01-01');
    expect(auto.isAuto).toBe(true);
    expect(auto.text).toBe(getAffirmationForDate('2027-01-01').text);
    expect(resolveDailyAffirmation(null, '2027-01-01').isAuto).toBe(true);
  });

  it('"New one" always gives a different line', () => {
    const today = getAffirmationForDate('2027-01-01').text;
    expect(nextAffirmation('2027-01-01', today)).not.toBe(today);
    expect(nextAffirmation('2027-01-01', 'my own words')).toBe(
      getAffirmationForDate('2027-01-01', 1).text
    );
  });
});

describe('yearly water total for Wrapped', () => {
  const day = (waterGlasses: number | null) => ({ waterGlasses }) as CheckinGridDay;

  it('adds every glass and skips days with no entry', () => {
    expect(waterTotals([day(5), day(null), day(0), day(8)])).toEqual({
      total: 13,
      daysLogged: 3,
      average: 13 / 3,
    });
    expect(waterTotals([])).toEqual({ total: 0, daysLogged: 0, average: 0 });
  });

  it('shows the total in the year summary', () => {
    expect(summarizeTracker('water', [day(5), day(8)])).toBe(
      '13 glasses in total · average 6.5 a day'
    );
    expect(summarizeTracker('water', [day(1)])).toBe('1 glass in total · average 1.0 a day');
    expect(summarizeTracker('water', [day(null)])).toBe('No entries yet');
  });
});

describe('affirmation resets at 7 AM Manila', () => {
  // 2026-12-18 06:59 and 07:00 Manila
  const before = Date.UTC(2026, 11, 17, 22, 59);
  const after = Date.UTC(2026, 11, 17, 23, 0);

  it('keeps yesterday’s line until 7 AM on the current day only', async () => {
    const { affirmationDayFor } = await import('@chestlist/domain/affirmations');
    expect(affirmationDayFor('2026-12-18', before)).toBe('2026-12-17');
    expect(affirmationDayFor('2026-12-18', after)).toBe('2026-12-18');
    expect(affirmationDayFor('2026-12-20', before)).toBe('2026-12-20');
  });

  it('counts down to the next 7 AM', async () => {
    const { msUntilAffirmationReset } = await import('@chestlist/domain/affirmations');
    expect(msUntilAffirmationReset(before)).toBe(60_000);
    expect(msUntilAffirmationReset(after)).toBe(24 * 60 * 60 * 1000);
  });
});
