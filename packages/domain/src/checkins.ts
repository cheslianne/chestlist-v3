/**
 * Daily check-ins (ADR-030): pure rules shared by the server and the browser.
 * Morning: sleep quality, energy, top 1–3 priorities. Night: 1–3 emotions, crying, a daily
 * positive, song, water, habits, screen time, moments. Zero I/O.
 * Night: up to 3 moods ticked by colour.
 */

import type { CheckinGridDay, DailyCheckin, EmotionKey } from './types.ts';

export interface EmotionInfo {
  key: EmotionKey;
  label: string;
  color: string;
}

/** The 11 moods, in picker order, each with its own colour. */
export const EMOTIONS: readonly EmotionInfo[] = [
  { key: 'excited', label: 'Excited', color: '#F8C29A' },
  { key: 'happy', label: 'Happy', color: '#F7E08F' },
  { key: 'productive', label: 'Productive', color: '#A9D8A6' },
  { key: 'normal', label: 'Normal', color: '#E6DCCF' },
  { key: 'sad', label: 'Yearning / sad', color: '#A9C8EE' },
  { key: 'stressed', label: 'Stressed', color: '#F0A6A0' },
  { key: 'nervous', label: 'Nervous', color: '#C8B4E8' },
  { key: 'annoyed', label: 'Annoyed', color: '#F4B3C6' },
  { key: 'bored', label: 'Bored', color: '#CFD3D8' },
  { key: 'tired', label: 'Tired', color: '#A7AEDB' },
  { key: 'unwell', label: 'Unwell', color: '#C9D3A3' },
];

export const EMOTION_KEYS = EMOTIONS.map((e) => e.key) as readonly EmotionKey[];
export const MAX_EMOTIONS_PER_DAY = 3;
export const MAX_PRIORITIES = 3;
export const MAX_PRIORITY_LENGTH = 120;
export const MAX_POSITIVE_LENGTH = 280;
export const MAX_SONG_FIELD_LENGTH = 120;
export const MAX_BOOK_TITLE_LENGTH = 160;

export function emotionInfo(key: EmotionKey): EmotionInfo {
  return EMOTIONS.find((e) => e.key === key) ?? EMOTIONS[0];
}

export function emptyCheckin(logDate: string): DailyCheckin {
  return {
    logDate,
    sleepQuality: null,
    energy: null,
    priorities: [],
    emotions: [],
    criedCount: null,
    positive: '',
    song: null,
    waterGlasses: null,
    screenTimeMinutes: null,
    habits: { studied: null, prayed: null, read: null },
    bookTitle: '',
    moments: { friends: null, newPlace: null, fastFood: null },
    morningDoneAt: null,
    nightDoneAt: null,
    updatedAt: null,
  };
}

/** Keeps emotions unique, known and at most 3, preserving the order picked (first = main). */
export function normalizeEmotions(input: readonly string[]): EmotionKey[] {
  const out: EmotionKey[] = [];
  for (const raw of input) {
    const key = raw as EmotionKey;
    if (EMOTION_KEYS.includes(key) && !out.includes(key)) out.push(key);
    if (out.length === MAX_EMOTIONS_PER_DAY) break;
  }
  return out;
}

export function normalizePriorities(
  input: readonly { text: string; done?: boolean }[]
): DailyCheckin['priorities'] {
  return input
    .map((p) => ({ text: p.text.trim().slice(0, MAX_PRIORITY_LENGTH), done: Boolean(p.done) }))
    .filter((p) => p.text.length > 0)
    .slice(0, MAX_PRIORITIES);
}

/** Which check-in the card should show first: morning until noon or until it's done, then night. */
/** From 5 PM (Manila) the night check-in is the one to do, and Say Hi opens it. */
export const EVENING_START_HOUR = 17;

export function isEveningHour(manilaHour: number): boolean {
  return manilaHour >= EVENING_START_HOUR;
}

export function suggestedCheckinPart(
  checkin: Pick<DailyCheckin, 'morningDoneAt' | 'nightDoneAt'>,
  manilaHour: number
): 'morning' | 'night' | 'done' {
  if (checkin.morningDoneAt && checkin.nightDoneAt) return 'done';
  if (!checkin.morningDoneAt && manilaHour < 12) return 'morning';
  if (!checkin.nightDoneAt) {
    return isEveningHour(manilaHour) || checkin.morningDoneAt ? 'night' : 'morning';
  }
  return 'done';
}

