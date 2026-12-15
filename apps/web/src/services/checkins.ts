/**
 * Daily check-ins client (ADR-030). Talks to /api/v1/checkins; in local demo mode it keeps
 * check-ins in this browser only.
 */

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import { focusMinutesByCategory } from '@chestlist/domain/focus';
import {
  applyCheckinPatch,
  emptyCheckin,
  toGridDay,
  checkinMoodLabelsByDate,
} from '@chestlist/domain/checkins';
import type { CheckinPatch } from '@chestlist/domain/checkins';
import type { CheckinDayPayload, CheckinYearPayload, DailyCheckin, EmotionKey } from '@chestlist/domain/types';

export type CheckinPart = 'morning' | 'night' | 'edit';

export interface CheckinSaveInput extends CheckinPatch {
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
    throw new CheckinApiError(
      payload.error?.message || 'Could not reach your check-in right now.',
      res.status
    );
  }
  return payload.data;
}

class CheckinApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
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
  try {
    const res = await apiRequest<CheckinDayPayload>(`/day?date=${encodeURIComponent(date)}`);
    rememberOfflineDay(res);
    return res;
  } catch (err) {
    if (!isNetworkFailure(err)) throw err;
    return { ...offlineDay(date), offline: true };
  }
}

export async function saveCheckin(input: CheckinSaveInput): Promise<CheckinDayPayload> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemo();
    const today = getManilaDateString();
    const date = input.date ?? today;
    const current = state.days[date] ?? emptyCheckin(date);
    const now = new Date().toISOString();
    const next: DailyCheckin = applyCheckinPatch(current, input, now);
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
  const date = input.date ?? getManilaDateString();
  try {
    const res = await apiRequest<CheckinDayPayload>('/day', {
      method: 'PUT',
      body: JSON.stringify({ ...input, date }),
    });
    rememberOfflineDay(res);
    return res;
  } catch (err) {
    if (!isNetworkFailure(err)) throw err;
    return queueOfflineSave({ ...input, date });
  }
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

// -----------------------------------------------------------------------------
// Offline check-ins (ADR-037). The last few days are kept on this device so the card
// opens without a connection; saves made offline wait in a queue and are sent in order
// once the phone is back online. Diary and money never work offline.
// -----------------------------------------------------------------------------

/** Also cleared on log out (src/api.ts). */
export const OFFLINE_CHECKINS_KEY = 'chestlist_checkin_offline_v1';
export const CHECKINS_SYNCED_EVENT = 'chestlist:checkins-synced';
const OFFLINE_DAYS_KEPT = 3;

interface OfflineState {
  days: Record<string, CheckinDayPayload>;
  queue: (CheckinSaveInput & { date: string })[];
}

function loadOffline(): OfflineState {
  try {
    const parsed = JSON.parse(localStorage.getItem(OFFLINE_CHECKINS_KEY) ?? 'null');
    if (parsed && typeof parsed === 'object') {
      return { days: parsed.days ?? {}, queue: Array.isArray(parsed.queue) ? parsed.queue : [] };
    }
  } catch {
    // fall through
  }
  return { days: {}, queue: [] };
}

function saveOffline(state: OfflineState) {
  const keep = Object.keys(state.days).sort().slice(-OFFLINE_DAYS_KEPT);
  const days = Object.fromEntries(keep.map((d) => [d, state.days[d]]));
  try {
    localStorage.setItem(OFFLINE_CHECKINS_KEY, JSON.stringify({ days, queue: state.queue }));
  } catch {
    // storage full or blocked: offline saving just isn't available
  }
}

function isNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return err instanceof TypeError; // fetch() rejects with TypeError when there is no connection
}

function rememberOfflineDay(res: CheckinDayPayload) {
  const state = loadOffline();
  // A newer queued save for this day stays on top of the server copy until it syncs.
  if (state.queue.some((q) => q.date === res.checkin.logDate)) return;
  const { starsAwarded: _stars, offline: _o, queued: _q, ...rest } = res;
  state.days[res.checkin.logDate] = rest;
  saveOffline(state);
}

function offlineDay(date: string): CheckinDayPayload {
  return (
    loadOffline().days[date] ?? {
      checkin: emptyCheckin(date),
      auto: { sleepMinutes: null, deepSleepMinutes: null, steps: null, hydrationCups: null },
      streak: { current: 0, best: 0 },
    }
  );
}

function queueOfflineSave(input: CheckinSaveInput & { date: string }): CheckinDayPayload {
  const state = loadOffline();
  const base = state.days[input.date] ?? offlineDay(input.date);
  const next: CheckinDayPayload = {
    ...base,
    checkin: applyCheckinPatch(base.checkin, input, new Date().toISOString()),
  };
  state.days[input.date] = next;
  state.queue.push(input);
  saveOffline(state);
  return { ...next, starsAwarded: 0, offline: true, queued: true };
}

export function pendingOfflineCheckins(): number {
  return loadOffline().queue.length;
}

let flushing = false;

/** Sends queued offline saves in order. Returns how many were sent. */
export async function flushOfflineCheckins(): Promise<number> {
  if (flushing || (await shouldUseDevDemoStore()) || !(await getBearerToken())) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (;;) {
      const state = loadOffline();
      const next = state.queue[0];
      if (!next) break;
      try {
        await apiRequest<CheckinDayPayload>('/day', { method: 'PUT', body: JSON.stringify(next) });
      } catch (err) {
        // Drop a save only when the server says the save itself is invalid; anything else
        // (offline, signed out, server waking up) keeps it for the next try.
        const invalid = err instanceof CheckinApiError && [400, 409, 422].includes(err.status);
        if (!invalid) break;
      }
      const after = loadOffline();
      after.queue = after.queue.slice(1);
      delete after.days[next.date]; // the server copy is fetched fresh next time
      saveOffline(after);
      sent += 1;
    }
  } finally {
    flushing = false;
  }
  if (sent > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHECKINS_SYNCED_EVENT, { detail: { sent } }));
  }
  return sent;
}
