import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  computeGoalProgress,
  computeSixAreaGoalSummary,
  computeYearGoalDonut,
  type LifeAreaGoalSummary,
  type YearGoalDonut,
} from '@chestlist/domain/goals';
import type {
  CompassDimension,
  GoalStatus,
  LifeArea,
  LifeCompassItem,
  LifeGoal,
  LifeSubgoal,
  VisionBoardYear,
} from '@chestlist/domain/types';

export interface CompassGoalsPayload {
  year: number;
  goals: LifeGoal[];
  compassItems: LifeCompassItem[];
  visionYear: VisionBoardYear;
  sixAreaSummary: LifeAreaGoalSummary[];
  yearDonut: YearGoalDonut;
}

const DEMO_COMPASS_KEY = 'chestlist_dev_demo_compass_v1';

interface DemoCompassState {
  goals: LifeGoal[];
  compassItems: LifeCompassItem[];
  visionYears: Record<number, VisionBoardYear>;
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

function createInitialDemoCompass(): DemoCompassState {
  const year = Number(getManilaDateString().slice(0, 4));
  const now = new Date().toISOString();

  return {
    visionYears: {
      [year]: {
        id: `demo-vision-${year}`,
        year,
        wordOfYear: 'Steadiness',
        yearlyFocus: 'Build gentle daily systems for money, study, and rest without burning out.',
        bigVision: [
          'Graduate the semester with calm preparation and strong grades',
          'Grow my emergency Alkansya steadily every week',
        ],
        nonNegotiables: [
          '7–8 hours of sleep whenever possible',
          'Sunday Reset every week with zero guilt',
        ],
        gratitudeIntentions: ['Celebrate small consistent wins every Friday night'],
        updatedAt: now,
      },
    },
    goals: [
      {
        id: 'demo-goal-1',
        title: 'Build ₱10,000 Emergency Alkansya',
        lifeArea: 'finances',
        year,
        month: null,
        status: 'in_progress',
        targetDate: `${year}-12-31`,
        createdAt: now,
        subgoals: [
          {
            id: 'demo-sg-1',
            goalId: 'demo-goal-1',
            title: 'Save first ₱2,500 milestone',
            completed: true,
            sortOrder: 0,
            createdAt: now,
          },
          {
            id: 'demo-sg-2',
            goalId: 'demo-goal-1',
            title: 'Reach ₱5,000 halfway mark',
            completed: true,
            sortOrder: 1,
            createdAt: now,
          },
          {
            id: 'demo-sg-3',
            goalId: 'demo-goal-1',
            title: 'Reach ₱10,000 target',
            completed: false,
            sortOrder: 2,
            createdAt: now,
          },
        ],
      },
      {
        id: 'demo-goal-2',
        title: 'Stay ahead on semester coursework',
        lifeArea: 'career',
        year,
        month: Number(getManilaDateString().slice(5, 7)),
        status: 'in_progress',
        targetDate: `${year}-12-20`,
        createdAt: now,
        subgoals: [
          {
            id: 'demo-sg-4',
            goalId: 'demo-goal-2',
            title: 'Organize lecture notes by week',
            completed: true,
            sortOrder: 0,
            createdAt: now,
          },
          {
            id: 'demo-sg-5',
            goalId: 'demo-goal-2',
            title: 'Complete midterm reviewer 3 days early',
            completed: false,
            sortOrder: 1,
            createdAt: now,
          },
        ],
      },
      {
        id: 'demo-goal-3',
        title: 'Keep a 7h+ sleep rhythm on school nights',
        lifeArea: 'health',
        year,
        month: null,
        status: 'achieved',
        targetDate: null,
        createdAt: now,
        subgoals: [],
      },
    ],
    compassItems: [
      {
        id: 'demo-comp-1',
        lifeArea: 'finances',
        dimension: 'current_reality',
        title: 'Tracking weekly allowance cleanly',
        description: 'Most daily spend is logged, occasional impulse snacks on busy days.',
        icon: 'compass',
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'demo-comp-2',
        lifeArea: 'finances',
        dimension: 'ideal_vision',
        title: 'Calm savings buffer & zero late dues',
        description: 'Every peso has a gentle job and debts stay paid ahead of time.',
        icon: 'compass',
        sortOrder: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'demo-comp-3',
        lifeArea: 'health',
        dimension: 'non_negotiable',
        title: 'Honor low-energy days without guilt',
        description: 'Switch to 30% or Rest mode when sleep is short or cycle energy dips.',
        icon: 'compass',
        sortOrder: 2,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'demo-comp-4',
        lifeArea: 'career',
        dimension: 'opportunity',
        title: 'Batch study notes every Friday afternoon',
        description: 'Keeps weekends free for rest and close friends.',
        icon: 'compass',
        sortOrder: 3,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

function loadDemoCompassState(): DemoCompassState {
  try {
    const raw = window.localStorage.getItem(DEMO_COMPASS_KEY);
    if (raw) return JSON.parse(raw) as DemoCompassState;
  } catch {
    // ignore
  }
  const initial = createInitialDemoCompass();
  saveDemoCompassState(initial);
  return initial;
}

function saveDemoCompassState(state: DemoCompassState): void {
  try {
    window.localStorage.setItem(DEMO_COMPASS_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`/api/v1${path}`, {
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
    throw new Error(payload.error?.message || 'Could not complete your Goals & Compass request.');
  }

  return payload.data;
}

export async function fetchCompassAndGoals(year: number): Promise<CompassGoalsPayload> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoCompassState();
    const goals = state.goals.filter((g) => g.year === year);
    const allSubgoals = goals.flatMap((g) => g.subgoals);
    const visionYear = state.visionYears[year] ?? {
      id: `demo-vision-${year}`,
      year,
      wordOfYear: '',
      yearlyFocus: '',
      bigVision: [],
      nonNegotiables: [],
      gratitudeIntentions: [],
      updatedAt: new Date().toISOString(),
    };
    return {
      year,
      goals,
      compassItems: state.compassItems,
      visionYear,
      sixAreaSummary: computeSixAreaGoalSummary(goals, allSubgoals),
      yearDonut: computeYearGoalDonut(goals),
    };
  }

  return apiRequest<CompassGoalsPayload>(`/compass/goals?year=${encodeURIComponent(year)}`);
}

export async function saveVisionYear(
  year: number,
  patch: Partial<Omit<VisionBoardYear, 'id' | 'year' | 'updatedAt'>>
): Promise<VisionBoardYear> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoCompassState();
    const existing = state.visionYears[year] ?? {
      id: `demo-vision-${year}`,
      year,
      wordOfYear: '',
      yearlyFocus: '',
      bigVision: [],
      nonNegotiables: [],
      gratitudeIntentions: [],
      updatedAt: new Date().toISOString(),
    };
    const updated: VisionBoardYear = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    state.visionYears[year] = updated;
    saveDemoCompassState(state);
    return updated;
  }

  const res = await apiRequest<{ visionYear: VisionBoardYear }>(
    `/vision/${encodeURIComponent(year)}`,
    { method: 'PUT', body: JSON.stringify(patch) }
  );
  return res.visionYear;
}

export async function createLifeGoal(input: {
  title: string;
  lifeArea: LifeArea;
  year: number;
  month?: number | null;
  status?: GoalStatus;
  targetDate?: string | null;
}): Promise<LifeGoal> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoCompassState();
    const goal: LifeGoal = {
      id: `demo-goal-${Date.now()}`,
      title: input.title.trim(),
      lifeArea: input.lifeArea,
      year: input.year,
      month: input.month ?? null,
      status: input.status ?? 'not_started',
      targetDate: input.targetDate ?? null,
      createdAt: new Date().toISOString(),
      subgoals: [],
    };
    state.goals.unshift(goal);
    saveDemoCompassState(state);
    return goal;
  }

  const res = await apiRequest<{ goal: LifeGoal }>('/compass/goals', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.goal;
}

export async function updateLifeGoal(
  goalId: string,
  patch: Partial<Pick<LifeGoal, 'title' | 'lifeArea' | 'status' | 'month' | 'targetDate'>>
): Promise<LifeGoal> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoCompassState();
    const idx = state.goals.findIndex((g) => g.id === goalId);
    if (idx < 0) throw new Error('Goal not found.');
    state.goals[idx] = { ...state.goals[idx], ...patch };
    saveDemoCompassState(state);
    return state.goals[idx];
  }