export function toGridDay(
  c: DailyCheckin,
  auto: {
    sleepMinutes: number | null;
    steps: number | null;
    habitsDone?: string[];
    focus?: CheckinGridDay['focus'];
  }
): CheckinGridDay {
  return {
    logDate: c.logDate,
    sleepQuality: c.sleepQuality,
    energy: c.energy,
    emotions: c.emotions,
    criedCount: c.criedCount,
    waterGlasses: c.waterGlasses,
    screenTimeMinutes: c.screenTimeMinutes,
    habits: c.habits,
    moments: c.moments,
    prioritiesTotal: c.priorities.length,
    prioritiesDone: c.priorities.filter((p) => p.done).length,
    sleepMinutes: auto.sleepMinutes,
    steps: auto.steps,
    habitsDone: auto.habitsDone ?? [],
    focus: auto.focus ?? { studies: 0, work: 0, learning: 0 },
  };
}

// -----------------------------------------------------------------------------
// Year grids
// -----------------------------------------------------------------------------

export type GridTrackerKey =
  | 'emotions'
  | 'cried'
  | 'sleepQuality'
  | 'sleepHours'
  | 'energy'
  | 'steps'
  | 'water'
  | 'screenTime'
  | 'focusStudies'
  | 'focusWork'
  | 'focusLearning'
  | 'priorities'
  | 'friends'
  | 'newPlace'
  | 'fastFood';

export interface GridLegendItem {
  label: string;
  color: string;
}

export interface GridTracker {
  key: GridTrackerKey;
  label: string;
  group: 'Feelings' | 'Body' | 'Habits' | 'Growth' | 'Life & fun';
  /** Filled in by Chestlist (Huawei), not by the check-in. */
  auto?: boolean;
  legend: GridLegendItem[];
  /** Colours for one day (1 = whole cell; 2–3 = stripes). Empty = no entry. */
  colorsFor(day: CheckinGridDay): string[];
  /** Short text for the day's tooltip / detail. */
  describe(day: CheckinGridDay): string | null;
}

const NONE = '#E4DCD7';
const SCALE_5 = ['#FBE6DE', '#F6CDBD', '#EFB29C', '#E59680', '#D97D66'];

function scale5(v: number | null): string[] {
  return v == null ? [] : [SCALE_5[Math.min(5, Math.max(1, v)) - 1]];
}

function yesNo(v: boolean | null, color: string): string[] {
  return v == null ? [] : [v ? color : NONE];
}

function bucket(value: number | null, edges: number[], colors: string[]): string[] {
  if (value == null) return [];
  let i = 0;
  while (i < edges.length && value >= edges[i]) i += 1;
  return [colors[i]];
}

function hoursLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** One year grid per Planner habit (ticked days only; habits have no "no" entry). */
export function habitTracker(habit: { id: string; title: string; color: string }): Omit<
  GridTracker,
  'key'
> & {
  key: string;
} {
  return {
    key: `habit:${habit.id}`,
    label: habit.title,
    group: 'Habits',
    legend: [{ label: 'Done', color: habit.color }],
    colorsFor: (d) => (d.habitsDone.includes(habit.id) ? [habit.color] : []),
    describe: (d) => (d.habitsDone.includes(habit.id) ? `${habit.title}: done` : null),
  };
}

const YES_NO_LEGEND = (label: string, color: string): GridLegendItem[] => [
  { label, color },
  { label: 'No', color: NONE },
];

