import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { addCalendarDays, getManilaDateString, getManilaWeekBounds } from '@chestlist/domain/dates';
import { computePlannedVsActual } from '@chestlist/domain/focus';
import { parseIcsCalendar } from '@chestlist/domain/ics';
import {
  DEFAULT_ACTIVITY_CATEGORIES,
  type ActivityCategory,
  type CategoryColor,
} from '@chestlist/domain/categories';
import {
  bucketTasksByPriority,
  buildWeeklyReviewSnapshot,
  categorizeSmartQueues,
  computeProjectProgress,
  detectUnaccomplishedWeekTasks,
  sortTimeBlocks,
} from '@chestlist/domain/planner';
import type {
  Routine,
  GroceryItem,
  MealSlot,
  MealWeekPayload,
  PlannedMeal,
  DailyPlan,
  ExternalCalendarEvent,
  FocusCategory,
  FocusSessionRecord,
  GoogleCalendarStatus,
  IcsPreviewEvent,
  PlannedVsActualReport,
  PlannerProject,
  PlannerTask,
  ReceiptScan,
  TaskPriority,
  TaskStatus,
  TimeBlock,
  UnaccomplishedDisposition,
  WeeklyReview,
} from '@chestlist/domain/types';

export interface ProjectWithProgress extends PlannerProject {
  progress: {
    totalTasks: number;
    doneTasks: number;
    remainingTasks: number;
    percent: number;
    daysLeft: number | null;
  };
}

export interface PlannerDashboardPayload {
  date: string;
  weekStart: string;
  weekEnd: string;
  isSunday: boolean;
  sundayResetCompleted: boolean;
  dailyPlan: DailyPlan;
  todayBlocks: TimeBlock[];
  weekBlocks: TimeBlock[];
  /** Planner activities around the viewed month (month view). */
  monthBlocks?: TimeBlock[];
  tasks: PlannerTask[];
  queues: ReturnType<typeof categorizeSmartQueues<PlannerTask>>;
  priorityBuckets: Record<TaskPriority, PlannerTask[]>;
  projects: ProjectWithProgress[];
  focusSessions: FocusSessionRecord[];
  plannedVsActual: PlannedVsActualReport;
  /** Connected Google Calendar (read-only, ADR-028). */
  googleCalendar?: GoogleCalendarStatus;
  /** Google events around the viewed month, split per day. */
  googleEvents?: ExternalCalendarEvent[];
}

export interface IcsImportPreviewPayload {
  preview: true;
  events: IcsPreviewEvent[];
  skippedCount: number;
  truncated: boolean;
  warnings: string[];
}

export interface IcsImportCommitPayload {
  preview: false;
  importedCount: number;
  skippedDuplicates: number;
  blocks: TimeBlock[];
  warnings: string[];
}

export interface SundayResetPayload {
  weekStart: string;
  resetDate: string;
  nextWeekStart: string;
  isSunday: boolean;
  completedTasks: PlannerTask[];
  unaccomplishedTasks: PlannerTask[];
  energySummary: {
    daysTracked: number;
    avgSleepMinutes: number | null;
    topMood: string | null;
  };
  existingReview: WeeklyReview | null;
  financeTimingNote: string;
}

const DEMO_PLANNER_KEY = 'chestlist_dev_demo_planner_v1';

