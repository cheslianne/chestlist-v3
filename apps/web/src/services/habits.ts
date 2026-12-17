import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import {
  computeMonthlyHabitAnalytics,
  computeYearlyHabitDashboard,
  getHabitTreeStage,
  type HabitTreeInfo,
  type MonthlyHabitAnalytics,
  type YearlyHabitDashboard,
  normalizeDaysOfWeek,
} from '@chestlist/domain/habits';
import type {
  HabitCadence,
  HabitLogRecord,
  HabitRecord,
  LifeArea,
  MonthlyLearningRecord,
} from '@chestlist/domain/types';

export interface MonthlyHabitsPayload {
  year: number;
  month: number;
  todayStr: string;
  habits: HabitRecord[];
  logs: HabitLogRecord[];
  analytics: MonthlyHabitAnalytics;
  monthlyLearning: MonthlyLearningRecord;
}

const DEMO_HABITS_KEY = 'chestlist_dev_demo_habits_v1';

interface DemoHabitsState {
  habits: HabitRecord[];
  logs: HabitLogRecord[];
  learnings: Record<string, MonthlyLearningRecord>;
}

async function getBearerToken(): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token ?? null;
}

async function shouldUseDevDemoStore(): Promise<boolean> {
  if (!isDevDemoModeEnabled()) return false;
  const token = await getBearerToken();
  return !token;
}

function createInitialDemoHabits(): DemoHabitsState {
  const today = getManilaDateString();
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));

  const habits: HabitRecord[] = [
    {
      id: 'demo-hab-1',
      title: 'Drink 8 glasses of water',
      cadence: 'daily',
      weeklyGoalCount: 7,
      daysOfWeek: null,
      lifeArea: 'health',
      icon: 'droplets',
      color: '#2C5E5A',
      isArchived: false,
      sortOrder: 0,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'demo-hab-2',
      title: '30m focused study review',
      cadence: 'daily',
      weeklyGoalCount: 5,
      daysOfWeek: null,
      lifeArea: 'career',
      icon: 'book',
      color: '#B85D43',
      isArchived: false,
      sortOrder: 1,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'demo-hab-3',
      title: 'Log daily expenses in Chestlist',
      cadence: 'daily',
      weeklyGoalCount: 6,
      daysOfWeek: null,
      lifeArea: 'finances',
      icon: 'wallet',
      color: '#C26D1F',
      isArchived: false,
      sortOrder: 2,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'demo-hab-4',
      title: '10m evening stretch & wind-down',
      cadence: 'daily',
      weeklyGoalCount: 5,
      daysOfWeek: null,
      lifeArea: 'health',
      icon: 'moon',
      color: '#6D8C54',
      isArchived: false,
      sortOrder: 3,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'demo-hab-5',
      title: 'Read 10 pages before bed',
      cadence: 'daily',
      weeklyGoalCount: 4,
      daysOfWeek: null,
      lifeArea: 'growth',
      icon: 'sparkles',
      color: '#C45B76',
      isArchived: false,
      sortOrder: 4,
      createdAt: new Date().toISOString(),
    },
    // Weekly habits
    {
      id: 'demo-hab-w1',
      title: 'Sunday Reset & desk tidy',
      cadence: 'weekly',
      weeklyGoalCount: 1,
      daysOfWeek: null,
      lifeArea: 'home',
      icon: 'home',
      color: '#B85D43',
      isArchived: false,
      sortOrder: 5,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'demo-hab-w2',
      title: 'Alkansya weekly transfer',
      cadence: 'weekly',
      weeklyGoalCount: 1,
      daysOfWeek: null,
      lifeArea: 'finances',
      icon: 'piggy',
      color: '#2C5E5A',
      isArchived: false,
      sortOrder: 6,
      createdAt: new Date().toISOString(),
    },
    // Monthly habits
    {
      id: 'demo-hab-m1',
      title: 'Review monthly budget & subscriptions',
      cadence: 'monthly',
      weeklyGoalCount: 1,
      daysOfWeek: null,
      lifeArea: 'finances',
      icon: 'wallet',
      color: '#2C5E5A',
      isArchived: false,
      sortOrder: 7,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'demo-hab-m2',
      title: 'Catch up with close friends',
      cadence: 'monthly',
      weeklyGoalCount: 1,
      daysOfWeek: null,
      lifeArea: 'relationships',
      icon: 'heart',
      color: '#C45B76',
      isArchived: false,
      sortOrder: 8,
      createdAt: new Date().toISOString(),
    },
    // Yearly habits
    {
      id: 'demo-hab-y1',
      title: 'Finish 12 books this year',
      cadence: 'yearly',
      weeklyGoalCount: 1,
      daysOfWeek: null,
      lifeArea: 'growth',
      icon: 'book',
      color: '#6D8C54',
      isArchived: false,
      sortOrder: 9,
      createdAt: new Date().toISOString(),
    },
  ];

  // Seed realistic past-5-day ticks so Daily Forest & Tree Bloom look alive
  const logs: HabitLogRecord[] = [];
  for (let offset = 1; offset <= 6; offset++) {
    const dStr = addCalendarDays(today, -offset);
    for (let i = 0; i < 5; i++) {
      const shouldTick = (offset + i) % 3 !== 0;
      if (shouldTick) {
        logs.push({
          id: `demo-log-${offset}-${i}`,
          habitId: habits[i].id,
          logDate: dStr,
          completed: true,
          durationMinutes: i === 1 ? 35 : i === 3 ? 12 : null,
          note: '',
          createdAt: new Date().toISOString(),
        });
      }
    }
  }
  // Tick 3 of 5 today so today's tree starts as a growing Sapling (60%)
  for (const idx of [0, 1, 2]) {
    logs.push({
      id: `demo-log-today-${idx}`,
      habitId: habits[idx].id,
      logDate: today,
      completed: true,
      durationMinutes: idx === 1 ? 30 : null,
      note: '',
      createdAt: new Date().toISOString(),
    });
  }

  return {
    habits,
    logs,
    learnings: {
      [`${year}-${month}`]: {
        id: `demo-learning-${year}-${month}`,
        year,
        month,
        learnings: [
          'Short 30-minute study blocks stick better than marathon cramming.',
          'Logging expenses right after buying keeps my budget calm.',
        ],
        habitReflection: 'Morning water and expense tracking are becoming automatic!',
        moodReflection: 'Steadier sleep made weekdays feel noticeably lighter.',
        reminders: ['Prep umbrella for rainy commutes', 'Confirm allowance envelope on Sunday'],
        updatedAt: new Date().toISOString(),
      },
    },
  };
}