export const GRID_TRACKERS: readonly GridTracker[] = [
  {
    key: 'emotions',
    label: 'Mood',
    group: 'Feelings',
    legend: EMOTIONS.map((e) => ({ label: e.label, color: e.color })),
    colorsFor: (d) => d.emotions.map((k) => emotionInfo(k).color),
    describe: (d) =>
      d.emotions.length ? d.emotions.map((k) => emotionInfo(k).label).join(', ') : null,
  },
  {
    key: 'cried',
    label: 'Cried',
    group: 'Feelings',
    legend: [
      { label: "Didn't cry", color: NONE },
      { label: 'Once', color: '#CFE0F6' },
      { label: '2+ times', color: '#A9C8EE' },
    ],
    colorsFor: (d) => bucket(d.criedCount, [1, 2], [NONE, '#CFE0F6', '#A9C8EE']),
    describe: (d) =>
      d.criedCount == null
        ? null
        : d.criedCount === 0
          ? "Didn't cry"
          : `Cried ${d.criedCount} time${d.criedCount === 1 ? '' : 's'}`,
  },
  {
    key: 'sleepQuality',
    label: 'Sleep quality',
    group: 'Body',
    legend: [1, 2, 3, 4, 5].map((n) => ({ label: String(n), color: SCALE_5[n - 1] })),
    colorsFor: (d) => scale5(d.sleepQuality),
    describe: (d) => (d.sleepQuality == null ? null : `Sleep quality ${d.sleepQuality}/5`),
  },
  {
    key: 'sleepHours',
    label: 'Sleep hours',
    group: 'Body',
    auto: true,
    legend: [
      { label: '< 5h', color: '#FBE6DE' },
      { label: '5–6h', color: '#F6CDBD' },
      { label: '6–7h', color: '#EFB29C' },
      { label: '7–8h', color: '#E59680' },
      { label: '8h+', color: '#D97D66' },
    ],
    colorsFor: (d) => bucket(d.sleepMinutes, [300, 360, 420, 480], SCALE_5),
    describe: (d) => (d.sleepMinutes == null ? null : `Slept ${hoursLabel(d.sleepMinutes)}`),
  },
  {
    key: 'energy',
    label: 'Energy',
    group: 'Body',
    legend: [1, 2, 3, 4, 5].map((n) => ({ label: String(n), color: SCALE_5[n - 1] })),
    colorsFor: (d) => scale5(d.energy),
    describe: (d) => (d.energy == null ? null : `Energy ${d.energy}/5`),
  },
  {
    key: 'steps',
    label: 'Steps',
    group: 'Body',
    auto: true,
    legend: [
      { label: '< 2k', color: '#E6F3DE' },
      { label: '2–5k', color: '#CDE7BF' },
      { label: '5–8k', color: '#B2D9A0' },
      { label: '8–12k', color: '#97CA83' },
      { label: '12k+', color: '#7DBA6A' },
    ],
    colorsFor: (d) =>
      bucket(
        d.steps,
        [2000, 5000, 8000, 12000],
        ['#E6F3DE', '#CDE7BF', '#B2D9A0', '#97CA83', '#7DBA6A']
      ),
    describe: (d) => (d.steps == null ? null : `${d.steps.toLocaleString('en-US')} steps`),
  },
  {
    key: 'water',
    label: 'Water',
    group: 'Body',
    legend: [
      { label: '0–3', color: '#E3F0FA' },
      { label: '4–5', color: '#C6E1F4' },
      { label: '6–7', color: '#A7D0EE' },
      { label: '8+', color: '#86BDE6' },
    ],
    colorsFor: (d) =>
      bucket(d.waterGlasses, [4, 6, 8], ['#E3F0FA', '#C6E1F4', '#A7D0EE', '#86BDE6']),
    describe: (d) => (d.waterGlasses == null ? null : `${d.waterGlasses} glasses of water`),
  },
  {
    key: 'focusStudies',
    label: 'Studies hours',
    group: 'Growth',
    auto: true,
    legend: [
      { label: '< 30m', color: '#EFE8F8' },
      { label: '30m–1h', color: '#DDD0F1' },
      { label: '1–3h', color: '#C9B6E8' },
      { label: '3h+', color: '#B49CDE' },
    ],
    colorsFor: (d) =>
      d.focus.studies > 0
        ? bucket(d.focus.studies, [30, 60, 180], ['#EFE8F8', '#DDD0F1', '#C9B6E8', '#B49CDE'])
        : [],
    describe: (d) => (d.focus.studies > 0 ? `Studies: ${hoursLabel(d.focus.studies)}` : null),
  },
  {
    key: 'focusWork',
    label: 'Work hours',
    group: 'Growth',
    auto: true,
    legend: [
      { label: '< 30m', color: '#E2EDF7' },
      { label: '30m–1h', color: '#C5DBEF' },
      { label: '1–3h', color: '#A6C6E6' },
      { label: '3h+', color: '#88B2DC' },
    ],
    colorsFor: (d) =>
      d.focus.work > 0
        ? bucket(d.focus.work, [30, 60, 180], ['#E2EDF7', '#C5DBEF', '#A6C6E6', '#88B2DC'])
        : [],
    describe: (d) => (d.focus.work > 0 ? `Work: ${hoursLabel(d.focus.work)}` : null),
  },
  {
    key: 'focusLearning',
    label: 'Learning hours',
    group: 'Growth',
    auto: true,
    legend: [
      { label: '< 30m', color: '#DDF2EF' },
      { label: '30m–1h', color: '#BCE5DF' },
      { label: '1–3h', color: '#9AD7CE' },
      { label: '3h+', color: '#7AC8BD' },
    ],
    colorsFor: (d) =>
      d.focus.learning > 0
        ? bucket(d.focus.learning, [30, 60, 180], ['#DDF2EF', '#BCE5DF', '#9AD7CE', '#7AC8BD'])
        : [],
    describe: (d) => (d.focus.learning > 0 ? `Learning: ${hoursLabel(d.focus.learning)}` : null),
  },
  {
    key: 'screenTime',
    label: 'Screen time',
    group: 'Growth',
    legend: [
      { label: '< 2h', color: '#E6F3DE' },
      { label: '2–4h', color: '#F8EBB8' },
      { label: '4–6h', color: '#F5D1A8' },
      { label: '6h+', color: '#EFAF9A' },
    ],
    colorsFor: (d) =>
      bucket(d.screenTimeMinutes, [120, 240, 360], ['#E6F3DE', '#F8EBB8', '#F5D1A8', '#EFAF9A']),
    describe: (d) =>
      d.screenTimeMinutes == null ? null : `Screen time ${hoursLabel(d.screenTimeMinutes)}`,
  },
  {
    key: 'priorities',
    label: 'Priorities done',
    group: 'Growth',
    legend: [
      { label: 'None', color: NONE },
      { label: 'Some', color: '#F6CDBD' },
      { label: 'All', color: '#D97D66' },
    ],
    colorsFor: (d) =>
      d.prioritiesTotal === 0
        ? []
        : [
            d.prioritiesDone === 0
              ? NONE
              : d.prioritiesDone < d.prioritiesTotal
                ? '#F6CDBD'
                : '#D97D66',
          ],
    describe: (d) =>
      d.prioritiesTotal === 0 ? null : `${d.prioritiesDone}/${d.prioritiesTotal} priorities done`,
  },
  {
    key: 'friends',
    label: 'Out with friends',
    group: 'Life & fun',
    legend: YES_NO_LEGEND('Yes', '#F4B3C6'),
    colorsFor: (d) => yesNo(d.moments.friends, '#F4B3C6'),
    describe: (d) => (d.moments.friends ? 'Out with friends' : null),
  },
  {
    key: 'newPlace',
    label: 'New place',
    group: 'Life & fun',
    legend: YES_NO_LEGEND('Yes', '#9AD7CE'),
    colorsFor: (d) => yesNo(d.moments.newPlace, '#9AD7CE'),
    describe: (d) => (d.moments.newPlace ? 'Visited a new place' : null),
  },
  {
    key: 'fastFood',
    label: 'Fast food / milk tea',
    group: 'Life & fun',
    legend: YES_NO_LEGEND('Yes', '#F8C29A'),
    colorsFor: (d) => yesNo(d.moments.fastFood, '#F8C29A'),
    describe: (d) => (d.moments.fastFood ? 'Fast food / milk tea' : null),
  },
];