interface DemoPlannerState {
  projects: PlannerProject[];
  tasks: PlannerTask[];
  dailyPlans: Record<string, DailyPlan>;
  timeBlocks: TimeBlock[];
  focusSessions?: FocusSessionRecord[];
  weeklyReviews: WeeklyReview[];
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

function emptyDailyPlan(planDate: string): DailyPlan {
  return {
    id: `draft-${planDate}`,
    planDate,
    affirmation: '',
    hydrationTarget: 8,
    hydrationCups: 0,
    dailyNotes: '',
    eodWin: '',
    eodGratitude: '',
    eodTomorrowPlan: '',
    topFocus: '',
    updatedAt: new Date().toISOString(),
  };
}

function loadDemoPlannerState(): DemoPlannerState {
  try {
    const raw = window.localStorage.getItem(DEMO_PLANNER_KEY);
    if (raw) return JSON.parse(raw) as DemoPlannerState;
  } catch {
    // ignore
  }
  const today = getManilaDateString();
  const yesterday = addCalendarDays(today, -1);
  const initial: DemoPlannerState = {
    projects: [
      {
        id: 'demo-proj-1',
        title: 'Midterm Study Sprint',
        lifeArea: 'career',
        color: '#B85D43',
        targetDate: addCalendarDays(today, 10),
        status: 'active',
        sortOrder: 0,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'demo-proj-2',
        title: 'Dorm Room Calm Reset',
        lifeArea: 'home',
        color: '#2C5E5A',
        targetDate: addCalendarDays(today, 5),
        status: 'active',
        sortOrder: 1,
        createdAt: new Date().toISOString(),
      },
    ],
    tasks: [
      {
        id: 'demo-task-1',
        projectId: 'demo-proj-1',
        title: 'Finish Chapter 4 lecture summary',
        category: 'School Activity',
        priority: 'very_high',
        status: 'in_progress',
        wasStartedBefore: true,
        isTopThree: true,
        scheduledDate: today,
        dueDate: today,
        estimatedMinutes: 45,
        completedAt: null,
        deferredFromWeek: null,
        sortOrder: 0,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'demo-task-2',
        projectId: 'demo-proj-2',
        title: 'Organize receipts & weekly allowance envelope',
        category: 'General',
        priority: 'high',
        status: 'not_started',
        wasStartedBefore: false,
        isTopThree: true,
        scheduledDate: today,
        dueDate: today,
        estimatedMinutes: 20,
        completedAt: null,
        deferredFromWeek: null,
        sortOrder: 1,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'demo-task-3',
        projectId: null,
        title: 'Reply to group project chat',
        category: 'School Activity',
        priority: 'medium',
        status: 'not_started',
        wasStartedBefore: false,
        isTopThree: false,
        scheduledDate: yesterday,
        dueDate: yesterday,
        estimatedMinutes: 15,
        completedAt: null,
        deferredFromWeek: null,
        sortOrder: 2,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'demo-task-4',
        projectId: null,
        title: 'Pick a new book for weekend reading',
        category: 'General',
        priority: 'low',
        status: 'not_started',
        wasStartedBefore: false,
        isTopThree: false,
        scheduledDate: null,
        dueDate: null,
        estimatedMinutes: 15,
        completedAt: null,
        deferredFromWeek: null,
        sortOrder: 3,
        createdAt: new Date().toISOString(),
      },
    ],
    dailyPlans: {
      [today]: {
        ...emptyDailyPlan(today),
        id: `demo-plan-${today}`,
        affirmation: 'Steady steps beat rushed perfection.',
        hydrationCups: 4,
        topFocus: 'Finish Chapter 4 notes calmly before dinner',
      },
    },
    timeBlocks: [
      {
        id: 'demo-block-1',
        planDate: today,
        taskId: 'demo-task-1',
        title: 'Deep Study · Chapter 4 Notes',
        lifeArea: 'career',
        priority: 'very_high',
        startMinute: 570,
        endMinute: 630,
        color: '#B85D43',
        source: 'manual',
        isCompleted: false,
      },
      {
        id: 'demo-block-2',
        planDate: today,
        taskId: 'demo-task-2',
        title: 'Budget & Allowance Check-in',
        lifeArea: 'finances',
        priority: 'high',
        startMinute: 840,
        endMinute: 870,
        color: '#2C5E5A',
        source: 'manual',
        isCompleted: false,
      },
    ],
    weeklyReviews: [],
  };
  saveDemoPlannerState(initial);
  return initial;
}

function saveDemoPlannerState(state: DemoPlannerState): void {
  try {
    window.localStorage.setItem(DEMO_PLANNER_KEY, JSON.stringify(state));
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
    throw new Error(payload.error?.message || 'Could not complete your Planner request.');
  }

  return payload.data;
}

export async function fetchPlannerDashboard(
  date: string = getManilaDateString()
): Promise<PlannerDashboardPayload> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    const { weekStart, weekEnd, isSunday } = getManilaWeekBounds(date);
    const weekBlocks = state.timeBlocks
      .filter((b) => b.planDate >= weekStart && b.planDate <= weekEnd)
      .sort((a, b) =>
        a.planDate !== b.planDate
          ? a.planDate.localeCompare(b.planDate)
          : a.startMinute - b.startMinute
      );
    const todayBlocks = sortTimeBlocks(weekBlocks.filter((b) => b.planDate === date));
    const monthPrefix = date.slice(0, 7);
    const monthBlocks = state.timeBlocks.filter((b) => b.planDate.startsWith(monthPrefix));
    const review = state.weeklyReviews.find((r) => r.weekStart === weekStart);
    const focusSessions = (state.focusSessions ?? []).filter((s) => s.sessionDate === date);
    const plannedVsActual = computePlannedVsActual(date, todayBlocks, focusSessions);