function loadDemoHabitsState(): DemoHabitsState {
  try {
    const raw = window.localStorage.getItem(DEMO_HABITS_KEY);
    if (raw) return JSON.parse(raw) as DemoHabitsState;
  } catch {
    // ignore
  }
  const initial = createInitialDemoHabits();
  saveDemoHabitsState(initial);
  return initial;
}

function saveDemoHabitsState(state: DemoHabitsState): void {
  try {
    window.localStorage.setItem(DEMO_HABITS_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`/api/v1/habits${path}`, {
    ...init,
    credentials: 'include',
    headers: { ...headers, ...(init.headers || {}) },
  });

  let payload: { data?: T | null; error?: { code?: string; message?: string } | null } = {};
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    payload = {};
  }

  if (!res.ok || !payload.data) {
    throw new Error(payload.error?.message || 'Could not complete your Habits request.');
  }

  return payload.data;
}

export async function fetchMonthlyHabits(
  year: number,
  month: number
): Promise<MonthlyHabitsPayload> {
  const todayStr = getManilaDateString();

  if (await shouldUseDevDemoStore()) {
    const state = loadDemoHabitsState();
    const analytics = computeMonthlyHabitAnalytics({
      habits: state.habits,
      logs: state.logs,
      year,
      month,
      todayStr,
    });
    const learningKey = `${year}-${month}`;
    const monthlyLearning = state.learnings[learningKey] ?? {
      id: `demo-learning-${learningKey}`,
      year,
      month,
      learnings: [],
      habitReflection: '',
      moodReflection: '',
      reminders: [],
      updatedAt: new Date().toISOString(),
    };
    return {
      year,
      month,
      todayStr,
      habits: state.habits,
      logs: state.logs,
      analytics,
      monthlyLearning,
    };
  }

  return apiRequest<MonthlyHabitsPayload>(
    `/monthly?year=${encodeURIComponent(year)}&month=${encodeURIComponent(month)}`
  );
}

export async function fetchYearlyHabits(year: number): Promise<YearlyHabitDashboard> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoHabitsState();
    return computeYearlyHabitDashboard({
      habits: state.habits,
      logs: state.logs,
      energyLogs: [],
      year,
      todayStr: getManilaDateString(),
    });
  }

  const res = await apiRequest<{ dashboard: YearlyHabitDashboard }>(
    `/yearly/${encodeURIComponent(year)}`
  );
  return res.dashboard;
}

