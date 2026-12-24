import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import {
  buildCycleCalendarMap,
  clampCycleLength,
  clampPeriodLength,
  computeCycleStatus,
  CYCLE_NON_MEDICAL_DISCLAIMER,
  type CycleCalendarDayInfo,
  type CyclePhaseStatus,
} from '@chestlist/domain/cycle';
import {
  buildDeterministicDayPlan,
  classifySleepQuality,
  computeDailyFocusCapacityMinutes,
  computePersonalPatternStats,
  type DayPlanProposal,
  type PersonalPatternStats,
  type SleepQualityGuide,
} from '@chestlist/domain/energy';
import {
  clampDailyStepGoal,
  computeFitnessStreak,
  DEFAULT_DAILY_STEP_GOAL,
  nextWalkStreakMilestone,
} from '@chestlist/domain/fitness';
import { HUAWEI_MIN_SCOPES, parseHuaweiImport } from '@chestlist/domain/huawei';
import {
  movementRings,
  movementYearTotals,
  type HuaweiMovementDay,
  type MovementRing,
  type MovementYearTotals,
} from '@chestlist/domain/huaweiMovement';
import { demoCheckinMoodsByDate } from './checkins';
import type {
  AiPatternReport,
  CycleLog,
  CycleSettings,
  DailyEnergyLog,
  FitnessActivity,
  FitnessDashboard,
  HuaweiIntegrationStatus,
  HuaweiSleepProposal,
  PlannerTask,
} from '@chestlist/domain/types';

export interface EnergyCycleDashboardPayload {
  date: string;
  dailyLog: DailyEnergyLog | null;
  sleepQuality: SleepQualityGuide;
  recommendedCapacityMinutes: number;
  cycleSettings: CycleSettings;
  cycleStatus: CyclePhaseStatus;
  cycleLogs: CycleLog[];
  cycleCalendar: CycleCalendarDayInfo[];
  recentLogs: DailyEnergyLog[];
  patternStats: PersonalPatternStats;
  /** Mood labels ticked in this day's night check-in (the only place to log mood). */
  todayCheckinMoods?: string[];
  /** Check-in mood labels by date for the last 30 days (ADR-057). */
  moodsByDate?: Record<string, string[]>;
  latestDayPlan: DayPlanProposal | null;
  latestPatternReport: AiPatternReport | null;
  /** Null when the fitness section could not load; the rest of the dashboard still works. */
  fitness: FitnessDashboard | null;
  disclaimer: string;
}

export interface HuaweiImportResponse {
  importedCount: number;
  activitiesImported: number;
  latestDate: string | null;
  earliestDate: string | null;
  dates: string[];
}

const DEMO_STORAGE_KEY = 'chestlist_dev_demo_energy_cycle_v1';

interface DemoEnergyState {
  logs: Record<string, DailyEnergyLog>;
  cycleSettings: CycleSettings;
  cycleLogs: CycleLog[];
  latestDayPlan: DayPlanProposal | null;
  latestPatternReport: AiPatternReport | null;
  fitnessActivities?: FitnessActivity[];
  dailyStepGoal?: number;
}