    return {
      date,
      weekStart,
      weekEnd,
      isSunday,
      sundayResetCompleted: review?.status === 'completed',
      dailyPlan: state.dailyPlans[date] ?? emptyDailyPlan(date),
      todayBlocks,
      weekBlocks,
      monthBlocks,
      tasks: state.tasks,
      queues: categorizeSmartQueues(state.tasks, date),
      priorityBuckets: bucketTasksByPriority(state.tasks),
      projects: state.projects.map((p) => ({
        ...p,
        progress: computeProjectProgress(p, state.tasks, date),
      })),
      focusSessions,
      plannedVsActual,
      googleCalendar: DEMO_GOOGLE_STATUS,
      googleEvents: [],
    };
  }

  return apiRequest<PlannerDashboardPayload>(`/planner/dashboard?date=${encodeURIComponent(date)}`);
}

export async function saveDailyPlan(
  date: string,
  patch: Partial<Omit<DailyPlan, 'id' | 'planDate' | 'updatedAt'>>
): Promise<DailyPlan> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    const existing = state.dailyPlans[date] ?? emptyDailyPlan(date);
    const updated: DailyPlan = {
      ...existing,
      ...patch,
      planDate: date,
      updatedAt: new Date().toISOString(),
    };
    state.dailyPlans[date] = updated;
    saveDemoPlannerState(state);
    return updated;
  }

  const res = await apiRequest<{ dailyPlan: DailyPlan }>(
    `/planner/daily/${encodeURIComponent(date)}`,
    {
      method: 'PUT',
      body: JSON.stringify(patch),
    }
  );
  return res.dailyPlan;
}

export async function createTimeBlock(input: Omit<TimeBlock, 'id'>): Promise<TimeBlock> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    const block: TimeBlock = { ...input, id: `demo-block-${Date.now()}` };
    state.timeBlocks.push(block);
    saveDemoPlannerState(state);
    return block;
  }

  const res = await apiRequest<{ timeBlock: TimeBlock }>('/planner/time-blocks', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.timeBlock;
}

export async function updateTimeBlock(
  id: string,
  patch: Partial<Omit<TimeBlock, 'id'>>
): Promise<TimeBlock> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    const idx = state.timeBlocks.findIndex((b) => b.id === id);
    if (idx < 0) throw new Error('Time block not found.');
    state.timeBlocks[idx] = { ...state.timeBlocks[idx], ...patch };
    saveDemoPlannerState(state);
    return state.timeBlocks[idx];
  }

  const res = await apiRequest<{ timeBlock: TimeBlock }>(
    `/planner/time-blocks/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  return res.timeBlock;
}

export async function deleteTimeBlock(id: string): Promise<boolean> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    state.timeBlocks = state.timeBlocks.filter((b) => b.id !== id);
    saveDemoPlannerState(state);
    return true;
  }

  const res = await apiRequest<{ deleted: boolean }>(
    `/planner/time-blocks/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
  return res.deleted;
}

export async function createPlannerTask(input: {
  title: string;
  projectId?: string | null;
  category?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  isTopThree?: boolean;
  scheduledDate?: string | null;
  dueDate?: string | null;
  estimatedMinutes?: number | null;
}): Promise<PlannerTask> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    const status = input.status ?? 'not_started';
    const task: PlannerTask = {
      id: `demo-task-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      projectId: input.projectId ?? null,
      title: input.title.trim(),
      category: input.category ?? 'General',
      priority: input.priority ?? 'medium',
      status,
      wasStartedBefore: status !== 'not_started',
      isTopThree: Boolean(input.isTopThree),
      scheduledDate: input.scheduledDate ?? null,
      dueDate: input.dueDate ?? null,
      estimatedMinutes: input.estimatedMinutes ?? null,
      completedAt: status === 'done' ? new Date().toISOString() : null,
      deferredFromWeek: null,
      sortOrder: state.tasks.length,
      createdAt: new Date().toISOString(),
    };
    state.tasks.unshift(task);
    saveDemoPlannerState(state);
    return task;
  }

  const res = await apiRequest<{ task: PlannerTask }>('/tasks', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.task;
}

export async function updatePlannerTask(
  id: string,
  patch: Partial<Omit<PlannerTask, 'id' | 'createdAt'>>
): Promise<PlannerTask> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    const idx = state.tasks.findIndex((t) => t.id === id);
    if (idx < 0) throw new Error('Task not found.');
    const nextPatch = { ...patch };
    if (patch.status === 'done') {
      nextPatch.completedAt = new Date().toISOString();
      nextPatch.wasStartedBefore = true;
    } else if (patch.status === 'in_progress') {
      nextPatch.completedAt = null;
      nextPatch.wasStartedBefore = true;
    } else if (patch.status === 'not_started') {
      nextPatch.completedAt = null;
    }
    state.tasks[idx] = { ...state.tasks[idx], ...nextPatch };
    saveDemoPlannerState(state);
    return state.tasks[idx];
  }

  const res = await apiRequest<{ task: PlannerTask }>(`/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.task;
}