  const res = await apiRequest<{ goal: LifeGoal }>(`/compass/goals/${encodeURIComponent(goalId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.goal;
}

export async function deleteLifeGoal(goalId: string): Promise<boolean> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoCompassState();
    state.goals = state.goals.filter((g) => g.id !== goalId);
    saveDemoCompassState(state);
    return true;
  }

  const res = await apiRequest<{ deleted: boolean }>(
    `/compass/goals/${encodeURIComponent(goalId)}`,
    { method: 'DELETE' }
  );
  return res.deleted;
}

export async function createLifeSubgoal(goalId: string, title: string): Promise<LifeSubgoal> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoCompassState();
    const goal = state.goals.find((g) => g.id === goalId);
    if (!goal) throw new Error('Goal not found.');
    const sub: LifeSubgoal = {
      id: `demo-sg-${Date.now()}`,
      goalId,
      title: title.trim(),
      completed: false,
      sortOrder: goal.subgoals.length,
      createdAt: new Date().toISOString(),
    };
    goal.subgoals.push(sub);
    saveDemoCompassState(state);
    return sub;
  }

  const res = await apiRequest<{ subgoal: LifeSubgoal }>(
    `/compass/goals/${encodeURIComponent(goalId)}/subgoals`,
    { method: 'POST', body: JSON.stringify({ title }) }
  );
  return res.subgoal;
}

export async function toggleLifeSubgoal(
  subgoalId: string,
  completed: boolean
): Promise<LifeSubgoal> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoCompassState();
    for (const goal of state.goals) {
      const idx = goal.subgoals.findIndex((s) => s.id === subgoalId);
      if (idx >= 0) {
        goal.subgoals[idx] = { ...goal.subgoals[idx], completed };
        const { suggestedStatus } = computeGoalProgress(goal, goal.subgoals);
        goal.status = suggestedStatus;
        saveDemoCompassState(state);
        return goal.subgoals[idx];
      }
    }
    throw new Error('Sub-goal not found.');
  }

  const res = await apiRequest<{ subgoal: LifeSubgoal }>(
    `/compass/subgoals/${encodeURIComponent(subgoalId)}`,
    { method: 'PATCH', body: JSON.stringify({ completed }) }
  );
  return res.subgoal;
}

export async function deleteLifeSubgoal(subgoalId: string): Promise<boolean> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoCompassState();
    for (const goal of state.goals) {
      goal.subgoals = goal.subgoals.filter((s) => s.id !== subgoalId);
    }
    saveDemoCompassState(state);
    return true;
  }

  const res = await apiRequest<{ deleted: boolean }>(
    `/compass/subgoals/${encodeURIComponent(subgoalId)}`,
    { method: 'DELETE' }
  );
  return res.deleted;
}

export async function createCompassItem(input: {
  lifeArea: LifeArea;
  dimension: CompassDimension;
  title: string;
  description?: string;
}): Promise<LifeCompassItem> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoCompassState();
    const now = new Date().toISOString();
    const item: LifeCompassItem = {
      id: `demo-comp-${Date.now()}`,
      lifeArea: input.lifeArea,
      dimension: input.dimension,
      title: input.title.trim(),
      description: input.description?.trim() || '',
      icon: 'compass',
      sortOrder: state.compassItems.length,
      createdAt: now,
      updatedAt: now,
    };
    state.compassItems.unshift(item);
    saveDemoCompassState(state);
    return item;
  }

  const res = await apiRequest<{ item: LifeCompassItem }>('/compass/items', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.item;
}

export async function deleteCompassItem(itemId: string): Promise<boolean> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoCompassState();
    state.compassItems = state.compassItems.filter((i) => i.id !== itemId);
    saveDemoCompassState(state);
    return true;
  }

  const res = await apiRequest<{ deleted: boolean }>(
    `/compass/items/${encodeURIComponent(itemId)}`,
    { method: 'DELETE' }
  );
  return res.deleted;
}

const emptyDemoVision = (year: number): VisionBoardYear => ({
  id: `demo-vision-${year}`,
  year,
  wordOfYear: '',
  yearlyFocus: '',
  bigVision: [],
  nonNegotiables: [],
  gratitudeIntentions: [],
  boardPhotoUrl: null,
  updatedAt: new Date().toISOString(),
});

/** The year's vision board (word of the year, focus, and the corkboard photo link). */
export async function fetchVisionYear(year: number): Promise<VisionBoardYear> {
  if (await shouldUseDevDemoStore()) {
    return loadDemoCompassState().visionYears[year] ?? emptyDemoVision(year);
  }
  const res = await apiRequest<{ visionYear: VisionBoardYear }>(
    `/vision/${encodeURIComponent(year)}`
  );
  return res.visionYear;
}

/**
 * Uploads a new corkboard photo (ADR-051): asks for a private upload link, sends the
 * already-compressed WebP straight to private storage, then points the year at it.
 */
export async function uploadVisionPhoto(
  year: number,
  photo: { blob: Blob; dataUrl: string; width: number; height: number; byteSize: number }
): Promise<VisionBoardYear> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoCompassState();
    const updated: VisionBoardYear = {
      ...(state.visionYears[year] ?? emptyDemoVision(year)),
      boardPhotoUrl: photo.dataUrl,
      updatedAt: new Date().toISOString(),
    };
    state.visionYears[year] = updated;
    saveDemoCompassState(state);
    return updated;
  }

  const grant = await apiRequest<{
    storageKey: string;
    mode: 'signed_url' | 'direct';
    uploadUrl: string | null;
  }>(`/vision/${encodeURIComponent(year)}/photo/upload-url`, {
    method: 'POST',
    body: JSON.stringify({
      mimeType: 'image/webp',
      byteSize: photo.byteSize,
      width: photo.width,
      height: photo.height,
    }),
  });

  if (grant.mode === 'signed_url' && grant.uploadUrl) {
    const put = await fetch(grant.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/webp' },
      body: photo.blob,
    });
    if (!put.ok)
      throw new Error('Could not upload your photo. Check your connection and try again.');
  }

  const res = await apiRequest<{ visionYear: VisionBoardYear }>(
    `/vision/${encodeURIComponent(year)}/photo`,
    {
      method: 'PUT',
      body: JSON.stringify({
        storageKey: grant.storageKey,
        ...(grant.mode === 'direct' ? { imageBase64: photo.dataUrl } : {}),
      }),
    }
  );
  return res.visionYear;
}