function buildDemoFitness(state: DemoEnergyState): FitnessDashboard {
  const settings = { dailyStepGoal: state.dailyStepGoal ?? DEFAULT_DAILY_STEP_GOAL };
  const activities = [...(state.fitnessActivities ?? [])].sort((a, b) =>
    a.startAt < b.startAt ? 1 : -1
  );
  const streak = computeFitnessStreak({
    today: getManilaDateString(),
    goalSteps: settings.dailyStepGoal,
    days: Object.values(state.logs).map((l) => ({ date: l.logDate, steps: l.steps })),
    activityDates: activities.map((a) => a.activityDate),
  });
  return {
    settings,
    streak,
    recentActivities: activities.slice(0, 5),
    nextMilestone: nextWalkStreakMilestone(streak.currentStreak),
    newRewards: [],
  };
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

function loadDemoState(): DemoEnergyState {
  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as DemoEnergyState;
  } catch {
    // ignore storage errors in dev demo
  }
  const today = getManilaDateString();
  const initial: DemoEnergyState = {
    logs: {
      [today]: {
        id: 'demo-energy-today',
        logDate: today,
        sleepMinutes: 445,
        bedtime: '23:15',
        wakeTime: '06:40',
        sleepScore: 81,
        sleepStages: { deepMin: 112, lightMin: 238, remMin: 95, awakeMin: 14 },
        restingHr: 64,
        stressScore: 34,
        steps: 6420,
        energyLevel: '50',
        recommendedCapacityMinutes: 180,
        mood: 'Calm',
        weather: 'Partly Cloudy',
        moodReflection: 'Steady morning energy — ready for focused school blocks.',
        source: 'manual',
        updatedAt: new Date().toISOString(),
      },
    },
    cycleSettings: {
      trackingEnabled: false,
      avgCycleLength: 28,
      avgPeriodLength: 5,
      consentAcceptedAt: null,
    },
    cycleLogs: [],
    latestDayPlan: null,
    latestPatternReport: null,
  };
  saveDemoState(initial);
  return initial;
}

function saveDemoState(state: DemoEnergyState): void {
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`/api/v1/energy-cycle${path}`, {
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
    throw new Error(payload.error?.message || 'Could not complete your Energy & Cycle request.');
  }

  return payload.data;
}

export async function fetchEnergyCycleDashboard(
  date: string = getManilaDateString()
): Promise<EnergyCycleDashboardPayload> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    const dailyLog = state.logs[date] ?? null;
    const [yearStr, monthStr] = date.split('-');
    const fromDate = addCalendarDays(date, -29);
    const recentLogs = Object.values(state.logs)
      .filter((l) => l.logDate >= fromDate && l.logDate <= date)
      .sort((a, b) => (a.logDate < b.logDate ? 1 : -1));
    const demoMoods = demoCheckinMoodsByDate(fromDate, date);
    const cycleStatus = computeCycleStatus(date, state.cycleSettings, state.cycleLogs);
    const cycleCalendar = buildCycleCalendarMap(
      Number(yearStr),
      Number(monthStr),
      state.cycleSettings,
      state.cycleLogs
    );
    return {
      date,
      dailyLog,
      sleepQuality: classifySleepQuality(dailyLog?.sleepMinutes),
      recommendedCapacityMinutes: computeDailyFocusCapacityMinutes({
        energyLevel: dailyLog?.energyLevel,
        sleepMinutes: dailyLog?.sleepMinutes,
        cyclePhase: cycleStatus.phase,
      }),
      cycleSettings: state.cycleSettings,
      cycleStatus,
      cycleLogs: state.cycleLogs,
      cycleCalendar,
      recentLogs,
      patternStats: computePersonalPatternStats(recentLogs, demoMoods),
      todayCheckinMoods: demoMoods[date] ?? [],
      moodsByDate: demoMoods,
      latestDayPlan: state.latestDayPlan,
      latestPatternReport: state.latestPatternReport,
      fitness: buildDemoFitness(state),
      disclaimer: CYCLE_NON_MEDICAL_DISCLAIMER,
    };
  }

  return apiRequest<EnergyCycleDashboardPayload>(`/dashboard?date=${encodeURIComponent(date)}`);
}