export async function deletePlannerTask(id: string): Promise<boolean> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    state.tasks = state.tasks.filter((t) => t.id !== id);
    saveDemoPlannerState(state);
    return true;
  }

  const res = await apiRequest<{ deleted: boolean }>(`/tasks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return res.deleted;
}

export async function createPlannerProject(input: {
  title: string;
  lifeArea?: PlannerProject['lifeArea'];
  color?: string;
  targetDate?: string | null;
  goalId?: string | null;
}): Promise<PlannerProject> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    const project: PlannerProject = {
      id: `demo-proj-${Date.now()}`,
      title: input.title.trim(),
      lifeArea: input.lifeArea ?? 'growth',
      color: input.color ?? '#B85D43',
      targetDate: input.targetDate ?? null,
      status: 'active',
      sortOrder: state.projects.length,
      createdAt: new Date().toISOString(),
      goalId: input.goalId ?? null,
    };
    state.projects.push(project);
    saveDemoPlannerState(state);
    return project;
  }

  const res = await apiRequest<{ project: PlannerProject }>('/projects', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.project;
}

/** Links a project to the goal it serves, or unlinks it with null (ADR-063). */
export async function setPlannerProjectGoal(id: string, goalId: string | null): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    state.projects = state.projects.map((p) => (p.id === id ? { ...p, goalId } : p));
    saveDemoPlannerState(state);
    return;
  }

  await apiRequest<{ project: PlannerProject }>(`/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ goalId }),
  });
}

