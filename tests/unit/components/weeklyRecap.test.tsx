import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { summarizeOtherWeeks } from '@chestlist/domain/budget';
import { WeeklyRecapModal } from '../../../apps/web/src/components/WeeklyRecapModal';

const render = (expenses: Array<{ date: string; amountCentavos: number }>) =>
  renderToStaticMarkup(
    <WeeklyRecapModal
      isOpen
      onClose={() => {}}
      totalSpentCentavos={0}
      allAccountsTotalCentavos={0}
      weeklyBudgetCentavos={0}
      weekRangeLabel="Mon Dec 28 – Sun Jan 3, 2027"
      otherWeeks={summarizeOtherWeeks(expenses, '2026-12-29')}
      onOpenWeek={() => {}}
    />
  );

describe('Past weeks', () => {
  it('shows no figures when there are no other weeks', () => {
    const html = render([]);
    expect(html).toContain('No other weeks yet');
    expect(html).not.toContain('4,120');
  });

  it('shows the real total of each week', () => {
    const html = render([
      { date: '2026-12-23', amountCentavos: 50000 },
      { date: '2026-12-26', amountCentavos: 2000 },
    ]);
    expect(html).toContain('2 expenses');
    expect(html).toContain('₱520');
  });
});