export async function saveDailyEnergyLog(
  date: string,
  patch: Partial<Omit<DailyEnergyLog, 'id' | 'logDate' | 'updatedAt'>>
): Promise<{
  dailyLog: DailyEnergyLog;
  sleepQuality: SleepQualityGuide;
  recommendedCapacityMinutes: number;
}> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    const existing = state.logs[date];
    const cycleStatus = computeCycleStatus(date, state.cycleSettings, state.cycleLogs);
    const nextSleep =
      patch.sleepMinutes !== undefined ? patch.sleepMinutes : (existing?.sleepMinutes ?? null);
    const nextEnergy =
      patch.energyLevel !== undefined ? patch.energyLevel : (existing?.energyLevel ?? null);
    const recommendedCapacityMinutes = computeDailyFocusCapacityMinutes({
      energyLevel: nextEnergy,
      sleepMinutes: nextSleep,
      cyclePhase: cycleStatus.phase,
    });
    const dailyLog: DailyEnergyLog = {
      id: existing?.id ?? `demo-energy-${date}`,
      logDate: date,
      sleepMinutes: nextSleep,
      bedtime: patch.bedtime !== undefined ? patch.bedtime : (existing?.bedtime ?? null),
      wakeTime: patch.wakeTime !== undefined ? patch.wakeTime : (existing?.wakeTime ?? null),
      sleepScore: patch.sleepScore !== undefined ? patch.sleepScore : (existing?.sleepScore ?? null),
      sleepStages:
        patch.sleepStages !== undefined ? patch.sleepStages : (existing?.sleepStages ?? null),
      restingHr: patch.restingHr !== undefined ? patch.restingHr : (existing?.restingHr ?? null),
      stressScore:
        patch.stressScore !== undefined ? patch.stressScore : (existing?.stressScore ?? null),
      steps: patch.steps !== undefined ? patch.steps : (existing?.steps ?? null),
      energyLevel: nextEnergy,
      recommendedCapacityMinutes,
      mood: patch.mood !== undefined ? patch.mood : (existing?.mood ?? null),
      weather: patch.weather !== undefined ? patch.weather : (existing?.weather ?? null),
      moodReflection:
        patch.moodReflection !== undefined ? patch.moodReflection : (existing?.moodReflection ?? ''),
      source: patch.source ?? existing?.source ?? 'manual',
      updatedAt: new Date().toISOString(),
    };
    state.logs[date] = dailyLog;
    saveDemoState(state);
    return {
      dailyLog,
      sleepQuality: classifySleepQuality(dailyLog.sleepMinutes),
      recommendedCapacityMinutes,
    };
  }

  return apiRequest(`/daily/${encodeURIComponent(date)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export async function updateCycleSettings(input: {
  trackingEnabled: boolean;
  avgCycleLength?: number;
  avgPeriodLength?: number;
  consentAccepted?: boolean;
}): Promise<{ settings: CycleSettings; cycleStatus: CyclePhaseStatus }> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    const consentAcceptedAt = input.consentAccepted
      ? state.cycleSettings.consentAcceptedAt || new Date().toISOString()
      : state.cycleSettings.consentAcceptedAt;
    if (input.trackingEnabled && !consentAcceptedAt) {
      throw new Error(
        'Please review and accept the privacy consent before turning on menstrual cycle tracking.'
      );
    }
    state.cycleSettings = {
      trackingEnabled: input.trackingEnabled,
      avgCycleLength: clampCycleLength(input.avgCycleLength ?? state.cycleSettings.avgCycleLength),
      avgPeriodLength: clampPeriodLength(
        input.avgPeriodLength ?? state.cycleSettings.avgPeriodLength
      ),
      consentAcceptedAt,
    };
    saveDemoState(state);
    return {
      settings: state.cycleSettings,
      cycleStatus: computeCycleStatus(getManilaDateString(), state.cycleSettings, state.cycleLogs),
    };
  }

  return apiRequest('/cycle/settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function saveCycleLog(input: {
  periodStartDate: string;
  periodEndDate?: string | null;
  notes?: string;
}): Promise<{ log: CycleLog; cycleStatus: CyclePhaseStatus }> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    if (!state.cycleSettings.trackingEnabled) {
      throw new Error('Turn on menstrual cycle tracking first before logging period dates.');
    }
    const existingIdx = state.cycleLogs.findIndex(
      (l) => l.periodStartDate === input.periodStartDate
    );
    const log: CycleLog = {
      id: existingIdx >= 0 ? state.cycleLogs[existingIdx].id : `demo-cycle-${Date.now()}`,
      periodStartDate: input.periodStartDate,
      periodEndDate: input.periodEndDate ?? null,
      notes: input.notes?.trim() || undefined,
      createdAt:
        existingIdx >= 0 ? state.cycleLogs[existingIdx].createdAt : new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      state.cycleLogs[existingIdx] = log;
    } else {
      state.cycleLogs.unshift(log);
    }
    saveDemoState(state);
    return {
      log,
      cycleStatus: computeCycleStatus(getManilaDateString(), state.cycleSettings, state.cycleLogs),
    };
  }

  return apiRequest('/cycle/logs', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteCycleLog(logId: string): Promise<boolean> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    state.cycleLogs = state.cycleLogs.filter((l) => l.id !== logId);
    saveDemoState(state);
    return true;
  }

  const res = await apiRequest<{ deleted: boolean }>(`/cycle/logs/${encodeURIComponent(logId)}`, {
    method: 'DELETE',
  });
  return res.deleted;
}

export async function importHuaweiHealthScreenshot(
  imageBase64: string
): Promise<{ proposal: HuaweiSleepProposal; disclaimer: string }> {
  if (await shouldUseDevDemoStore()) {
    return {
      proposal: {
        sleepMinutes: 452,
        bedtime: '23:18',
        wakeTime: '06:50',
        sleepScore: 84,
        sleepStages: { deepMin: 118, lightMin: 244, remMin: 90, awakeMin: 12 },
        confidence: 0.91,
        summary: 'Sample preview: 7h 32m sleep (84 score) from Huawei Health.',
      },
      disclaimer: CYCLE_NON_MEDICAL_DISCLAIMER,
    };
  }

  return apiRequest('/import-huawei-screenshot', {
    method: 'POST',
    body: JSON.stringify({ imageBase64 }),
  });
}

export async function importHuaweiHealthExportJson(
  exportData: unknown
): Promise<HuaweiImportResponse> {
  if (await shouldUseDevDemoStore()) {
    const { days: parsedDays, activities } = parseHuaweiImport(exportData);
    if (parsedDays.length === 0 && activities.length === 0) {
      throw new Error(
        'No steps, sleep, heart rate, stress, or workouts found. Choose the HUAWEI_HEALTH ZIP from your Huawei data download.'
      );
    }
    const state = loadDemoState();
    const nowIso = new Date().toISOString();
    const dates: string[] = [];

    for (const day of parsedDays) {
      const existing = state.logs[day.logDate] ?? null;
      const mergedSleep = day.sleepMinutes ?? existing?.sleepMinutes ?? null;
      const cycleStatus = computeCycleStatus(day.logDate, state.cycleSettings, state.cycleLogs);
      const recommendedCapacityMinutes = computeDailyFocusCapacityMinutes({
        energyLevel: existing?.energyLevel ?? null,
        sleepMinutes: mergedSleep,
        cyclePhase: cycleStatus.phase,
      });

      state.logs[day.logDate] = {
        id: existing?.id || `demo-huawei-json-${day.logDate}`,
        logDate: day.logDate,
        sleepMinutes: mergedSleep,
        bedtime: day.bedtime ?? existing?.bedtime ?? null,
        wakeTime: day.wakeTime ?? existing?.wakeTime ?? null,
        sleepScore: day.sleepScore ?? existing?.sleepScore ?? null,
        sleepStages: day.sleepStages ?? existing?.sleepStages ?? null,
        restingHr: day.restingHr ?? existing?.restingHr ?? null,
        stressScore: day.stressScore ?? existing?.stressScore ?? null,
        steps: day.steps ?? existing?.steps ?? null,
        energyLevel: existing?.energyLevel ?? null,
        recommendedCapacityMinutes,
        mood: existing?.mood ?? null,
        weather: existing?.weather ?? null,
        moodReflection: existing?.moodReflection ?? '',
        source: 'huawei_api',
        updatedAt: nowIso,
      };
      dates.push(day.logDate);
    }

    const byExternalId = new Map(
      (state.fitnessActivities ?? []).map((a) => [a.externalId, a] as const)
    );
    for (const a of activities) {
      byExternalId.set(a.externalId, {
        id: byExternalId.get(a.externalId)?.id ?? `demo-activity-${a.externalId}`,
        externalId: a.externalId,
        activityDate: a.date,
        kind: a.kind,
        startAt: a.startAt,
        durationMinutes: a.durationMinutes,
        distanceMeters: a.distanceMeters,
        steps: a.steps,
        source: 'huawei_export',
      });
    }
    state.fitnessActivities = [...byExternalId.values()];

    saveDemoState(state);
    const sorted = [...dates].sort();
    return {
      importedCount: dates.length,
      activitiesImported: activities.length,
      latestDate: sorted[sorted.length - 1] ?? null,
      earliestDate: sorted[0] ?? null,
      dates: sorted.reverse(),
    };
  }

  return apiRequest('/import-huawei-json', {
    method: 'POST',
    body: JSON.stringify({ exportData }),
  });
}

export async function updateFitnessStepGoal(dailyStepGoal: number): Promise<FitnessDashboard> {
  const goal = clampDailyStepGoal(dailyStepGoal);
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    state.dailyStepGoal = goal;
    saveDemoState(state);
    return buildDemoFitness(state);
  }
  return apiRequest<FitnessDashboard>('/fitness/settings', {
    method: 'PUT',
    body: JSON.stringify({ dailyStepGoal: goal }),
  });
}

export async function generateEnergyDayPlan(input: {
  date?: string;
  discreteMode?: boolean;
  demoTasks?: readonly PlannerTask[];
  fallbackDailyLog?: DailyEnergyLog | null;
  fallbackCyclePhase?: 'Menstrual' | 'Follicular' | 'Ovulatory' | 'Luteal' | null;
  fallbackCycleDay?: number | null;
}): Promise<DayPlanProposal> {
  const date = input.date || getManilaDateString();

  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    const dailyLog = state.logs[date] ?? null;
    const cycleStatus = computeCycleStatus(date, state.cycleSettings, state.cycleLogs);
    const plan = buildDeterministicDayPlan({
      date,
      energyLevel: dailyLog?.energyLevel,
      sleepMinutes: dailyLog?.sleepMinutes,
      cyclePhase: cycleStatus.phase,
      cycleDay: cycleStatus.cycleDay,
      discreteMode: input.discreteMode,
      tasks: (input.demoTasks || [])
        .filter((t) => t.status !== 'done')
        .map((t) => ({
          id: t.id,
          title: t.title,
          priority: t.priority,
          estimatedMinutes: t.estimatedMinutes,
          isTopThree: t.isTopThree,
          dueDate: t.dueDate,
        })),
    });
    state.latestDayPlan = plan;
    saveDemoState(state);
    return plan;
  }

  try {
    const res = await apiRequest<{ plan: DayPlanProposal }>('/day-plan', {
      method: 'POST',
      body: JSON.stringify({ date, discreteMode: Boolean(input.discreteMode) }),
    });
    return res.plan;
  } catch (err) {
    console.warn('[Chestlist][generateEnergyDayPlan] Falling back to local smart pacing:', err);
    return buildDeterministicDayPlan({
      date,
      energyLevel: input.fallbackDailyLog?.energyLevel,
      sleepMinutes: input.fallbackDailyLog?.sleepMinutes,
      cyclePhase: input.fallbackCyclePhase ?? null,
      cycleDay: input.fallbackCycleDay ?? null,
      discreteMode: input.discreteMode,
      tasks: (input.demoTasks || [])
        .filter((t) => t.status !== 'done')
        .map((t) => ({
          id: t.id,
          title: t.title,
          priority: t.priority,
          estimatedMinutes: t.estimatedMinutes,
          isTopThree: t.isTopThree,
          dueDate: t.dueDate,
        })),
    });
  }
}

export async function generateEnergyPatternReport(
  days: number = 30,
  fallbackRecentLogs?: readonly DailyEnergyLog[]
): Promise<AiPatternReport> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    const windowEnd = getManilaDateString();
    const windowStart = addCalendarDays(windowEnd, -(days - 1));
    const logs = Object.values(state.logs).filter(
      (l) => l.logDate >= windowStart && l.logDate <= windowEnd
    );
    const stats = computePersonalPatternStats(logs);
    const report: AiPatternReport = {
      windowStart,
      windowEnd,
      daysTracked: stats.daysTracked,
      avgSleepMinutes: stats.avgSleepMinutes,
      topMood: stats.topMood,
      topWeather: stats.topWeather,
      moodCounts: stats.moodCounts,
      weatherCounts: stats.weatherCounts,
      summary:
        stats.daysTracked >= 2
          ? `Across ${stats.daysTracked} check-ins, keeping your sleep near 7–9 hours pairs with calmer, steadier days.`
          : 'Log a few more days of sleep, energy, and mood to see your personal trends take shape.',
      observations: stats.highlights,
      gentleSuggestions: [
        'Use Rest or 30% mode on short-sleep days so you still finish 1 calm priority.',
        'Drop a Huawei Health sleep screenshot or JSON export to log in two taps.',
      ],
      source: 'deterministic',
      disclaimer: CYCLE_NON_MEDICAL_DISCLAIMER,
    };
    state.latestPatternReport = report;
    saveDemoState(state);
    return report;
  }

  try {
    const res = await apiRequest<{ report: AiPatternReport }>('/patterns', {
      method: 'POST',
      body: JSON.stringify({ days }),
    });
    return res.report;
  } catch (err) {
    console.warn('[Chestlist][generateEnergyPatternReport] Falling back to local stats:', err);
    const windowEnd = getManilaDateString();
    const windowStart = addCalendarDays(windowEnd, -(days - 1));
    const stats = computePersonalPatternStats(fallbackRecentLogs ?? []);
    return {
      windowStart,
      windowEnd,
      daysTracked: stats.daysTracked,
      avgSleepMinutes: stats.avgSleepMinutes,
      topMood: stats.topMood,
      topWeather: stats.topWeather,
      moodCounts: stats.moodCounts,
      weatherCounts: stats.weatherCounts,
      summary:
        stats.daysTracked >= 2
          ? `Across ${stats.daysTracked} check-ins, keeping your sleep near 7–9 hours pairs with calmer, steadier days.`
          : 'Log a few more days of sleep, energy, and mood to see your personal trends take shape.',
      observations: stats.highlights,
      gentleSuggestions: [
        'Use Rest or 30% mode on short-sleep days so you still finish 1 calm priority.',
        'Drop a Huawei Health sleep screenshot or JSON export to log in two taps.',
      ],
      source: 'deterministic',
      disclaimer: CYCLE_NON_MEDICAL_DISCLAIMER,
    };
  }
}

const DEMO_HEALTH_SYNC_KEY = 'chestlist_dev_demo_health_sync_v1';

export async function fetchHealthSyncStatus(): Promise<{
  configured: boolean;
  tokenPrefix: string | null;
  lastSyncedAt: string | null;
  webhookPath: string;
}> {
  if (await shouldUseDevDemoStore()) {
    try {
      const raw = window.localStorage.getItem(DEMO_HEALTH_SYNC_KEY);
      if (raw) {
        return JSON.parse(raw) as {
          configured: boolean;
          tokenPrefix: string | null;
          lastSyncedAt: string | null;
          webhookPath: string;
        };
      }
    } catch {
      // ignore
    }
    return {
      configured: false,
      tokenPrefix: null,
      lastSyncedAt: null,
      webhookPath: '/api/v1/energy-cycle/health-sync',
    };
  }

  return apiRequest('/health-sync/status');
}

export async function generateHealthSyncToken(): Promise<{
  token: string;
  tokenPrefix: string;
  lastSyncedAt: string | null;
  webhookPath: string;
}> {
  if (await shouldUseDevDemoStore()) {
    const randomPart = Array.from(crypto.getRandomValues(new Uint8Array(16)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const token = `cl_hs_demo_${randomPart}`;
    const tokenPrefix = `${token.slice(0, 12)}••••`;
    const stored = {
      configured: true,
      tokenPrefix,
      lastSyncedAt: null,
      webhookPath: '/api/v1/energy-cycle/health-sync',
    };
    try {
      window.localStorage.setItem(DEMO_HEALTH_SYNC_KEY, JSON.stringify(stored));
    } catch {
      // ignore
    }
    return { token, tokenPrefix, lastSyncedAt: null, webhookPath: stored.webhookPath };
  }

  return apiRequest('/health-sync/token', { method: 'POST' });
}

export async function revokeHealthSyncToken(): Promise<{
  configured: boolean;
  tokenPrefix: string | null;
  lastSyncedAt: string | null;
  webhookPath: string;
}> {
  if (await shouldUseDevDemoStore()) {
    try {
      window.localStorage.removeItem(DEMO_HEALTH_SYNC_KEY);
    } catch {
      // ignore
    }
    return {
      configured: false,
      tokenPrefix: null,
      lastSyncedAt: null,
      webhookPath: '/api/v1/energy-cycle/health-sync',
    };
  }

  return apiRequest('/health-sync/token', { method: 'DELETE' });
}

// =============================================================================
// Phase F — Tier 3 Direct Huawei Health Kit Cloud OAuth (ADR-018, ADR-020)
// =============================================================================

const DEMO_HUAWEI_CLOUD_KEY = 'chestlist_dev_demo_huawei_cloud_v1';

function getDefaultDemoHuaweiStatus(): HuaweiIntegrationStatus {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';
  return {
    oauthConfigured: true,
    status: 'disconnected',
    scopes: [],
    lastSyncedAt: null,
    redirectUri: `${origin}/api/v1/integrations/huawei/callback`,
  };
}

function loadDemoHuaweiStatus(): HuaweiIntegrationStatus {
  try {
    const raw = window.localStorage.getItem(DEMO_HUAWEI_CLOUD_KEY);
    if (raw) {
      return JSON.parse(raw) as HuaweiIntegrationStatus;
    }
  } catch {
    // ignore
  }
  return getDefaultDemoHuaweiStatus();
}

function saveDemoHuaweiStatus(status: HuaweiIntegrationStatus): void {
  try {
    window.localStorage.setItem(DEMO_HUAWEI_CLOUD_KEY, JSON.stringify(status));
  } catch {
    // ignore
  }
}

async function huaweiApiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`/api/v1/integrations/huawei${path}`, {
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
    throw new Error(payload.error?.message || 'Could not complete Huawei Health Cloud request.');
  }
  return payload.data;
}

export interface HuaweiMovementCard {
  date: string;
  day: HuaweiMovementDay | null;
  rings: MovementRing[];
  today: { walkingKm: number; runningKm: number };
  year: MovementYearTotals;
}

/** ADR-047: Today's movement card + year totals (Huawei Health). Sample data in demo mode. */
export async function fetchHuaweiMovement(date: string): Promise<HuaweiMovementCard | null> {
  if (await shouldUseDevDemoStore()) {
    const day: HuaweiMovementDay = {
      logDate: date,
      steps: 6420,
      distanceMeters: 4630,
      activeCalories: 238,
      activeMinutes: 34,
      activeHours: 7,
      stepsGoal: 8000,
      activeCaloriesGoal: 300,
      activeMinutesGoal: 30,
      activeHoursGoal: 12,
    };
    return {
      date,
      day,
      rings: movementRings(day),
      today: { walkingKm: 3.2, runningKm: 0 },
      year: movementYearTotals(Number(date.slice(0, 4)), [day], [], 5000),
    };
  }
  return huaweiApiRequest<HuaweiMovementCard>(`/movement?date=${encodeURIComponent(date)}`);
}

export async function fetchHuaweiCloudStatus(): Promise<HuaweiIntegrationStatus> {
  if (await shouldUseDevDemoStore()) {
    return loadDemoHuaweiStatus();
  }
  return huaweiApiRequest<HuaweiIntegrationStatus>('/status');
}

export async function requestHuaweiAuthUrl(): Promise<{
  authUrl: string | null;
  demoConnected?: boolean;
  status?: HuaweiIntegrationStatus;
  scopes: string[];
  redirectUri: string;
}> {
  if (await shouldUseDevDemoStore()) {
    const current = loadDemoHuaweiStatus();
    const next: HuaweiIntegrationStatus = {
      ...current,
      status: 'connected',
      scopes: [...HUAWEI_MIN_SCOPES],
    };
    saveDemoHuaweiStatus(next);
    return {
      authUrl: null,
      demoConnected: true,
      status: next,
      scopes: next.scopes,
      redirectUri: next.redirectUri,
    };
  }

  return huaweiApiRequest<{
    authUrl: string;
    scopes: string[];
    redirectUri: string;
  }>('/auth-url');
}

export interface HuaweiCloudSyncResult {
  synced: boolean;
  /** True when an automatic sync was skipped because one ran in the last 15 minutes. */
  skipped?: boolean;
  syncedDates: string[];
  activitiesSynced?: number;
  fromDate?: string;
  logDate: string;
  source?: string;
}

/**
 * Syncs from Huawei Health up to `date` (default today). Without `days`, the server catches up
 * from the last sync (or the newest imported day), covering at least 3 and at most 30 days.
 */
export async function triggerHuaweiCloudSync(
  date?: string,
  options: { days?: number; auto?: boolean } = {}
): Promise<HuaweiCloudSyncResult> {
  const targetDate = date || getManilaDateString();

  if (await shouldUseDevDemoStore()) {
    const status = loadDemoHuaweiStatus();
    if (status.status !== 'connected') {
      throw new Error('Connect your Huawei Health account first before syncing.');
    }

    const state = loadDemoState();
    const existing = state.logs[targetDate] ?? null;
    const cycleStatus = computeCycleStatus(targetDate, state.cycleSettings, state.cycleLogs);
    const sleepMinutes = existing?.sleepMinutes ?? null;
    const recommendedCapacityMinutes = computeDailyFocusCapacityMinutes({
      energyLevel: existing?.energyLevel ?? null,
      sleepMinutes,
      cyclePhase: cycleStatus.phase,
    });

    const nowIso = new Date().toISOString();
    state.logs[targetDate] = {
      id: existing?.id || `demo-huawei-${targetDate}`,
      logDate: targetDate,
      sleepMinutes,
      bedtime: existing?.bedtime ?? null,
      wakeTime: existing?.wakeTime ?? null,
      sleepScore: existing?.sleepScore ?? null,
      sleepStages: existing?.sleepStages ?? null,
      restingHr: existing?.restingHr ?? null,
      stressScore: existing?.stressScore ?? null,
      steps: 7840,
      energyLevel: existing?.energyLevel ?? '50',
      recommendedCapacityMinutes,
      mood: existing?.mood ?? null,
      weather: existing?.weather ?? null,
      moodReflection: existing?.moodReflection ?? '',
      source: 'huawei_api',
      updatedAt: nowIso,
    };
    saveDemoState(state);

    saveDemoHuaweiStatus({
      ...status,
      lastSyncedAt: nowIso,
    });

    return {
      synced: true,
      syncedDates: [targetDate],
      logDate: targetDate,
      source: 'huawei_api',
    };
  }

  return huaweiApiRequest<HuaweiCloudSyncResult>('/sync', {
    method: 'POST',
    body: JSON.stringify({ date: targetDate, days: options.days, auto: options.auto }),
  });
}

/**
 * Background sync when Chestlist opens: quietly catches up from Huawei Health if the
 * account is connected. The server skips it when a sync ran in the last 15 minutes. Never throws;
 * returns how many days were updated so the caller knows whether to refresh.
 */
export async function autoSyncHuaweiHealth(): Promise<number> {
  try {
    if (await shouldUseDevDemoStore()) return 0;
    const status = await fetchHuaweiCloudStatus();
    if (!status.oauthConfigured || status.status !== 'connected') return 0;
    const res = await triggerHuaweiCloudSync(undefined, { auto: true });
    return res.skipped ? 0 : res.syncedDates.length + (res.activitiesSynced ?? 0);
  } catch {
    return 0;
  }
}

export async function disconnectHuaweiCloud(): Promise<HuaweiIntegrationStatus> {
  if (await shouldUseDevDemoStore()) {
    const reset = getDefaultDemoHuaweiStatus();
    saveDemoHuaweiStatus(reset);
    return reset;
  }
  return huaweiApiRequest<HuaweiIntegrationStatus>('/disconnect', {
    method: 'DELETE',
  });
}