export async function deletePlannerProject(id: string): Promise<boolean> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    state.projects = state.projects.filter((p) => p.id !== id);
    saveDemoPlannerState(state);
    return true;
  }

  const res = await apiRequest<{ deleted: boolean }>(`/projects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return res.deleted;
}

export async function fetchSundayResetPreview(
  weekDate: string = getManilaDateString()
): Promise<SundayResetPayload> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    const { weekStart, weekEnd, isSunday } = getManilaWeekBounds(weekDate);
    const nextWeekStart = addCalendarDays(weekEnd, 1);
    const { completedInWeek, unaccomplishedInWeek } = detectUnaccomplishedWeekTasks(
      state.tasks,
      weekStart,
      weekEnd
    );
    return {
      weekStart,
      resetDate: weekEnd,
      nextWeekStart,
      isSunday,
      completedTasks: completedInWeek,
      unaccomplishedTasks: unaccomplishedInWeek,
      energySummary: {
        daysTracked: 1,
        avgSleepMinutes: 445,
        topMood: 'Calm',
      },
      existingReview: state.weeklyReviews.find((r) => r.weekStart === weekStart) ?? null,
      financeTimingNote:
        'Your weekly budget stays open through Sunday 11:59 PM Manila time — evening expenses still count toward this week.',
    };
  }

  return apiRequest<SundayResetPayload>(
    `/reviews/sunday-reset?week=${encodeURIComponent(weekDate)}`
  );
}

export async function completeSundayReset(input: {
  weekDate?: string;
  dispositions: Record<string, UnaccomplishedDisposition>;
  nextWeekFocus: string;
  reflectionNote: string;
  totalSpentCentavos: number;
  closingBalanceCentavos: number;
  habitCompletionPct?: number;
}): Promise<{ review: WeeklyReview; updatedTasksCount: number; nextWeekStart: string }> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    const refDate = input.weekDate || getManilaDateString();
    const { weekStart, weekEnd } = getManilaWeekBounds(refDate);
    const { completedInWeek, unaccomplishedInWeek } = detectUnaccomplishedWeekTasks(
      state.tasks,
      weekStart,
      weekEnd
    );
    const snapshot = buildWeeklyReviewSnapshot({
      referenceDate: refDate,
      completedCount: completedInWeek.length,
      unaccomplishedTasks: unaccomplishedInWeek,
      dispositions: input.dispositions,
    });

    let updatedTasksCount = 0;
    for (const item of snapshot.unaccomplishedItems) {
      const idx = state.tasks.findIndex((t) => t.id === item.taskId);
      if (idx < 0) continue;
      if (item.disposition === 'moved_next_week') {
        state.tasks[idx] = {
          ...state.tasks[idx],
          scheduledDate: snapshot.nextWeekStart,
          deferredFromWeek: snapshot.weekStart,
          isTopThree: false,
        };
        updatedTasksCount += 1;
      } else if (item.disposition === 'inbox') {
        state.tasks[idx] = {
          ...state.tasks[idx],
          scheduledDate: null,
          deferredFromWeek: snapshot.weekStart,
          isTopThree: false,
        };
        updatedTasksCount += 1;
      } else if (item.disposition === 'archived') {
        state.tasks.splice(idx, 1);
        updatedTasksCount += 1;
      }
    }

    const review: WeeklyReview = {
      id: `demo-review-${snapshot.weekStart}`,
      weekStart: snapshot.weekStart,
      resetDate: snapshot.resetDate,
      status: 'completed',
      tasksCompletedCount: snapshot.tasksCompletedCount,
      tasksUnaccomplishedCount: snapshot.tasksUnaccomplishedCount,
      unaccomplishedItems: snapshot.unaccomplishedItems,
      habitCompletionPct: input.habitCompletionPct ?? 0,
      avgSleepMinutes: 445,
      topMood: 'Calm',
      totalSpentCentavos: input.totalSpentCentavos,
      closingBalanceCentavos: input.closingBalanceCentavos,
      nextWeekFocus: input.nextWeekFocus.trim(),
      reflectionNote: input.reflectionNote.trim(),
      completedAt: new Date().toISOString(),
    };

    const existingIdx = state.weeklyReviews.findIndex((r) => r.weekStart === review.weekStart);
    if (existingIdx >= 0) state.weeklyReviews[existingIdx] = review;
    else state.weeklyReviews.unshift(review);
    saveDemoPlannerState(state);

    return { review, updatedTasksCount, nextWeekStart: snapshot.nextWeekStart };
  }

  return apiRequest('/reviews/sunday-reset/complete', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchWeeklyReviewHistory(): Promise<WeeklyReview[]> {
  if (await shouldUseDevDemoStore()) {
    return loadDemoPlannerState().weeklyReviews;
  }

  const res = await apiRequest<{ reviews: WeeklyReview[] }>('/reviews/weekly');
  return res.reviews;
}

export async function logFocusSession(input: {
  sessionDate: string;
  timeBlockId?: string | null;
  taskId?: string | null;
  label: string;
  category?: FocusCategory | null;
  durationSeconds: number;
  startedAt?: string;
  endedAt?: string;
}): Promise<{ session: FocusSessionRecord; report: PlannedVsActualReport }> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    const endedAt = input.endedAt || new Date().toISOString();
    const startedAt =
      input.startedAt ||
      new Date(new Date(endedAt).getTime() - input.durationSeconds * 1000).toISOString();
    const session: FocusSessionRecord = {
      id: `demo-focus-${Date.now()}`,
      sessionDate: input.sessionDate,
      timeBlockId: input.timeBlockId ?? null,
      taskId: input.taskId ?? null,
      label: input.label.trim() || 'Focus block',
      category: input.category ?? null,
      durationSeconds: Math.max(1, Math.round(input.durationSeconds)),
      startedAt,
      endedAt,
    };
    state.focusSessions = [session, ...(state.focusSessions ?? [])];
    saveDemoPlannerState(state);

    const todayBlocks = state.timeBlocks.filter((b) => b.planDate === input.sessionDate);
    const daySessions = state.focusSessions.filter((s) => s.sessionDate === input.sessionDate);
    return {
      session,
      report: computePlannedVsActual(input.sessionDate, todayBlocks, daySessions),
    };
  }

  return apiRequest<{ session: FocusSessionRecord; report: PlannedVsActualReport }>(
    '/planner/focus-sessions',
    {
      method: 'POST',
      body: JSON.stringify(input),
    }
  );
}

export async function deleteFocusSession(sessionId: string): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    state.focusSessions = (state.focusSessions ?? []).filter((s) => s.id !== sessionId);
    saveDemoPlannerState(state);
    return;
  }

  await apiRequest(`/planner/focus-sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export async function previewIcsImport(
  icsContent: string,
  referenceDate: string = getManilaDateString()
): Promise<IcsImportPreviewPayload> {
  if (await shouldUseDevDemoStore()) {
    const parsed = parseIcsCalendar(icsContent, referenceDate);
    return {
      preview: true,
      events: parsed.events,
      skippedCount: parsed.skippedCount,
      truncated: parsed.truncated,
      warnings: parsed.warnings,
    };
  }

  return apiRequest<IcsImportPreviewPayload>('/planner/import-ics', {
    method: 'POST',
    body: JSON.stringify({ icsContent, preview: true, referenceDate }),
  });
}

export async function commitIcsImport(input: {
  icsContent: string;
  referenceDate?: string;
  selectedUids?: string[];
  color?: string;
}): Promise<IcsImportCommitPayload> {
  const referenceDate = input.referenceDate || getManilaDateString();
  const color = input.color || '#2C5E5A';

  if (await shouldUseDevDemoStore()) {
    const state = loadDemoPlannerState();
    const parsed = parseIcsCalendar(input.icsContent, referenceDate);
    const selectedSet = input.selectedUids ? new Set(input.selectedUids) : null;
    const chosen = selectedSet
      ? parsed.events.filter((ev) => selectedSet.has(ev.externalIcsUid))
      : parsed.events;

    const existingKeys = new Set(
      state.timeBlocks
        .filter((b) => Boolean(b.externalIcsUid))
        .map((b) => `${b.planDate}::${b.externalIcsUid}`)
    );

    const created: TimeBlock[] = [];
    let skippedDuplicates = 0;

    for (const ev of chosen) {
      const key = `${ev.planDate}::${ev.externalIcsUid}`;
      if (existingKeys.has(key)) {
        skippedDuplicates += 1;
        continue;
      }
      existingKeys.add(key);
      const block: TimeBlock = {
        id: `demo-ics-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        planDate: ev.planDate,
        taskId: null,
        title: ev.title,
        lifeArea: 'career',
        priority: 'medium',
        startMinute: ev.startMinute,
        endMinute: ev.endMinute,
        color,
        source: 'ics_import',
        externalIcsUid: ev.externalIcsUid,
        isCompleted: false,
      };
      state.timeBlocks.push(block);
      created.push(block);
    }

    saveDemoPlannerState(state);
    return {
      preview: false,
      importedCount: created.length,
      skippedDuplicates,
      blocks: created,
      warnings: parsed.warnings,
    };
  }

  return apiRequest<IcsImportCommitPayload>('/planner/import-ics', {
    method: 'POST',
    body: JSON.stringify({
      icsContent: input.icsContent,
      preview: false,
      referenceDate,
      selectedUids: input.selectedUids,
      color,
    }),
  });
}

// ---------------------------------------------------------------------------------------------
// Google Calendar (read-only: Google sign-in ADR-029, or iCal link ADR-028)
// ---------------------------------------------------------------------------------------------

const DEMO_GOOGLE_STATUS: GoogleCalendarStatus = {
  connected: false,
  calendarName: null,
  lastSyncedAt: null,
  lastError: null,
  eventCount: 0,
};

const DEMO_GOOGLE_MESSAGE =
  'Google Calendar can be connected after signing in to your real account.';

export async function connectGoogleCalendar(url: string): Promise<GoogleCalendarStatus> {
  if (await shouldUseDevDemoStore()) throw new Error(DEMO_GOOGLE_MESSAGE);
  return apiRequest<GoogleCalendarStatus>('/planner/google-calendar', {
    method: 'PUT',
    body: JSON.stringify({ url }),
  });
}

/** Google sign-in page for the read-only Calendar API connection (ADR-029). */
export async function getGoogleCalendarAuthUrl(): Promise<string> {
  if (await shouldUseDevDemoStore()) throw new Error(DEMO_GOOGLE_MESSAGE);
  const res = await apiRequest<{ authUrl: string }>('/planner/google-calendar/auth-url');
  return res.authUrl;
}

export async function refreshGoogleCalendar(): Promise<GoogleCalendarStatus> {
  if (await shouldUseDevDemoStore()) throw new Error(DEMO_GOOGLE_MESSAGE);
  return apiRequest<GoogleCalendarStatus>('/planner/google-calendar/sync', { method: 'POST' });
}

export async function disconnectGoogleCalendar(): Promise<GoogleCalendarStatus> {
  if (await shouldUseDevDemoStore()) return DEMO_GOOGLE_STATUS;
  return apiRequest<GoogleCalendarStatus>('/planner/google-calendar', { method: 'DELETE' });
}

// ---------------------------------------------------------------------------------------------
// Shared activity categories (ADR-048)
// ---------------------------------------------------------------------------------------------

const DEMO_CATEGORIES_KEY = 'chestlist-demo-categories';

function demoCategories(): ActivityCategory[] {
  try {
    const raw = localStorage.getItem(DEMO_CATEGORIES_KEY);
    if (raw) return JSON.parse(raw) as ActivityCategory[];
  } catch {
    // storage unavailable: fall through to defaults
  }
  return DEFAULT_ACTIVITY_CATEGORIES.map((c, i) => ({
    id: `demo-cat-${i}`,
    ...c,
    sortOrder: i,
    isArchived: false,
  }));
}

function saveDemoCategories(list: ActivityCategory[]) {
  try {
    localStorage.setItem(DEMO_CATEGORIES_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export async function fetchActivityCategories(): Promise<ActivityCategory[]> {
  if (await shouldUseDevDemoStore()) return demoCategories();
  const res = await apiRequest<{ categories: ActivityCategory[] }>('/planner/categories');
  return res.categories;
}

export async function createActivityCategory(input: {
  name: string;
  color?: CategoryColor;
  lifeArea?: ActivityCategory['lifeArea'];
}): Promise<ActivityCategory> {
  if (await shouldUseDevDemoStore()) {
    const list = demoCategories();
    if (list.some((c) => c.name.toLowerCase() === input.name.trim().toLowerCase())) {
      throw new Error('You already have a category with that name.');
    }
    const row: ActivityCategory = {
      id: `demo-cat-${Date.now()}`,
      name: input.name.trim(),
      color: input.color ?? 'stone',
      lifeArea: input.lifeArea ?? null,
      sortOrder: list.length,
      isArchived: false,
    };
    saveDemoCategories([...list, row]);
    return row;
  }
  const res = await apiRequest<{ category: ActivityCategory }>('/planner/categories', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.category;
}

export async function updateActivityCategory(
  id: string,
  patch: Partial<Pick<ActivityCategory, 'name' | 'color' | 'lifeArea' | 'isArchived' | 'sortOrder'>>
): Promise<ActivityCategory> {
  if (await shouldUseDevDemoStore()) {
    const list = demoCategories().map((c) => (c.id === id ? { ...c, ...patch } : c));
    saveDemoCategories(list);
    return list.find((c) => c.id === id)!;
  }
  const res = await apiRequest<{ category: ActivityCategory }>(`/planner/categories/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.category;
}

// ---------------------------------------------------------------------------------------------
// Planner routines (ADR-056)
// ---------------------------------------------------------------------------------------------

interface DemoRoutineState {
  routines: Array<{ id: string; name: string; icon: string; sortOrder: number }>;
  items: Array<{ id: string; routineId: string; title: string; sortOrder: number }>;
  checks: string[]; // "itemId:date"
}
const DEMO_ROUTINES_KEY = 'chestlist-demo-routines';

function demoRoutines(): DemoRoutineState {
  try {
    const raw = localStorage.getItem(DEMO_ROUTINES_KEY);
    if (raw) return JSON.parse(raw) as DemoRoutineState;
  } catch {
    // storage unavailable
  }
  return {
    routines: [
      { id: 'demo-r-am', name: 'Morning routine', icon: 'sun', sortOrder: 0 },
      { id: 'demo-r-pm', name: 'Night routine', icon: 'moon', sortOrder: 1 },
    ],
    items: [],
    checks: [],
  };
}
function saveDemoRoutines(s: DemoRoutineState) {
  try {
    localStorage.setItem(DEMO_ROUTINES_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}
function demoList(s: DemoRoutineState, date: string): Routine[] {
  return [...s.routines]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((r) => ({
      ...r,
      items: s.items
        .filter((i) => i.routineId === r.id)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((i) => ({
          id: i.id,
          title: i.title,
          sortOrder: i.sortOrder,
          done: s.checks.includes(`${i.id}:${date}`),
        })),
    }));
}

export async function fetchRoutines(date: string): Promise<Routine[]> {
  if (await shouldUseDevDemoStore()) return demoList(demoRoutines(), date);
  const res = await apiRequest<{ routines: Routine[] }>(
    `/planner/routines?date=${encodeURIComponent(date)}`
  );
  return res.routines;
}

export async function createRoutine(name: string, icon: string): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const s = demoRoutines();
    s.routines.push({ id: `demo-r-${Date.now()}`, name, icon, sortOrder: s.routines.length });
    saveDemoRoutines(s);
    return;
  }
  await apiRequest('/planner/routines', { method: 'POST', body: JSON.stringify({ name, icon }) });
}

export async function updateRoutine(
  id: string,
  patch: { name?: string; icon?: string }
): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const s = demoRoutines();
    const r = s.routines.find((x) => x.id === id);
    if (r) Object.assign(r, patch);
    saveDemoRoutines(s);
    return;
  }
  await apiRequest(`/planner/routines/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function deleteRoutine(id: string): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const s = demoRoutines();
    s.routines = s.routines.filter((r) => r.id !== id);
    s.items = s.items.filter((i) => i.routineId !== id);
    saveDemoRoutines(s);
    return;
  }
  await apiRequest(`/planner/routines/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function addRoutineItem(routineId: string, title: string): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const s = demoRoutines();
    s.items.push({
      id: `demo-ri-${Date.now()}`,
      routineId,
      title,
      sortOrder: s.items.filter((i) => i.routineId === routineId).length,
    });
    saveDemoRoutines(s);
    return;
  }
  await apiRequest(`/planner/routines/${encodeURIComponent(routineId)}/items`, {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
}

export async function deleteRoutineItem(itemId: string): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const s = demoRoutines();
    s.items = s.items.filter((i) => i.id !== itemId);
    saveDemoRoutines(s);
    return;
  }
  await apiRequest(`/planner/routine-items/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
}

export async function setRoutineItemDone(
  itemId: string,
  date: string,
  done: boolean
): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const s = demoRoutines();
    const key = `${itemId}:${date}`;
    s.checks = done ? [...new Set([...s.checks, key])] : s.checks.filter((c) => c !== key);
    saveDemoRoutines(s);
    return;
  }
  await apiRequest(`/planner/routine-items/${encodeURIComponent(itemId)}/check`, {
    method: 'PUT',
    body: JSON.stringify({ date, done }),
  });
}

// ---------------------------------------------------------------------------
// Meals and groceries (ADR-063)
// ---------------------------------------------------------------------------
const DEMO_MEALS_KEY = 'chestlist_dev_demo_meals_v1';

interface DemoMealsState {
  meals: PlannedMeal[];
  groceries: GroceryItem[];
}

function demoMeals(): DemoMealsState {
  try {
    const raw = localStorage.getItem(DEMO_MEALS_KEY);
    if (raw) return JSON.parse(raw) as DemoMealsState;
  } catch {
    /* fall through to empty */
  }
  return { meals: [], groceries: [] };
}

function saveDemoMeals(s: DemoMealsState): void {
  localStorage.setItem(DEMO_MEALS_KEY, JSON.stringify(s));
}

export async function fetchMealWeek(date: string): Promise<MealWeekPayload> {
  if (await shouldUseDevDemoStore()) {
    const { weekStart, weekEnd } = getManilaWeekBounds(date);
    const s = demoMeals();
    return {
      weekStart,
      meals: s.meals.filter((m) => m.date >= weekStart && m.date <= weekEnd),
      groceries: s.groceries,
    };
  }
  return apiRequest<MealWeekPayload>(`/planner/meals?date=${encodeURIComponent(date)}`);
}

export async function saveMealPlan(date: string, slot: MealSlot, title: string): Promise<void> {
  const clean = title.trim();
  if (await shouldUseDevDemoStore()) {
    const s = demoMeals();
    s.meals = s.meals.filter((m) => !(m.date === date && m.slot === slot));
    if (clean) s.meals.push({ id: `demo-meal-${Date.now()}`, date, slot, title: clean });
    saveDemoMeals(s);
    return;
  }
  await apiRequest('/planner/meals', {
    method: 'PUT',
    body: JSON.stringify({ date, slot, title: clean }),
  });
}

export async function addGroceryItem(name: string, priceCentavos: number): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const s = demoMeals();
    s.groceries.push({
      id: `demo-g-${Date.now()}`,
      name,
      priceCentavos,
      bought: false,
      sortOrder: s.groceries.length,
    });
    saveDemoMeals(s);
    return;
  }
  await apiRequest('/planner/groceries', {
    method: 'POST',
    body: JSON.stringify({ name, priceCentavos }),
  });
}

export async function updateGroceryItem(
  id: string,
  patch: { name?: string; priceCentavos?: number; bought?: boolean }
): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const s = demoMeals();
    const g = s.groceries.find((x) => x.id === id);
    if (g) Object.assign(g, patch);
    saveDemoMeals(s);
    return;
  }
  await apiRequest(`/planner/groceries/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function deleteGroceryItem(id: string): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const s = demoMeals();
    s.groceries = s.groceries.filter((x) => x.id !== id);
    saveDemoMeals(s);
    return;
  }
  await apiRequest(`/planner/groceries/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function clearBoughtGroceries(): Promise<void> {
  if (await shouldUseDevDemoStore()) {
    const s = demoMeals();
    s.groceries = s.groceries.filter((x) => !x.bought);
    saveDemoMeals(s);
    return;
  }
  await apiRequest('/planner/groceries/clear-bought', { method: 'POST' });
}

/**
 * Reads a receipt photo into items and prices (ADR-063). The photo is read on the server in
 * memory and never stored; nothing is logged until she checks the list and taps Log.
 */
export async function scanGroceryReceipt(imageDataUrl: string): Promise<ReceiptScan> {
  if (await shouldUseDevDemoStore()) {
    return {
      store: 'Sample grocery',
      date: null,
      items: [
        { name: 'Eggs, 1 tray', priceCentavos: 23500 },
        { name: 'Rice 5kg', priceCentavos: 29000 },
        { name: 'Bear Brand 300g', priceCentavos: 8900 },
      ],
      totalCentavos: 61400,
    };
  }

  const res = await apiRequest<{ scan: ReceiptScan }>('/planner/groceries/scan-receipt', {
    method: 'POST',
    body: JSON.stringify({ imageBase64: imageDataUrl }),
  });
  return res.scan;
}
