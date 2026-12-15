/**
 * Achievements + Cravings client (ADR-031). Demo mode keeps data in this browser only.
 */

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  canWriteLetterFor,
  computeCravingTotals,
  countWords,
  letterOpensOn,
} from '@chestlist/domain/achievementsCravings';
import type {
  Achievement,
  AchievementKind,
  Craving,
  CravingStatus,
  CravingTotals,
  FutureLetterStatus,
} from '@chestlist/domain/types';

export interface AchievementDraft {
  title: string;
  kind: AchievementKind;
  achievedOn: string;
  proofUrl: string | null;
  note: string;
}

async function getBearerToken(): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token ?? null;
}

async function isDemoMode(): Promise<boolean> {
  return isDevDemoModeEnabled() && !(await getBearerToken());
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/v1${path}`, {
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
  if (!res.ok || !payload.data)
    throw new Error(payload.error?.message || 'Something went wrong. Please try again.');
  return payload.data;
}

// ---------------- demo store ----------------
const DEMO_KEY = 'chestlist_dev_demo_extras_v1';
interface DemoState {
  achievements: Achievement[];
  cravings: Craving[];
}
function loadDemo(): DemoState {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) return JSON.parse(raw) as DemoState;
  } catch {
    // ignore
  }
  const year = getManilaDateString().slice(0, 4);
  return {
    achievements: [
      {
        id: 'demo-ach-1',
        title: 'Capstone proposal approved',
        kind: 'milestone',
        achievedOn: `${year}-10-15`,
        proofUrl: null,
        note: '',
        createdAt: new Date().toISOString(),
      },
    ],
    cravings: [
      {
        id: 'demo-cr-1',
        item: 'Mechanical keyboard',
        price: 2400,
        wantedOn: `${year}-11-20`,
        status: 'resisted',
        decidedOn: `${year}-11-22`,
        createdAt: new Date().toISOString(),
      },
    ],
  };
}
function saveDemo(s: DemoState) {
  try {
    localStorage.setItem(DEMO_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

// ---------------- Achievements ----------------
export async function listAchievements(): Promise<Achievement[]> {
  if (await isDemoMode()) {
    return [...loadDemo().achievements].sort((a, b) => b.achievedOn.localeCompare(a.achievedOn));
  }
  return (await api<{ achievements: Achievement[] }>('/achievements')).achievements;
}

export async function saveAchievement(draft: AchievementDraft, id?: string): Promise<Achievement> {
  if (await isDemoMode()) {
    const s = loadDemo();
    const saved: Achievement = {
      ...draft,
      title: draft.title.trim(),
      id: id ?? `demo-ach-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    s.achievements = id
      ? s.achievements.map((a) => (a.id === id ? saved : a))
      : [...s.achievements, saved];
    saveDemo(s);
    return saved;
  }
  const res = await api<{ achievement: Achievement }>(
    id ? `/achievements/${id}` : '/achievements',
    {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(draft),
    }
  );
  return res.achievement;
}

export async function removeAchievement(id: string): Promise<void> {
  if (await isDemoMode()) {
    const s = loadDemo();
    s.achievements = s.achievements.filter((a) => a.id !== id);
    saveDemo(s);
    return;
  }
  await api(`/achievements/${id}`, { method: 'DELETE' });
}

// ---------------- Cravings ----------------
export async function listCravings(
  year: number
): Promise<{ cravings: Craving[]; totals: CravingTotals }> {
  if (await isDemoMode()) {
    const all = loadDemo().cravings;
    return {
      cravings: all
        .filter((c) => c.wantedOn.startsWith(`${year}-`) || c.status === 'waiting')
        .sort((a, b) => b.wantedOn.localeCompare(a.wantedOn)),
      totals: computeCravingTotals(all, year),
    };
  }
  return api(`/cravings?year=${year}`);
}

export async function addCraving(item: string, price: number): Promise<Craving> {
  if (await isDemoMode()) {
    const s = loadDemo();
    const c: Craving = {
      id: `demo-cr-${Date.now()}`,
      item: item.trim(),
      price,
      wantedOn: getManilaDateString(),
      status: 'waiting',
      decidedOn: null,
      createdAt: new Date().toISOString(),
    };
    s.cravings.push(c);
    saveDemo(s);
    return c;
  }
  return (
    await api<{ craving: Craving }>('/cravings', {
      method: 'POST',
      body: JSON.stringify({ item, price }),
    })
  ).craving;
}

export async function decideCraving(id: string, status: CravingStatus): Promise<Craving> {
  if (await isDemoMode()) {
    const s = loadDemo();
    const today = getManilaDateString();
    s.cravings = s.cravings.map((c) =>
      c.id === id ? { ...c, status, decidedOn: status === 'waiting' ? null : today } : c
    );
    saveDemo(s);
    return s.cravings.find((c) => c.id === id)!;
  }
  return (
    await api<{ craving: Craving }>(`/cravings/${id}/decision`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    })
  ).craving;
}

export async function removeCraving(id: string): Promise<void> {
  if (await isDemoMode()) {
    const s = loadDemo();
    s.cravings = s.cravings.filter((c) => c.id !== id);
    saveDemo(s);
    return;
  }
  await api(`/cravings/${id}`, { method: 'DELETE' });
}

// ---------------- Letter to future me (ADR-032) ----------------
const DEMO_LETTER_KEY = 'chestlist_dev_demo_letters_v1';

export async function fetchLetter(year: number): Promise<FutureLetterStatus> {
  if (await isDemoMode()) {
    const today = getManilaDateString();
    const letters = JSON.parse(localStorage.getItem(DEMO_LETTER_KEY) ?? '{}') as Record<
      string,
      { body: string; writtenOn: string }
    >;
    const l = letters[String(year)];
    const opensOn = letterOpensOn(year);
    const isOpen = today >= opensOn;
    return {
      year,
      written: Boolean(l),
      writtenOn: l?.writtenOn ?? null,
      opensOn,
      isOpen,
      body: l && isOpen ? l.body : null,
      wordCount: l && isOpen ? countWords(l.body) : null,
    };
  }
  return api<FutureLetterStatus>(`/letters/${year}`);
}

export async function sealLetter(year: number, body: string): Promise<FutureLetterStatus> {
  if (await isDemoMode()) {
    const today = getManilaDateString();
    if (!canWriteLetterFor(year, today)) {
      throw new Error(`The ${year} letter can't be written now.`);
    }
    const letters = JSON.parse(localStorage.getItem(DEMO_LETTER_KEY) ?? '{}') as Record<
      string,
      unknown
    >;
    letters[String(year)] = { body: body.trim(), writtenOn: today };
    localStorage.setItem(DEMO_LETTER_KEY, JSON.stringify(letters));
    return fetchLetter(year);
  }
  return api<FutureLetterStatus>(`/letters/${year}`, {
    method: 'PUT',
    body: JSON.stringify({ body }),
  });
}
