import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CycleCalendar } from '@/views/energy-cycle/CycleCalendar';
import { EnergyBattery, SleepDial } from '@/views/energy-cycle/EnergyPieces';
import { MoodMonth } from '@/views/energy-cycle/MoodPieces';
import { MoodSticker } from '@/components/ui/MoodSticker';
import { EMOTIONS } from '@chestlist/domain/checkins';
import fs from 'node:fs';
import path from 'node:path';
import { HalfGauge } from '../../../apps/web/src/components/ui/Gauge';

const settings = { trackingEnabled: true, avgCycleLength: 28, avgPeriodLength: 5 };
const logs = [{ id: 'a', periodStartDate: '2026-12-03', periodEndDate: null }];
const noop = () => {};

describe('Energy & Cycle tactile pieces (ADR-057)', () => {
  it('energy battery is a radio group with the chosen level checked', () => {
    const html = renderToStaticMarkup(<EnergyBattery value="50" onChange={noop} />);
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toContain('Steady 50%.');
  });

  it.each([
    ['rest', '--c-on-secondary'],
    ['30', '--c-sticky-ink'],
    ['50', '--c-on-secondary'],
    ['100', '--c-on-secondary'],
  ] as const)('chosen energy level %s uses the text color made for its fill', (level, token) => {
    const html = renderToStaticMarkup(<EnergyBattery value={level} onChange={noop} />);
    const chosen = html.match(/<button[^>]*aria-checked="true"[^>]*>/)?.[0];
    expect(chosen).toContain(`color:var(${token})`);
  });

  it('a gauge without a label is hidden from screen readers', () => {
    const html = renderToStaticMarkup(<HalfGauge value={1} max={2} label="" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('role="img"');
  });

  it('sleep dial names the window and length for screen readers', () => {
    const html = renderToStaticMarkup(<SleepDial bedtime="23:15" wakeTime="06:40" minutes={445} />);
    expect(html).toContain('Slept from 23:15 to 06:40, 7 hours 25 minutes');
    expect(html).toContain('7h 25m');
  });

  it('cycle calendar shows phases, and hides them in Discrete Mode', () => {
    const open = renderToStaticMarkup(
      <CycleCalendar today="2026-12-18" settings={settings} logs={logs} discreteMode={false} onPeriodStarted={noop} />
    );
    expect(open).toContain('December 2026');
    expect(open).toContain('2026-12-03: Logged period');
    expect(open).toContain('Luteal');
    const hidden = renderToStaticMarkup(
      <CycleCalendar today="2026-12-18" settings={settings} logs={logs} discreteMode onPeriodStarted={noop} />
    );
    expect(hidden).not.toMatch(/Menstrual|Follicular|Ovulatory|Luteal|Logged period/);
    expect(hidden).toContain('Wellness day');
  });

  it('mood month counts check-in moods per mood', () => {
    const html = renderToStaticMarkup(
      <MoodMonth
        date="2026-12-18"
        moodsByDate={{ '2026-12-01': ['Happy'], '2026-12-02': ['Happy', 'Tired'], '2026-12-03': ['Tired'] }}
      />
    );
    expect(html).toContain('aria-label="2026-12-02: Happy, Tired"');
    expect(html).toMatch(/Happy<\/span><span[^>]*>2</);
    expect(html).toMatch(/Tired<\/span><span[^>]*>2</);
  });

  it('mood month invites the check-in when empty', () => {
    const html = renderToStaticMarkup(<MoodMonth date="2026-12-18" moodsByDate={{}} />);
    expect(html).toContain('Moods from your night check-in will fill this calendar.');
  });

  it('every check-in mood has its bunny sticker file', () => {
    for (const e of EMOTIONS) {
      const file = path.resolve(__dirname, '../../../apps/web/public/moods', `${e.key}.webp`);
      expect(fs.existsSync(file), e.key).toBe(true);
    }
    const html = renderToStaticMarkup(<MoodSticker moodKey="happy" size={40} label="Happy" />);
    expect(html).toContain('src="/moods/happy.webp"');
    expect(html).toContain('alt="Happy"');
    expect(renderToStaticMarkup(<MoodSticker moodKey="nope" />)).not.toContain('<img');
  });
});