export interface WaterTotals {
  /** Every glass logged in these days (Wrapped: "glasses of water this year"). */
  total: number;
  /** Days with a water entry (0 counts as logged). */
  daysLogged: number;
  /** Average glasses on logged days. */
  average: number;
}

/** Totals water for a set of days, usually one calendar year. Days with no entry are skipped. */
export function waterTotals(days: readonly Pick<CheckinGridDay, 'waterGlasses'>[]): WaterTotals {
  let total = 0;
  let daysLogged = 0;
  for (const d of days) {
    if (d.waterGlasses == null) continue;
    total += d.waterGlasses;
    daysLogged += 1;
  }
  return { total, daysLogged, average: daysLogged ? total / daysLogged : 0 };
}

/** Small year summary for the top of a grid. */
export function summarizeTracker(key: GridTrackerKey, days: readonly CheckinGridDay[]): string {
  const count = (pred: (d: CheckinGridDay) => boolean) => days.filter(pred).length;
  const avg = (vals: number[]) => (vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0);
  switch (key) {
    case 'emotions': {
      const tally = new Map<EmotionKey, number>();
      for (const d of days) for (const e of d.emotions) tally.set(e, (tally.get(e) ?? 0) + 1);
      const top = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
      return top ? `Most often: ${emotionInfo(top[0]).label} (${top[1]} days)` : 'No entries yet';
    }
    case 'cried': {
      const total = days.reduce((s, d) => s + (d.criedCount ?? 0), 0);
      return `Cried ${total} time${total === 1 ? '' : 's'} on ${count((d) => (d.criedCount ?? 0) > 0)} days`;
    }
    case 'sleepHours': {
      const v = days.map((d) => d.sleepMinutes).filter((n): n is number => n != null);
      return v.length
        ? `Average ${hoursLabel(Math.round(avg(v)))} over ${v.length} nights`
        : 'No sleep data yet';
    }
    case 'steps': {
      const total = days.reduce((s, d) => s + (d.steps ?? 0), 0);
      return `${total.toLocaleString('en-US')} steps`;
    }
    case 'sleepQuality':
    case 'energy': {
      const v = days
        .map((d) => (key === 'energy' ? d.energy : d.sleepQuality))
        .filter((n): n is number => n != null);
      return v.length ? `Average ${avg(v).toFixed(1)}/5` : 'No entries yet';
    }
    case 'water': {
      const w = waterTotals(days);
      return w.daysLogged
        ? `${w.total.toLocaleString('en-US')} glass${w.total === 1 ? '' : 'es'} in total · average ${w.average.toFixed(1)} a day`
        : 'No entries yet';
    }
    case 'focusStudies':
    case 'focusWork':
    case 'focusLearning': {
      const field = key === 'focusStudies' ? 'studies' : key === 'focusWork' ? 'work' : 'learning';
      const total = days.reduce((sum, d) => sum + d.focus[field], 0);
      return total ? `${hoursLabel(total)} in total` : 'No focus time logged yet';
    }
    case 'screenTime': {
      const v = days.map((d) => d.screenTimeMinutes).filter((n): n is number => n != null);
      return v.length ? `Average ${hoursLabel(Math.round(avg(v)))} a day` : 'No entries yet';
    }
    case 'priorities': {
      const total = days.reduce((s, d) => s + d.prioritiesTotal, 0);
      const done = days.reduce((s, d) => s + d.prioritiesDone, 0);
      return total ? `${done} of ${total} priorities done` : 'No entries yet';
    }
    case 'friends':
      return `${count((d) => d.moments.friends === true)} days`;
    case 'newPlace':
      return `${count((d) => d.moments.newPlace === true)} days`;
    case 'fastFood':
      return `${count((d) => d.moments.fastFood === true)} days`;
  }
}

