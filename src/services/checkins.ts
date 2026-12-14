/**
 * Daily check-ins client (ADR-030). Talks to /api/v1/checkins; in local demo mode it keeps
 * check-ins in this browser only.
 */

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { addCalendarDays, getManilaDateString } from '../domain/dates';
import { focusMinutesByCategory } from '../domain/focus';
import {
  EMOTION_KEYS,
  emptyCheckin,
  normalizeEmotions,
  normalizePriorities,
  toGridDay,
  checkinMoodLabelsByDate,
} from '../domain/checkins';
import type { CheckinDayPayload, CheckinYearPayload, DailyCheckin, EmotionKey } from '../types';

export type CheckinPart = 'morning' | 'night' | 'edit';

export interface CheckinSaveInput {
  date?: string;
  part: CheckinPart;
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

async function getBearerToken(): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token ?? null;
}

async function shouldUseDevDemoStore(): Promise<boolean> {
  if (!isDevDemoModeEnabled()) return false;
  return !(await getBearerToken());
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/v1/checkins${path}`, {
    ...init,
    credentials: 'include',
    headers: { ...headers, ...(init.headers || {}) },
  });
  let payload: { data?: T | null; error?: { message?: string } | null } = {};
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    payload = {};
  }
  if (!res.ok || !payload.data) {
    throw new Error(payload.error?.message || 'Could not reach your check-in right now.');
  }
  return payload.data;
}

// -----------------------------------------------------------------------------
// Demo mode (this browser only)
// -----------------------------------------------------------------------------

const DEMO_KEY = 'chestlist_dev_demo_checkins_v1';

interface DemoState {
  days: Record<string, DailyCheckin>;
  streak: { current: number; best: number; last: string | null };
}

function seededDemo(): DemoState {
  const today = getManilaDateString();
  const days: Record<string, DailyCheckin> = {};
  const picks: EmotionKey[][] = [
    ['happy'],
    ['productive', 'stressed'],
    ['bored'],
    ['sad', 'tired'],
    ['excited', 'happy'],
    ['nervous', 'stressed', 'productive'],
    ['annoyed'],
    ['normal'],
    ['unwell', 'tired'],
  ];
  for (let i = 1; i <= 70; i += 1) {
    const date = addCalendarDays(today, -i);
    const c = emptyCheckin(date);
    const seed = (i * 7) % 11;
    days[date] = {
      ...c,
      sleepQuality: (seed % 5) + 1,
      energy: ((seed + 2) % 5) + 1,
      emotions: picks[i % picks.length],
      criedCount: i % 9 === 0 ? 1 : 0,
      waterGlasses: 3 + (seed % 6),
      screenTimeMinutes: 120 + seed * 25,
      habits: { studied: i % 3 !== 0, prayed: i % 2 === 0, read: i % 4 === 0 },
      moments: { friends: i % 6 === 0, newPlace: i % 15 === 0, fastFood: i % 4 === 1 },
      priorities: [
        { text: 'Demo priority', done: i % 2 === 0 },
        { text: 'Another one', done: i % 3 === 0 },
      ],
      positive: 'A small good thing (demo)',
      morningDoneAt: `${date}T08:00:00+08:00`,
      nightDoneAt: `${date}T21:30:00+08:00`,
      updatedAt: `${date}T21:30:00+08:00`,
    };
  }
  return { days, streak: { current: 4, best: 12, last: addCalendarDays(today, -1) } };
}

function loadDemo(): DemoState {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) return JSON.parse(raw) as DemoState;
  } catch {
    // ignore
  }
  const seeded = seededDemo();
  saveDemo(seeded);
  return seeded;
}

/** Demo mode: check-in mood labels by date, for Mood & Patterns. */
export function demoCheckinMoodsByDate(from: string, to: string): Record<string, string[]> {
  const days = Object.values(loadDemo().days).filter((d) => d.logDate >= from && d.logDate <= to);
  return checkinMoodLabelsByDate(days);
}

function saveDemo(state: DemoState) {
  try {
    localStorage.setItem(DEMO_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

function demoSteps(date: string): number {
  const n = Number(date.replace(/-/g, '')) % 97;
  return 2500 + n * 110;
}

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

export async function fetchCheckinDay(date: string): Promise<CheckinDayPayload> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemo();
    const lastBookTitle =
      Object.values(state.days)
        .filter((d) => d.logDate < date && d.bookTitle)
        .sort((a, b) => b.logDate.localeCompare(a.logDate))[0]?.bookTitle ?? '';
    return {
      lastBookTitle,
      checkin: state.days[date] ?? emptyCheckin(date),
      auto: {
        sleepMinutes: 405,
        deepSleepMinutes: 82,
        steps: demoSteps(date),
        hydrationCups: null,
      },
      streak: { current: state.streak.current, best: state.streak.best },
    };
  }
  return apiRequest<CheckinDayPayload>(`/day?date=${encodeURIComponent(date)}`);
}

export async function saveCheckin(input: CheckinSaveInput): Promise<CheckinDayPayload> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemo();
    const today = getManilaDateString();
    const date = input.date ?? today;
    const current = state.days[date] ?? emptyCheckin(date);
    const now = new Date().toISOString();
    const next: DailyCheckin = {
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
    let starsAwarded = 0;
    if (input.part === 'night' && date === today && !current.nightDoneAt) {
      const continued = state.streak.last === addCalendarDays(today, -1);
      state.streak.current = continued ? state.streak.current + 1 : 1;
      state.streak.best = Math.max(state.streak.best, state.streak.current);
      state.streak.last = today;
      starsAwarded = 5;
    }
    state.days[date] = next;
    saveDemo(state);
    return {
      checkin: next,
      auto: {
        sleepMinutes: 405,
        deepSleepMinutes: 82,
        steps: demoSteps(date),
        hydrationCups: null,
      },
      streak: { current: state.streak.current, best: state.streak.best },
      starsAwarded,
    };
  }
  return apiRequest<CheckinDayPayload>('/day', { method: 'PUT', body: JSON.stringify(input) });
}

export async function fetchCheckinYear(year: number): Promise<CheckinYearPayload> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemo();
    // Demo Planner habits live in the habits demo store (same browser).
    let demoHabits: {
      id: string;
      title: string;
      color: string;
      cadence: string;
      isArchived: boolean;
    }[] = [];
    let demoLogs: { habitId: string; logDate: string; completed: boolean }[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem('chestlist_dev_demo_habits_v1') ?? '{}') as {
        habits?: typeof demoHabits;
        logs?: typeof demoLogs;
      };
      demoHabits = (raw.habits ?? []).filter((h) => h.cadence === 'daily' && !h.isArchived);
      demoLogs = raw.logs ?? [];
    } catch {
      // ignore
    }
    let demoFocus: {
      sessionDate: string;
      category?: 'studies' | 'work' | 'learning' | null;
      durationSeconds: number;
    }[] = [];
    try {
      demoFocus =
        (
          JSON.parse(localStorage.getItem('chestlist_dev_demo_planner_v1') ?? '{}') as {
            focusSessions?: typeof demoFocus;
          }
        ).focusSessions ?? [];
    } catch {
      // ignore
    }
    const focusOn = (date: string) =>
      focusMinutesByCategory(demoFocus.filter((f) => f.sessionDate === date));
    const doneOn = (date: string) =>
      demoLogs.filter((l) => l.completed && l.logDate === date).map((l) => l.habitId);
    // Days with a check-in, a habit tick or focus time (same rule as the server).
    const allDates = new Set<string>([
      ...Object.keys(state.days),
      ...demoLogs.filter((l) => l.completed).map((l) => l.logDate),
      ...demoFocus.map((f) => f.sessionDate),
    ]);
    const days = [...allDates]
      .map((date) => state.days[date] ?? emptyCheckin(date))
      .filter((d) => d.logDate.startsWith(String(year)))
      .sort((a, b) => a.logDate.localeCompare(b.logDate))
      .map((d) =>
        toGridDay(d, {
          sleepMinutes: 360 + (Number(d.logDate.slice(8)) % 5) * 30,
          steps: demoSteps(d.logDate),
          habitsDone: doneOn(d.logDate),
          focus: focusOn(d.logDate),
        })
      );
    return {
      year,
      days,
      habits: demoHabits.map((h) => ({ id: h.id, title: h.title, color: h.color })),
    };
  }
  return apiRequest<CheckinYearPayload>(`/year?year=${year}`);
}

// "Log moods" elsewhere in the app opens tonight's check-in on Overview (ADR-036).
const NIGHT_REQUEST_KEY = 'chestlist_open_night_checkin';

export function requestNightCheckin(): void {
  try {
    sessionStorage.setItem(NIGHT_REQUEST_KEY, '1');
  } catch {
    // ignore: the check-in still opens on its usual part
  }
}

/** True once after requestNightCheckin(); clears the request. */
export function takeNightCheckinRequest(): boolean {
  try {
    const wanted = sessionStorage.getItem(NIGHT_REQUEST_KEY) === '1';
    if (wanted) sessionStorage.removeItem(NIGHT_REQUEST_KEY);
    return wanted;
  } catch {
    return false;
  }
}
