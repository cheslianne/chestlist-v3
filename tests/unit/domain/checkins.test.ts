import { describe, expect, it } from 'vitest';
import {
  EMOTIONS,
  GRID_TRACKERS,
  emptyCheckin,
  normalizeEmotions,
  normalizePriorities,
  suggestedCheckinPart,
  summarizeTracker,
  toGridDay,
} from '@chestlist/domain/checkins';
import { mergeCheckin } from '../../../apps/api/src/services/checkinStore';

const grid = (
  patch: Partial<ReturnType<typeof emptyCheckin>>,
  auto: Parameters<typeof toGridDay>[1] = { sleepMinutes: null, steps: null }
) => toGridDay({ ...emptyCheckin('2026-12-14'), ...patch }, auto);

describe('daily check-ins domain (ADR-030)', () => {
  it('has 11 moods with distinct colours', () => {
    expect(EMOTIONS).toHaveLength(11);
    expect(new Set(EMOTIONS.map((e) => e.color)).size).toBe(11);
    expect(EMOTIONS.find((e) => e.key === 'sad')?.label).toBe('Yearning / sad');
  });

  it('keeps up to 3 unique known emotions in the order picked', () => {
    expect(normalizeEmotions(['happy', 'nervous', 'happy', 'nope', 'stressed', 'tired'])).toEqual([
      'happy',
      'nervous',
      'stressed',
    ]);
  });

  it('trims priorities, drops blanks, keeps 3', () => {
    expect(
      normalizePriorities([
        { text: '  Capstone docs ' },
        { text: '' },
        { text: 'Gym', done: true },
        { text: 'a' },
        { text: 'b' },
      ])
    ).toEqual([
      { text: 'Capstone docs', done: false },
      { text: 'Gym', done: true },
      { text: 'a', done: false },
    ]);
  });

  it('suggests morning before noon, night later, done when both saved', () => {
    const none = { morningDoneAt: null, nightDoneAt: null };
    expect(suggestedCheckinPart(none, 8)).toBe('morning');
    expect(suggestedCheckinPart(none, 21)).toBe('night');
    expect(suggestedCheckinPart({ morningDoneAt: 'x', nightDoneAt: null }, 9)).toBe('night');
    expect(suggestedCheckinPart({ morningDoneAt: 'x', nightDoneAt: 'y' }, 9)).toBe('done');
  });

  it('merges partial saves without wiping earlier answers', () => {
    const morning = mergeCheckin(
      emptyCheckin('2026-12-14'),
      { sleepQuality: 4, markMorningDone: true },
      't1'
    );
    const night = mergeCheckin(
      morning,
      { emotions: ['happy'], habits: { read: true }, markNightDone: true },
      't2'
    );
    expect(night).toMatchObject({
      sleepQuality: 4,
      emotions: ['happy'],
      habits: { studied: null, prayed: null, read: true },
      morningDoneAt: 't1',
      nightDoneAt: 't2',
    });
    // Done times never move once set
    expect(mergeCheckin(night, { markNightDone: true }, 't3').nightDoneAt).toBe('t2');
  });

  it('splits an emotion day into stripes and colours other trackers', () => {
    const emotions = GRID_TRACKERS.find((t) => t.key === 'emotions')!;
    expect(emotions.colorsFor(grid({ emotions: ['happy', 'nervous', 'stressed'] }))).toHaveLength(
      3
    );
    const steps = GRID_TRACKERS.find((t) => t.key === 'steps')!;
    expect(steps.colorsFor(grid({}, { sleepMinutes: null, steps: 9000 }))).toHaveLength(1);
    expect(steps.colorsFor(grid({}))).toEqual([]);
  });

  it('summarises a year', () => {
    const days = [
      grid({ emotions: ['happy', 'nervous'], criedCount: 0 }),
      grid({ emotions: ['happy'], criedCount: 2 }),
      grid({ emotions: ['sad'], criedCount: 1 }),
    ];
    expect(summarizeTracker('emotions', days)).toBe('Most often: Happy (2 days)');
    expect(summarizeTracker('cried', days)).toBe('Cried 3 times on 2 days');
  });
});
