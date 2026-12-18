import { describe, expect, it } from 'vitest';
import { savingsGrowth } from '@chestlist/domain/savings';

describe('savings growth line (ADR-053)', () => {
  const goals = [
    {
      targetCentavos: 500_000,
      startDate: '2026-11-01',
      deadline: '2027-01-30',
      deposits: [
        { amountCentavos: 100_000, date: '2026-11-03' },
        { amountCentavos: 150_000, date: '2026-12-01' },
        { amountCentavos: 70_000, date: '2026-12-16' },
      ],
    },
  ];

  it('gives one running total per week ending today, oldest first', () => {
    const pts = savingsGrowth(goals, '2026-12-18', 8);
    expect(pts).toHaveLength(8);
    expect(pts[7].date).toBe('2026-12-18');
    expect(pts[6].date).toBe('2026-12-11');
    expect(pts[7].savedCentavos).toBe(320_000);
    expect(pts[6].savedCentavos).toBe(250_000);
    // never goes down when there are no withdrawals
    for (let i = 1; i < pts.length; i++)
      expect(pts[i].savedCentavos).toBeGreaterThanOrEqual(pts[i - 1].savedCentavos);
  });

  it('pace grows evenly from start to deadline and is zero before the start', () => {
    const pts = savingsGrowth(goals, '2026-12-18', 12);
    const before = savingsGrowth(goals, '2026-10-20', 1)[0];
    expect(before.paceCentavos).toBe(0);
    // Dec 18 is 47 of 90 days in: about 52% of ₱5,000
    expect(pts[11].paceCentavos).toBe(Math.round(500_000 * (47 / 90)));
    expect(Number.isInteger(pts[11].paceCentavos)).toBe(true);
  });

  it('a withdrawal lowers the total but never below zero', () => {
    const pts = savingsGrowth(
      [
        {
          ...goals[0],
          deposits: [
            { amountCentavos: 10_000, date: '2026-12-01' },
            { amountCentavos: -50_000, date: '2026-12-02' },
          ],
        },
      ],
      '2026-12-18',
      1
    );
    expect(pts[0].savedCentavos).toBe(0);
  });
});