/** Mood labels per date from check-ins, for Mood & Patterns (ADR-034). */
export function checkinMoodLabelsByDate(
  checkins: readonly Pick<DailyCheckin, 'logDate' | 'emotions'>[]
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const c of checkins) {
    const labels = normalizeEmotions(c.emotions)
      .map((k) => EMOTIONS.find((e) => e.key === k)?.label)
      .filter((l): l is string => Boolean(l));
    if (labels.length > 0) out[c.logDate] = labels;
  }
  return out;
}

/** The fields a check-in save may change (the server route accepts the same shape). */
export interface CheckinPatch {
  part: 'morning' | 'night' | 'edit';
  sleepQuality?: number | null;
  energy?: number | null;
  priorities?: { text: string; done?: boolean }[];
  emotions?: EmotionKey[];
  criedCount?: number | null;
  positive?: string;
  song?: { title: string; artist: string } | null;
  waterGlasses?: number | null;
  screenTimeMinutes?: number | null;
  habits?: Partial<DailyCheckin['habits']>;
  bookTitle?: string;
  moments?: Partial<DailyCheckin['moments']>;
}

/** Applies a save to a check-in, as the server would. Used by demo mode and offline saves. */
export function applyCheckinPatch(
  current: DailyCheckin,
  input: CheckinPatch,
  now: string
): DailyCheckin {
  return {
    ...current,
    ...(input.sleepQuality !== undefined ? { sleepQuality: input.sleepQuality } : {}),
    ...(input.energy !== undefined ? { energy: input.energy } : {}),
    ...(input.priorities ? { priorities: normalizePriorities(input.priorities) } : {}),
    ...(input.emotions
      ? { emotions: normalizeEmotions(input.emotions.filter((e) => EMOTION_KEYS.includes(e))) }
      : {}),
    ...(input.criedCount !== undefined ? { criedCount: input.criedCount } : {}),
    ...(input.positive !== undefined ? { positive: input.positive.trim() } : {}),
    ...(input.song !== undefined ? { song: input.song } : {}),
    ...(input.waterGlasses !== undefined ? { waterGlasses: input.waterGlasses } : {}),
    ...(input.screenTimeMinutes !== undefined
      ? { screenTimeMinutes: input.screenTimeMinutes }
      : {}),
    ...(input.bookTitle !== undefined ? { bookTitle: input.bookTitle.trim() } : {}),
    habits: { ...current.habits, ...(input.habits ?? {}) },
    moments: { ...current.moments, ...(input.moments ?? {}) },
    morningDoneAt: current.morningDoneAt ?? (input.part === 'morning' ? now : null),
    nightDoneAt: current.nightDoneAt ?? (input.part === 'night' ? now : null),
    updatedAt: now,
  };
}