export async function createHabit(input: {
  title: string;
  cadence: HabitCadence;
  weeklyGoalCount?: number;
  /** Daily habits: due weekdays (0 = Sunday); null or omitted = every day (ADR-041). */
  daysOfWeek?: number[] | null;
  lifeArea?: LifeArea;
  category?: string | null;
  color?: string;
}): Promise<HabitRecord> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoHabitsState();
    const habit: HabitRecord = {
      id: `demo-hab-${Date.now()}`,
      title: input.title.trim(),
      cadence: input.cadence,
      daysOfWeek:
        input.cadence === 'daily' ? normalizeDaysOfWeek(input.daysOfWeek ?? null) : null,
      weeklyGoalCount: input.weeklyGoalCount ?? 5,
      lifeArea: input.lifeArea ?? 'growth',
      category: input.category ?? null,
      icon: 'sprout',
      color: input.color ?? '#6D8C54',
      isArchived: false,
      sortOrder: state.habits.length,
      createdAt: new Date().toISOString(),
    };
    state.habits.push(habit);
    saveDemoHabitsState(state);
    return habit;
  }

  const res = await apiRequest<{ habit: HabitRecord }>('/', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.habit;
}

export async function updateHabit(
  habitId: string,
  patch: Partial<
    Pick<
      HabitRecord,
      | 'title'
      | 'cadence'
      | 'weeklyGoalCount'
      | 'daysOfWeek'
      | 'lifeArea'
      | 'category'
      | 'color'
      | 'isArchived'
    >
  >
): Promise<HabitRecord> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoHabitsState();
    const idx = state.habits.findIndex((h) => h.id === habitId);
    if (idx < 0) throw new Error('Habit not found.');
    const next = { ...state.habits[idx], ...patch };
    next.daysOfWeek =
      next.cadence === 'daily' ? normalizeDaysOfWeek(next.daysOfWeek ?? null) : null;
    if (next.daysOfWeek) next.weeklyGoalCount = next.daysOfWeek.length;
    state.habits[idx] = next;
    saveDemoHabitsState(state);
    return state.habits[idx];
  }

  const res = await apiRequest<{ habit: HabitRecord }>(`/${encodeURIComponent(habitId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.habit;
}

export async function deleteHabit(habitId: string): Promise<boolean> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoHabitsState();
    state.habits = state.habits.filter((h) => h.id !== habitId);
    state.logs = state.logs.filter((l) => l.habitId !== habitId);
    saveDemoHabitsState(state);
    return true;
  }

  const res = await apiRequest<{ deleted: boolean }>(`/${encodeURIComponent(habitId)}`, {
    method: 'DELETE',
  });
  return res.deleted;
}

export async function tickHabit(
  habitId: string,
  input: { logDate: string; completed: boolean; durationMinutes?: number | null; note?: string }
): Promise<{ log: HabitLogRecord; dayPct: number; dayTree: HabitTreeInfo }> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoHabitsState();
    const idx = state.logs.findIndex(
      (l) => l.habitId === habitId && l.logDate === input.logDate
    );
    const log: HabitLogRecord = {
      id: idx >= 0 ? state.logs[idx].id : `demo-log-${Date.now()}-${Math.random().toString(16).slice(2, 5)}`,
      habitId,
      logDate: input.logDate,
      completed: input.completed,
      durationMinutes:
        input.durationMinutes !== undefined
          ? input.durationMinutes
          : (idx >= 0 ? state.logs[idx].durationMinutes : null),
      note: input.note ?? (idx >= 0 ? state.logs[idx].note : ''),
      createdAt: idx >= 0 ? state.logs[idx].createdAt : new Date().toISOString(),
    };
    if (idx >= 0) state.logs[idx] = log;
    else state.logs.push(log);
    saveDemoHabitsState(state);

    const activeDaily = state.habits.filter((h) => h.cadence === 'daily' && !h.isArchived);
    const doneCount = activeDaily.filter((h) =>
      state.logs.some((l) => l.habitId === h.id && l.logDate === input.logDate && l.completed)
    ).length;
    const dayPct =
      activeDaily.length === 0 ? 0 : Math.round((doneCount / activeDaily.length) * 100);
    return { log, dayPct, dayTree: getHabitTreeStage(dayPct) };
  }

  return apiRequest(`/${encodeURIComponent(habitId)}/tick`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function saveMonthlyNotes(
  year: number,
  month: number,
  patch: Partial<Omit<MonthlyLearningRecord, 'id' | 'year' | 'month' | 'updatedAt'>>
): Promise<MonthlyLearningRecord> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoHabitsState();
    const key = `${year}-${month}`;
    const existing = state.learnings[key] ?? {
      id: `demo-learning-${key}`,
      year,
      month,
      learnings: [],
      habitReflection: '',
      moodReflection: '',
      reminders: [],
      updatedAt: new Date().toISOString(),
    };
    const updated: MonthlyLearningRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    state.learnings[key] = updated;
    saveDemoHabitsState(state);
    return updated;
  }

  const res = await apiRequest<{ monthlyLearning: MonthlyLearningRecord }>(
    `/monthly/${encodeURIComponent(year)}/${encodeURIComponent(month)}/notes`,
    {
      method: 'PUT',
      body: JSON.stringify(patch),
    }
  );
  return res.monthlyLearning;
}
