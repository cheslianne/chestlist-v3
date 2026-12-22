import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ServerConfig } from '../config.ts';
import type { StoredCalendarFeed } from './calendarFeed.ts';
import { decryptText, encryptText, isEncryptedPayload } from './crypto.ts';
import type {
  CycleLog,
  CycleSettings,
  DailyEnergyLog,
  DailyPlan,
  FitnessActivity,
  FitnessSettings,
  FocusSessionRecord,
  PlannerProject,
  PlannerTask,
  TimeBlock,
  WeeklyReview,
} from '@chestlist/domain/types';
import { DEFAULT_WATER_GOAL, normalizeWaterGoal } from '@chestlist/domain/firstUse';
import type { HuaweiMovementDay } from '@chestlist/domain/huaweiMovement';
import type { GroceryItem, MealSlot, PlannedMeal, Routine } from '@chestlist/domain/types';
import {
  DEFAULT_ACTIVITY_CATEGORIES,
  isCategoryColor,
  type ActivityCategory,
  type CategoryColor,
} from '@chestlist/domain/categories';

export interface StoredHealthSyncToken {
  userId: string;
  tokenHash: string;
  tokenPrefix: string;
  lastSyncedAt: string | null;
  createdAt: string;
}

export interface StoredAiInsight {
  id: string;
  kind: 'day_plan' | 'pattern_report';
  windowStart: string;
  windowEnd: string;
  payload: Record<string, unknown>;
  applied: boolean;
  createdAt: string;
}

export type DailyEnergyLogPatch = Partial<Omit<DailyEnergyLog, 'id' | 'logDate' | 'updatedAt'>>;

export interface DailyEnergyLogBulkEntry {
  logDate: string;
  patch: DailyEnergyLogPatch;
}

export interface StepHistoryDay {
  date: string;
  steps: number | null;
}

const DEFAULT_FITNESS_SETTINGS: FitnessSettings = { dailyStepGoal: 5000 };
const BULK_UPSERT_CHUNK = 200;

/** Shared merge rule: a patch field set to `undefined` keeps the existing value. */
function mergeEnergyLog(
  logDate: string,
  existing: DailyEnergyLog | null | undefined,
  patch: DailyEnergyLogPatch
): Omit<DailyEnergyLog, 'id' | 'updatedAt'> {
  const pick = <K extends keyof DailyEnergyLogPatch>(key: K, fallback: DailyEnergyLog[K]) =>
    (patch[key] !== undefined ? patch[key] : (existing?.[key] ?? fallback)) as DailyEnergyLog[K];
  return {
    logDate,
    sleepMinutes: pick('sleepMinutes', null),
    bedtime: pick('bedtime', null),
    wakeTime: pick('wakeTime', null),
    sleepScore: pick('sleepScore', null),
    sleepStages: pick('sleepStages', null),
    restingHr: pick('restingHr', null),
    stressScore: pick('stressScore', null),
    steps: pick('steps', null),
    energyLevel: pick('energyLevel', null),
    recommendedCapacityMinutes: pick('recommendedCapacityMinutes', null),
    mood: pick('mood', null),
    weather: pick('weather', null),
    moodReflection: pick('moodReflection', ''),
    source: patch.source ?? existing?.source ?? 'manual',
  };
}

export interface ActivityCategoryInput {
  name: string;
  color: CategoryColor;
  lifeArea: ActivityCategory['lifeArea'];
}

function mapActivityCategoryRow(row: Record<string, unknown>): ActivityCategory {
  return {
    id: String(row.id),
    name: String(row.name),
    color: isCategoryColor(row.color) ? row.color : 'stone',
    lifeArea: (row.life_area as ActivityCategory['lifeArea']) ?? null,
    sortOrder: Number(row.sort_order || 0),
    isArchived: Boolean(row.is_archived),
  };
}

/** Thrown when a project names a goal that isn't the user's (ADR-063). */
export class ProjectGoalNotFoundError extends Error {
  constructor() {
    super('That goal was not found.');
    this.name = 'ProjectGoalNotFoundError';
  }
}

export interface LifeStore {
  // Energy & Cycle (RA 10173 SPI)
  getDailyEnergyLog(userId: string, logDate: string): Promise<DailyEnergyLog | null>;
  listDailyEnergyLogs(userId: string, fromDate: string, toDate: string): Promise<DailyEnergyLog[]>;
  upsertDailyEnergyLog(
    userId: string,
    logDate: string,
    patch: Partial<Omit<DailyEnergyLog, 'id' | 'logDate' | 'updatedAt'>>
  ): Promise<DailyEnergyLog>;

  /** Bulk import path (Huawei export): merges each patch into any existing row for that date. */
  upsertDailyEnergyLogsBulk(userId: string, entries: DailyEnergyLogBulkEntry[]): Promise<number>;
  listStepHistory(userId: string, fromDate: string, toDate: string): Promise<StepHistoryDay[]>;

  // Google Calendar iCal feed (ADR-028) — server-only, link & events encrypted at rest
  getCalendarFeed(userId: string): Promise<StoredCalendarFeed | null>;
  saveCalendarFeed(userId: string, feed: StoredCalendarFeed): Promise<StoredCalendarFeed>;
  deleteCalendarFeed(userId: string): Promise<void>;

  // Fitness streak (ADR-027) — server-only tables
  listFitnessActivities(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<FitnessActivity[]>;
  upsertFitnessActivities(
    userId: string,
    items: Array<Omit<FitnessActivity, 'id'>>
  ): Promise<number>;
  getFitnessSettings(userId: string): Promise<FitnessSettings>;
  upsertFitnessSettings(userId: string, settings: FitnessSettings): Promise<FitnessSettings>;

  getCycleSettings(userId: string): Promise<CycleSettings>;
  upsertCycleSettings(userId: string, settings: CycleSettings): Promise<CycleSettings>;
  listCycleLogs(userId: string): Promise<CycleLog[]>;
  upsertCycleLog(
    userId: string,
    input: {
      periodStartDate: string;
      periodEndDate?: string | null;
      notes?: string;
      source?: 'manual' | 'huawei_api';
    }
  ): Promise<CycleLog>;
  deleteCycleLog(userId: string, logId: string): Promise<boolean>;

  // Shared activity categories (ADR-048)
  listActivityCategories(userId: string): Promise<ActivityCategory[]>;
  seedActivityCategories(userId: string): Promise<ActivityCategory[]>;
  createActivityCategory(userId: string, input: ActivityCategoryInput): Promise<ActivityCategory>;
  updateActivityCategory(
    userId: string,
    id: string,
    patch: Partial<ActivityCategoryInput> & { isArchived?: boolean; sortOrder?: number }
  ): Promise<ActivityCategory | null>;

  // Planner routines (ADR-056). Every method is scoped to userId.
  listRoutines(userId: string, date: string): Promise<Routine[]>;
  seedRoutines(userId: string, date: string): Promise<Routine[]>;
  createRoutine(userId: string, input: { name: string; icon: string }): Promise<Routine>;
  updateRoutine(
    userId: string,
    id: string,
    patch: { name?: string; icon?: string }
  ): Promise<boolean>;
  deleteRoutine(userId: string, id: string): Promise<boolean>;
  addRoutineItem(userId: string, routineId: string, title: string): Promise<boolean>;
  updateRoutineItem(userId: string, itemId: string, title: string): Promise<boolean>;
  deleteRoutineItem(userId: string, itemId: string): Promise<boolean>;
  setRoutineItemCheck(
    userId: string,
    itemId: string,
    date: string,
    done: boolean
  ): Promise<boolean>;

  // Meals (ADR-063). Every method is scoped to userId.
  listMealPlans(userId: string, fromDate: string, toDate: string): Promise<PlannedMeal[]>;
  /** Set or clear (empty title) the planned meal for a day and slot. */
  setMealPlan(
    userId: string,
    date: string,
    slot: MealSlot,
    title: string
  ): Promise<PlannedMeal | null>;
  listGroceries(userId: string): Promise<GroceryItem[]>;
  addGrocery(userId: string, input: { name: string; priceCentavos: number }): Promise<GroceryItem>;
  updateGrocery(
    userId: string,
    id: string,
    patch: { name?: string; priceCentavos?: number; bought?: boolean }
  ): Promise<GroceryItem | null>;
  deleteGrocery(userId: string, id: string): Promise<boolean>;
  /** Remove every bought item (after she logs them as one expense). */
  clearBoughtGroceries(userId: string): Promise<number>;

  // Huawei daily movement & goals (ADR-047) — server-only table
  listMovementDays(userId: string, fromDate: string, toDate: string): Promise<HuaweiMovementDay[]>;
  upsertMovementDays(userId: string, days: HuaweiMovementDay[]): Promise<number>;

  saveAiEnergyInsight(
    userId: string,
    input: {
      kind: 'day_plan' | 'pattern_report';
      windowStart: string;
      windowEnd: string;
      payload: Record<string, unknown>;
    }
  ): Promise<StoredAiInsight>;
  getLatestAiEnergyInsight(
    userId: string,
    kind: 'day_plan' | 'pattern_report'
  ): Promise<StoredAiInsight | null>;

  // Tier 2 Infinix Android Health Sync Webhook Tokens (service-role only, ADR-018)
  getHealthSyncToken(userId: string): Promise<StoredHealthSyncToken | null>;
  saveHealthSyncToken(
    userId: string,
    tokenHash: string,
    tokenPrefix: string
  ): Promise<StoredHealthSyncToken>;
  revokeHealthSyncToken(userId: string): Promise<void>;
  findUserIdByHealthSyncTokenHash(tokenHash: string): Promise<string | null>;
  touchHealthSyncLastSynced(userId: string): Promise<void>;

  // Planner, Tasks, Projects & Sunday Reset
  listProjects(userId: string): Promise<PlannerProject[]>;
  createProject(
    userId: string,
    input: Omit<PlannerProject, 'id' | 'createdAt' | 'sortOrder'>
  ): Promise<PlannerProject>;
  updateProject(
    userId: string,
    projectId: string,
    patch: Partial<Omit<PlannerProject, 'id' | 'createdAt'>>
  ): Promise<PlannerProject | null>;
  deleteProject(userId: string, projectId: string): Promise<boolean>;

  listTasks(userId: string): Promise<PlannerTask[]>;
  createTask(
    userId: string,
    input: Omit<PlannerTask, 'id' | 'createdAt' | 'sortOrder'>
  ): Promise<PlannerTask>;
  updateTask(
    userId: string,
    taskId: string,
    patch: Partial<Omit<PlannerTask, 'id' | 'createdAt'>>
  ): Promise<PlannerTask | null>;
  deleteTask(userId: string, taskId: string): Promise<boolean>;

  getDailyPlan(userId: string, planDate: string): Promise<DailyPlan>;
  /** Saved daily plans between two dates (inclusive); days without a row are omitted. */
  listDailyPlans(userId: string, fromDate: string, toDate: string): Promise<DailyPlan[]>;
  upsertDailyPlan(
    userId: string,
    planDate: string,
    patch: Partial<Omit<DailyPlan, 'id' | 'planDate' | 'updatedAt'>>
  ): Promise<DailyPlan>;

  listTimeBlocks(userId: string, fromDate: string, toDate: string): Promise<TimeBlock[]>;
  createTimeBlock(userId: string, input: Omit<TimeBlock, 'id'>): Promise<TimeBlock>;
  updateTimeBlock(
    userId: string,
    blockId: string,
    patch: Partial<Omit<TimeBlock, 'id'>>
  ): Promise<TimeBlock | null>;
  deleteTimeBlock(userId: string, blockId: string): Promise<boolean>;
  upsertIcsTimeBlocks(
    userId: string,
    blocks: Array<Omit<TimeBlock, 'id'> & { externalIcsUid: string }>
  ): Promise<{ imported: number; skippedDuplicates: number; blocks: TimeBlock[] }>;

  // Focus Sessions (Compact Optional Focus Timer — ADR-015)
  listFocusSessions(userId: string, sessionDate: string): Promise<FocusSessionRecord[]>;
  /** All focus sessions between two dates (inclusive), for year grids and Wrapped. */
  listFocusSessionsRange(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<FocusSessionRecord[]>;
  createFocusSession(
    userId: string,
    input: Omit<FocusSessionRecord, 'id'>
  ): Promise<FocusSessionRecord>;
  deleteFocusSession(userId: string, sessionId: string): Promise<boolean>;

  getWeeklyReview(userId: string, weekStart: string): Promise<WeeklyReview | null>;
  listWeeklyReviews(userId: string, limit?: number): Promise<WeeklyReview[]>;
  upsertWeeklyReview(userId: string, review: Omit<WeeklyReview, 'id'>): Promise<WeeklyReview>;
}

const DEFAULT_CYCLE_SETTINGS: CycleSettings = {
  trackingEnabled: false,
  avgCycleLength: 28,
  avgPeriodLength: 5,
  consentAcceptedAt: null,
};

function createEmptyDailyPlan(planDate: string, waterGoal = DEFAULT_WATER_GOAL): DailyPlan {
  return {
    id: `draft-${planDate}`,
    planDate,
    affirmation: '',
    hydrationTarget: waterGoal,
    hydrationCups: 0,
    dailyNotes: '',
    eodWin: '',
    eodGratitude: '',
    eodTomorrowPlan: '',
    topFocus: '',
    updatedAt: new Date().toISOString(),
  };
}

function decryptCycleNoteSafe(raw: string | null | undefined, keyHex: string): string | undefined {
  if (!raw) return undefined;
  if (!isEncryptedPayload(raw)) return raw;
  try {
    return decryptText(raw, keyHex);
  } catch {
    return undefined;
  }
}

/**
 * Supabase service-role implementation of LifeStore.
 * Every query is strictly scoped by `user_id` derived from verified JWT.
 * Optional cycle notes are AES-256-GCM encrypted in `cycle_logs.notes_ciphertext` (RA 10173).
 */
export class SupabaseLifeStore implements LifeStore {
  private readonly admin: SupabaseClient;
  private readonly encryptionKey: string;

  constructor(config: ServerConfig) {
    this.admin = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    this.encryptionKey = config.diaryEncryptionKey;
  }

  private mapEnergyRow(row: Record<string, unknown>): DailyEnergyLog {
    return {
      id: String(row.id),
      logDate: String(row.log_date),
      sleepMinutes: row.sleep_minutes != null ? Number(row.sleep_minutes) : null,
      bedtime: typeof row.bedtime === 'string' ? row.bedtime.slice(0, 5) : null,
      wakeTime: typeof row.wake_time === 'string' ? row.wake_time.slice(0, 5) : null,
      sleepScore: row.sleep_score != null ? Number(row.sleep_score) : null,
      sleepStages: (row.sleep_stages as DailyEnergyLog['sleepStages']) ?? null,
      restingHr: row.resting_hr != null ? Number(row.resting_hr) : null,
      stressScore: row.stress_score != null ? Number(row.stress_score) : null,
      steps: row.steps != null ? Number(row.steps) : null,
      energyLevel: (row.energy_level as DailyEnergyLog['energyLevel']) ?? null,
      recommendedCapacityMinutes:
        row.recommended_capacity_minutes != null ? Number(row.recommended_capacity_minutes) : null,
      mood: (row.mood as DailyEnergyLog['mood']) ?? null,
      weather: (row.weather as DailyEnergyLog['weather']) ?? null,
      moodReflection: typeof row.mood_reflection === 'string' ? row.mood_reflection : '',
      source: (row.source as DailyEnergyLog['source']) ?? 'manual',
      updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
    };
  }

  async getDailyEnergyLog(userId: string, logDate: string): Promise<DailyEnergyLog | null> {
    const { data, error } = await this.admin
      .from('daily_energy_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', logDate)
      .maybeSingle();
    if (error) throw error;
    return data ? this.mapEnergyRow(data as Record<string, unknown>) : null;
  }

  async listDailyEnergyLogs(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<DailyEnergyLog[]> {
    const { data, error } = await this.admin
      .from('daily_energy_logs')
      .select('*')
      .eq('user_id', userId)
      .gte('log_date', fromDate)
      .lte('log_date', toDate)
      .order('log_date', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => this.mapEnergyRow(row as Record<string, unknown>));
  }

  async upsertDailyEnergyLog(
    userId: string,
    logDate: string,
    patch: Partial<Omit<DailyEnergyLog, 'id' | 'logDate' | 'updatedAt'>>
  ): Promise<DailyEnergyLog> {
    const existing = await this.getDailyEnergyLog(userId, logDate);
    const merged = {
      user_id: userId,
      log_date: logDate,
      sleep_minutes:
        patch.sleepMinutes !== undefined ? patch.sleepMinutes : (existing?.sleepMinutes ?? null),
      bedtime: patch.bedtime !== undefined ? patch.bedtime : (existing?.bedtime ?? null),
      wake_time: patch.wakeTime !== undefined ? patch.wakeTime : (existing?.wakeTime ?? null),
      sleep_score:
        patch.sleepScore !== undefined ? patch.sleepScore : (existing?.sleepScore ?? null),
      sleep_stages:
        patch.sleepStages !== undefined ? patch.sleepStages : (existing?.sleepStages ?? null),
      resting_hr: patch.restingHr !== undefined ? patch.restingHr : (existing?.restingHr ?? null),
      stress_score:
        patch.stressScore !== undefined ? patch.stressScore : (existing?.stressScore ?? null),
      steps: patch.steps !== undefined ? patch.steps : (existing?.steps ?? null),
      energy_level:
        patch.energyLevel !== undefined ? patch.energyLevel : (existing?.energyLevel ?? null),
      recommended_capacity_minutes:
        patch.recommendedCapacityMinutes !== undefined
          ? patch.recommendedCapacityMinutes
          : (existing?.recommendedCapacityMinutes ?? null),
      mood: patch.mood !== undefined ? patch.mood : (existing?.mood ?? null),
      weather: patch.weather !== undefined ? patch.weather : (existing?.weather ?? null),
      mood_reflection:
        patch.moodReflection !== undefined
          ? patch.moodReflection
          : (existing?.moodReflection ?? ''),
      source: patch.source ?? existing?.source ?? 'manual',
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await this.admin
      .from('daily_energy_logs')
      .upsert(merged, { onConflict: 'user_id,log_date' })
      .select('*')
      .single();
    if (error) throw error;
    return this.mapEnergyRow(data as Record<string, unknown>);
  }

  async getCalendarFeed(userId: string): Promise<StoredCalendarFeed | null> {
    const { data, error } = await this.admin
      .from('calendar_feeds')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    let events: StoredCalendarFeed['events'] = [];
    let calendars: StoredCalendarFeed['calendars'] = [];
    try {
      const decoded: unknown = data.events_ciphertext
        ? JSON.parse(decryptText(String(data.events_ciphertext), this.encryptionKey))
        : [];
      // ADR-028 rows hold an events array; ADR-029 rows hold { events, calendars }.
      if (Array.isArray(decoded)) {
        events = decoded as StoredCalendarFeed['events'];
      } else if (decoded && typeof decoded === 'object') {
        const obj = decoded as { events?: unknown; calendars?: unknown };
        events = Array.isArray(obj.events) ? (obj.events as StoredCalendarFeed['events']) : [];
        calendars = Array.isArray(obj.calendars)
          ? (obj.calendars as StoredCalendarFeed['calendars'])
          : [];
      }
    } catch {
      events = [];
    }
    return {
      provider: data.provider === 'google_api' ? 'google_api' : 'google_ical',
      calendars,
      url: decryptText(String(data.url_ciphertext), this.encryptionKey),
      calendarName: data.calendar_name ? String(data.calendar_name) : null,
      events,
      lastSyncedAt: data.last_synced_at ? String(data.last_synced_at) : null,
      lastAttemptAt: data.last_attempt_at ? String(data.last_attempt_at) : null,
      lastError: data.last_error ? String(data.last_error) : null,
    };
  }

  async saveCalendarFeed(userId: string, feed: StoredCalendarFeed): Promise<StoredCalendarFeed> {
    const { error } = await this.admin.from('calendar_feeds').upsert(
      {
        user_id: userId,
        provider: feed.provider ?? 'google_ical',
        url_ciphertext: encryptText(feed.url, this.encryptionKey),
        events_ciphertext: encryptText(
          JSON.stringify(
            feed.provider === 'google_api'
              ? { events: feed.events, calendars: feed.calendars ?? [] }
              : feed.events
          ),
          this.encryptionKey
        ),
        event_count: feed.events.length,
        calendar_name: feed.calendarName,
        last_synced_at: feed.lastSyncedAt,
        last_attempt_at: feed.lastAttemptAt ?? feed.lastSyncedAt,
        last_error: feed.lastError,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
    if (error) throw error;
    return { ...feed };
  }

  async deleteCalendarFeed(userId: string): Promise<void> {
    const { error } = await this.admin.from('calendar_feeds').delete().eq('user_id', userId);
    if (error) throw error;
  }

  async upsertDailyEnergyLogsBulk(
    userId: string,
    entries: DailyEnergyLogBulkEntry[]
  ): Promise<number> {
    if (entries.length === 0) return 0;
    const dates = entries.map((e) => e.logDate).sort();
    const existing = await this.listDailyEnergyLogs(userId, dates[0], dates[dates.length - 1]);
    const existingByDate = new Map(existing.map((log) => [log.logDate, log]));
    const now = new Date().toISOString();
    const rows = entries.map(({ logDate, patch }) => {
      const m = mergeEnergyLog(logDate, existingByDate.get(logDate), patch);
      return {
        user_id: userId,
        log_date: logDate,
        sleep_minutes: m.sleepMinutes,
        bedtime: m.bedtime,
        wake_time: m.wakeTime,
        sleep_score: m.sleepScore,
        sleep_stages: m.sleepStages,
        resting_hr: m.restingHr,
        stress_score: m.stressScore,
        steps: m.steps,
        energy_level: m.energyLevel,
        recommended_capacity_minutes: m.recommendedCapacityMinutes,
        mood: m.mood,
        weather: m.weather,
        mood_reflection: m.moodReflection,
        source: m.source,
        updated_at: now,
      };
    });
    for (let i = 0; i < rows.length; i += BULK_UPSERT_CHUNK) {
      const { error } = await this.admin
        .from('daily_energy_logs')
        .upsert(rows.slice(i, i + BULK_UPSERT_CHUNK), { onConflict: 'user_id,log_date' });
      if (error) throw error;
    }
    return rows.length;
  }

  async listStepHistory(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<StepHistoryDay[]> {
    const { data, error } = await this.admin
      .from('daily_energy_logs')
      .select('log_date, steps')
      .eq('user_id', userId)
      .gte('log_date', fromDate)
      .lte('log_date', toDate)
      .not('steps', 'is', null);
    if (error) throw error;
    return (data || []).map((row) => ({
      date: String(row.log_date),
      steps: row.steps != null ? Number(row.steps) : null,
    }));
  }

  private mapFitnessActivityRow(row: Record<string, unknown>): FitnessActivity {
    return {
      id: String(row.id),
      externalId: String(row.external_id),
      activityDate: String(row.activity_date),
      kind: row.kind as FitnessActivity['kind'],
      startAt: String(row.start_at),
      durationMinutes: Number(row.duration_minutes),
      distanceMeters: row.distance_meters != null ? Number(row.distance_meters) : null,
      steps: row.steps != null ? Number(row.steps) : null,
      source: row.source as FitnessActivity['source'],
    };
  }

  async listFitnessActivities(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<FitnessActivity[]> {
    const { data, error } = await this.admin
      .from('fitness_activities')
      .select('*')
      .eq('user_id', userId)
      .gte('activity_date', fromDate)
      .lte('activity_date', toDate)
      .order('start_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => this.mapFitnessActivityRow(row as Record<string, unknown>));
  }

  async upsertFitnessActivities(
    userId: string,
    items: Array<Omit<FitnessActivity, 'id'>>
  ): Promise<number> {
    const rows = items.map((a) => ({
      user_id: userId,
      external_id: a.externalId,
      activity_date: a.activityDate,
      kind: a.kind,
      start_at: a.startAt,
      duration_minutes: a.durationMinutes,
      distance_meters: a.distanceMeters,
      steps: a.steps,
      source: a.source,
    }));
    for (let i = 0; i < rows.length; i += BULK_UPSERT_CHUNK) {
      const { error } = await this.admin
        .from('fitness_activities')
        .upsert(rows.slice(i, i + BULK_UPSERT_CHUNK), { onConflict: 'user_id,external_id' });
      if (error) throw error;
    }
    return rows.length;
  }

  async getFitnessSettings(userId: string): Promise<FitnessSettings> {
    const { data, error } = await this.admin
      .from('fitness_settings')
      .select('daily_step_goal')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    return data ? { dailyStepGoal: Number(data.daily_step_goal) } : { ...DEFAULT_FITNESS_SETTINGS };
  }

  async upsertFitnessSettings(userId: string, settings: FitnessSettings): Promise<FitnessSettings> {
    const { data, error } = await this.admin
      .from('fitness_settings')
      .upsert(
        {
          user_id: userId,
          daily_step_goal: settings.dailyStepGoal,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )
      .select('daily_step_goal')
      .single();
    if (error) throw error;
    return { dailyStepGoal: Number(data.daily_step_goal) };
  }

  async getCycleSettings(userId: string): Promise<CycleSettings> {
    const { data, error } = await this.admin
      .from('cycle_settings')
      .select('tracking_enabled, avg_cycle_length, avg_period_length, consent_accepted_at')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return { ...DEFAULT_CYCLE_SETTINGS };
    return {
      trackingEnabled: Boolean(data.tracking_enabled),
      avgCycleLength: Number(data.avg_cycle_length || 28),
      avgPeriodLength: Number(data.avg_period_length || 5),
      consentAcceptedAt: data.consent_accepted_at ? String(data.consent_accepted_at) : null,
    };
  }

  async upsertCycleSettings(userId: string, settings: CycleSettings): Promise<CycleSettings> {
    const { data, error } = await this.admin
      .from('cycle_settings')
      .upsert(
        {
          user_id: userId,
          tracking_enabled: settings.trackingEnabled,
          avg_cycle_length: settings.avgCycleLength,
          avg_period_length: settings.avgPeriodLength,
          consent_accepted_at: settings.consentAcceptedAt,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )
      .select('tracking_enabled, avg_cycle_length, avg_period_length, consent_accepted_at')
      .single();
    if (error) throw error;
    return {
      trackingEnabled: Boolean(data.tracking_enabled),
      avgCycleLength: Number(data.avg_cycle_length),
      avgPeriodLength: Number(data.avg_period_length),
      consentAcceptedAt: data.consent_accepted_at ? String(data.consent_accepted_at) : null,
    };
  }

  async listCycleLogs(userId: string): Promise<CycleLog[]> {
    const { data, error } = await this.admin
      .from('cycle_logs')
      .select('id, period_start_date, period_end_date, notes_ciphertext, source, created_at')
      .eq('user_id', userId)
      .order('period_start_date', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => ({
      id: String(row.id),
      periodStartDate: String(row.period_start_date),
      periodEndDate: row.period_end_date ? String(row.period_end_date) : null,
      notes: decryptCycleNoteSafe(row.notes_ciphertext as string | null, this.encryptionKey),
      source: row.source === 'huawei_api' ? ('huawei_api' as const) : ('manual' as const),
      createdAt: String(row.created_at),
    }));
  }

  async upsertCycleLog(
    userId: string,
    input: {
      periodStartDate: string;
      periodEndDate?: string | null;
      notes?: string;
      source?: 'manual' | 'huawei_api';
    }
  ): Promise<CycleLog> {
    const trimmedNotes = input.notes?.trim() || '';
    const notesCiphertext = trimmedNotes ? encryptText(trimmedNotes, this.encryptionKey) : null;

    const { data, error } = await this.admin
      .from('cycle_logs')
      .upsert(
        {
          user_id: userId,
          period_start_date: input.periodStartDate,
          period_end_date: input.periodEndDate ?? null,
          notes_ciphertext: notesCiphertext,
          source: input.source ?? 'manual',
        },
        { onConflict: 'user_id,period_start_date' }
      )
      .select('id, period_start_date, period_end_date, notes_ciphertext, source, created_at')
      .single();
    if (error) throw error;
    return {
      id: String(data.id),
      periodStartDate: String(data.period_start_date),
      periodEndDate: data.period_end_date ? String(data.period_end_date) : null,
      notes: decryptCycleNoteSafe(data.notes_ciphertext as string | null, this.encryptionKey),
      source: data.source === 'huawei_api' ? 'huawei_api' : 'manual',
      createdAt: String(data.created_at),
    };
  }

  // ---------------------------------------------------------------------------
  // Meals (ADR-063)
  // ---------------------------------------------------------------------------
  private static mapMeal(row: Record<string, unknown>): PlannedMeal {
    return {
      id: String(row.id),
      date: String(row.meal_date),
      slot: String(row.slot) as MealSlot,
      title: String(row.title),
    };
  }

  private static mapGrocery(row: Record<string, unknown>): GroceryItem {
    return {
      id: String(row.id),
      name: String(row.name),
      priceCentavos: Number(row.price_centavos ?? 0),
      bought: Boolean(row.bought),
      sortOrder: Number(row.sort_order ?? 0),
    };
  }

  async listMealPlans(userId: string, fromDate: string, toDate: string): Promise<PlannedMeal[]> {
    const { data, error } = await this.admin
      .from('meal_plans')
      .select('*')
      .eq('user_id', userId)
      .gte('meal_date', fromDate)
      .lte('meal_date', toDate)
      .order('meal_date');
    if (error) throw error;
    return (data ?? []).map((r) => SupabaseLifeStore.mapMeal(r));
  }

  async setMealPlan(
    userId: string,
    date: string,
    slot: MealSlot,
    title: string
  ): Promise<PlannedMeal | null> {
    if (!title) {
      const { error } = await this.admin
        .from('meal_plans')
        .delete()
        .eq('user_id', userId)
        .eq('meal_date', date)
        .eq('slot', slot);
      if (error) throw error;
      return null;
    }
    const { data, error } = await this.admin
      .from('meal_plans')
      .upsert(
        { user_id: userId, meal_date: date, slot, title, updated_at: new Date().toISOString() },
        { onConflict: 'user_id,meal_date,slot' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return SupabaseLifeStore.mapMeal(data);
  }

  async listGroceries(userId: string): Promise<GroceryItem[]> {
    const { data, error } = await this.admin
      .from('grocery_items')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order')
      .order('created_at');
    if (error) throw error;
    return (data ?? []).map((r) => SupabaseLifeStore.mapGrocery(r));
  }

  async addGrocery(
    userId: string,
    input: { name: string; priceCentavos: number }
  ): Promise<GroceryItem> {
    const { count } = await this.admin
      .from('grocery_items')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId);
    const { data, error } = await this.admin
      .from('grocery_items')
      .insert({
        user_id: userId,
        name: input.name,
        price_centavos: input.priceCentavos,
        sort_order: count ?? 0,
      })
      .select('*')
      .single();
    if (error) throw error;
    return SupabaseLifeStore.mapGrocery(data);
  }

  async updateGrocery(
    userId: string,
    id: string,
    patch: { name?: string; priceCentavos?: number; bought?: boolean }
  ): Promise<GroceryItem | null> {
    const row: Record<string, unknown> = {};
    if (patch.name !== undefined) row.name = patch.name;
    if (patch.priceCentavos !== undefined) row.price_centavos = patch.priceCentavos;
    if (patch.bought !== undefined) row.bought = patch.bought;
    const { data, error } = await this.admin
      .from('grocery_items')
      .update(row)
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? SupabaseLifeStore.mapGrocery(data) : null;
  }

  async deleteGrocery(userId: string, id: string): Promise<boolean> {
    const { data, error } = await this.admin
      .from('grocery_items')
      .delete()
      .eq('id', id)
      .eq('user_id', userId)
      .select('id');
    if (error) throw error;
    return (data ?? []).length > 0;
  }

  async clearBoughtGroceries(userId: string): Promise<number> {
    const { data, error } = await this.admin
      .from('grocery_items')
      .delete()
      .eq('user_id', userId)
      .eq('bought', true)
      .select('id');
    if (error) throw error;
    return (data ?? []).length;
  }

  // ---------------------------------------------------------------------------
  // Planner routines (ADR-056)
  // ---------------------------------------------------------------------------
  async listRoutines(userId: string, date: string): Promise<Routine[]> {
    const [r, i, c] = await Promise.all([
      this.admin
        .from('routines')
        .select('*')
        .eq('user_id', userId)
        .order('sort_order')
        .order('created_at'),
      this.admin
        .from('routine_items')
        .select('*')
        .eq('user_id', userId)
        .order('sort_order')
        .order('created_at'),
      this.admin
        .from('routine_item_checks')
        .select('item_id')
        .eq('user_id', userId)
        .eq('check_date', date),
    ]);
    if (r.error) throw r.error;
    if (i.error) throw i.error;
    if (c.error) throw c.error;
    const done = new Set((c.data ?? []).map((x) => String((x as { item_id: string }).item_id)));
    return (r.data ?? []).map((row) => ({
      id: String(row.id),
      name: String(row.name),
      icon: String(row.icon),
      sortOrder: Number(row.sort_order),
      items: (i.data ?? [])
        .filter((it) => String(it.routine_id) === String(row.id))
        .map((it) => ({
          id: String(it.id),
          title: String(it.title),
          sortOrder: Number(it.sort_order),
          done: done.has(String(it.id)),
        })),
    }));
  }

  async seedRoutines(userId: string, date: string): Promise<Routine[]> {
    const { error } = await this.admin.from('routines').insert([
      { user_id: userId, name: 'Morning routine', icon: 'sun', sort_order: 0 },
      { user_id: userId, name: 'Night routine', icon: 'moon', sort_order: 1 },
    ]);
    if (error) throw error;
    return this.listRoutines(userId, date);
  }

  async createRoutine(userId: string, input: { name: string; icon: string }): Promise<Routine> {
    const { count } = await this.admin
      .from('routines')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId);
    const { data, error } = await this.admin
      .from('routines')
      .insert({ user_id: userId, name: input.name, icon: input.icon, sort_order: count ?? 0 })
      .select('*')
      .single();
    if (error) throw error;
    return {
      id: String(data.id),
      name: String(data.name),
      icon: String(data.icon),
      sortOrder: Number(data.sort_order),
      items: [],
    };
  }

  async updateRoutine(
    userId: string,
    id: string,
    patch: { name?: string; icon?: string }
  ): Promise<boolean> {
    const { data, error } = await this.admin
      .from('routines')
      .update(patch)
      .eq('id', id)
      .eq('user_id', userId)
      .select('id');
    if (error) throw error;
    return (data ?? []).length > 0;
  }

  async deleteRoutine(userId: string, id: string): Promise<boolean> {
    const { data, error } = await this.admin
      .from('routines')
      .delete()
      .eq('id', id)
      .eq('user_id', userId)
      .select('id');
    if (error) throw error;
    return (data ?? []).length > 0;
  }

  async addRoutineItem(userId: string, routineId: string, title: string): Promise<boolean> {
    const { data: owner } = await this.admin
      .from('routines')
      .select('id')
      .eq('id', routineId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!owner) return false;
    const { count } = await this.admin
      .from('routine_items')
      .select('id', { count: 'exact', head: true })
      .eq('routine_id', routineId);
    const { error } = await this.admin
      .from('routine_items')
      .insert({ user_id: userId, routine_id: routineId, title, sort_order: count ?? 0 });
    if (error) throw error;
    return true;
  }

  async updateRoutineItem(userId: string, itemId: string, title: string): Promise<boolean> {
    const { data, error } = await this.admin
      .from('routine_items')
      .update({ title })
      .eq('id', itemId)
      .eq('user_id', userId)
      .select('id');
    if (error) throw error;
    return (data ?? []).length > 0;
  }

  async deleteRoutineItem(userId: string, itemId: string): Promise<boolean> {
    const { data, error } = await this.admin
      .from('routine_items')
      .delete()
      .eq('id', itemId)
      .eq('user_id', userId)
      .select('id');
    if (error) throw error;
    return (data ?? []).length > 0;
  }

  async setRoutineItemCheck(
    userId: string,
    itemId: string,
    date: string,
    done: boolean
  ): Promise<boolean> {
    const { data: owner } = await this.admin
      .from('routine_items')
      .select('id')
      .eq('id', itemId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!owner) return false;
    if (done) {
      const { error } = await this.admin
        .from('routine_item_checks')
        .upsert(
          { user_id: userId, item_id: itemId, check_date: date },
          { onConflict: 'item_id,check_date' }
        );
      if (error) throw error;
    } else {
      const { error } = await this.admin
        .from('routine_item_checks')
        .delete()
        .eq('user_id', userId)
        .eq('item_id', itemId)
        .eq('check_date', date);
      if (error) throw error;
    }
    return true;
  }

  async listActivityCategories(userId: string): Promise<ActivityCategory[]> {
    const { data, error } = await this.admin
      .from('activity_categories')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data || []).map((r) => mapActivityCategoryRow(r as Record<string, unknown>));
  }

  async seedActivityCategories(userId: string): Promise<ActivityCategory[]> {
    const existing = await this.listActivityCategories(userId);
    const have = new Set(existing.map((c) => c.name.toLowerCase()));
    const rows = DEFAULT_ACTIVITY_CATEGORIES.filter((c) => !have.has(c.name.toLowerCase())).map(
      (c, i) => ({
        user_id: userId,
        name: c.name,
        color: c.color,
        life_area: c.lifeArea,
        sort_order: existing.length + i,
      })
    );
    if (rows.length > 0) {
      const { error } = await this.admin.from('activity_categories').insert(rows);
      // 23505: a parallel request seeded first — fine.
      if (error && error.code !== '23505') throw error;
    }
    return this.listActivityCategories(userId);
  }

  async createActivityCategory(
    userId: string,
    input: ActivityCategoryInput
  ): Promise<ActivityCategory> {
    const existing = await this.listActivityCategories(userId);
    const { data, error } = await this.admin
      .from('activity_categories')
      .insert({
        user_id: userId,
        name: input.name,
        color: input.color,
        life_area: input.lifeArea,
        sort_order: existing.length,
      })
      .select('*')
      .single();
    if (error) throw error;
    return mapActivityCategoryRow(data as Record<string, unknown>);
  }

  async updateActivityCategory(
    userId: string,
    id: string,
    patch: Partial<ActivityCategoryInput> & { isArchived?: boolean; sortOrder?: number }
  ): Promise<ActivityCategory | null> {
    const { data: before } = await this.admin
      .from('activity_categories')
      .select('name')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (!before) return null;
    const payload: Record<string, unknown> = {};
    if (patch.name !== undefined) payload.name = patch.name;
    if (patch.color !== undefined) payload.color = patch.color;
    if (patch.lifeArea !== undefined) payload.life_area = patch.lifeArea;
    if (patch.isArchived !== undefined) payload.is_archived = patch.isArchived;
    if (patch.sortOrder !== undefined) payload.sort_order = patch.sortOrder;
    const { data, error } = await this.admin
      .from('activity_categories')
      .update(payload)
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    // Renaming carries every task, habit and time block along, so counts are never split.
    const oldName = String(before.name);
    if (data && patch.name !== undefined && patch.name !== oldName) {
      for (const table of ['tasks', 'habits', 'time_blocks']) {
        const { error: renameError } = await this.admin
          .from(table)
          .update({ category: patch.name })
          .eq('user_id', userId)
          .eq('category', oldName);
        if (renameError) throw renameError;
      }
    }
    return data ? mapActivityCategoryRow(data as Record<string, unknown>) : null;
  }

  async listMovementDays(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<HuaweiMovementDay[]> {
    const { data, error } = await this.admin
      .from('daily_movement')
      .select('*')
      .eq('user_id', userId)
      .gte('log_date', fromDate)
      .lte('log_date', toDate)
      .order('log_date', { ascending: true });
    if (error) throw error;
    const n = (v: unknown) => (v == null ? null : Number(v));
    return (data || []).map((row) => ({
      logDate: String(row.log_date),
      steps: n(row.steps),
      distanceMeters: n(row.distance_meters),
      activeCalories: n(row.active_calories),
      activeMinutes: n(row.active_minutes),
      activeHours: n(row.active_hours),
      stepsGoal: n(row.steps_goal),
      activeCaloriesGoal: n(row.active_calories_goal),
      activeMinutesGoal: n(row.active_minutes_goal),
      activeHoursGoal: n(row.active_hours_goal),
    }));
  }

  async upsertMovementDays(userId: string, days: HuaweiMovementDay[]): Promise<number> {
    const rows = days.map((d) => ({
      user_id: userId,
      log_date: d.logDate,
      steps: d.steps,
      distance_meters: d.distanceMeters,
      active_calories: d.activeCalories,
      active_minutes: d.activeMinutes,
      active_hours: d.activeHours,
      steps_goal: d.stepsGoal,
      active_calories_goal: d.activeCaloriesGoal,
      active_minutes_goal: d.activeMinutesGoal,
      active_hours_goal: d.activeHoursGoal,
      source: 'huawei_api',
      updated_at: new Date().toISOString(),
    }));
    for (let i = 0; i < rows.length; i += BULK_UPSERT_CHUNK) {
      const { error } = await this.admin
        .from('daily_movement')
        .upsert(rows.slice(i, i + BULK_UPSERT_CHUNK), { onConflict: 'user_id,log_date' });
      if (error) throw error;
    }
    return rows.length;
  }

  async deleteCycleLog(userId: string, logId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('cycle_logs')
      .delete({ count: 'exact' })
      .eq('id', logId)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async saveAiEnergyInsight(
    userId: string,
    input: {
      kind: 'day_plan' | 'pattern_report';
      windowStart: string;
      windowEnd: string;
      payload: Record<string, unknown>;
    }
  ): Promise<StoredAiInsight> {
    const { data, error } = await this.admin
      .from('ai_energy_insights')
      .insert({
        user_id: userId,
        kind: input.kind,
        window_start: input.windowStart,
        window_end: input.windowEnd,
        payload: input.payload,
        applied: false,
      })
      .select('*')
      .single();
    if (error) throw error;
    return {
      id: String(data.id),
      kind: data.kind as 'day_plan' | 'pattern_report',
      windowStart: String(data.window_start),
      windowEnd: String(data.window_end),
      payload: (data.payload as Record<string, unknown>) ?? {},
      applied: Boolean(data.applied),
      createdAt: String(data.created_at),
    };
  }

  async getLatestAiEnergyInsight(
    userId: string,
    kind: 'day_plan' | 'pattern_report'
  ): Promise<StoredAiInsight | null> {
    const { data, error } = await this.admin
      .from('ai_energy_insights')
      .select('*')
      .eq('user_id', userId)
      .eq('kind', kind)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      id: String(data.id),
      kind: data.kind as 'day_plan' | 'pattern_report',
      windowStart: String(data.window_start),
      windowEnd: String(data.window_end),
      payload: (data.payload as Record<string, unknown>) ?? {},
      applied: Boolean(data.applied),
      createdAt: String(data.created_at),
    };
  }

  private mapProjectRow(row: Record<string, unknown>): PlannerProject {
    return {
      id: String(row.id),
      title: String(row.title),
      lifeArea: (row.life_area as PlannerProject['lifeArea']) ?? 'growth',
      color: String(row.color || '#B85D43'),
      targetDate: row.target_date ? String(row.target_date) : null,
      status: (row.status as PlannerProject['status']) ?? 'active',
      sortOrder: Number(row.sort_order || 0),
      createdAt: String(row.created_at),
      goalId: row.goal_id ? String(row.goal_id) : null,
    };
  }

  /** A project may only link to one of the same user's goals (ADR-063). */
  private async assertOwnGoal(userId: string, goalId: string | null | undefined): Promise<void> {
    if (!goalId) return;
    const { data, error } = await this.admin
      .from('life_goals')
      .select('id')
      .eq('id', goalId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new ProjectGoalNotFoundError();
  }

  async listProjects(userId: string): Promise<PlannerProject[]> {
    const { data, error } = await this.admin
      .from('projects')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => this.mapProjectRow(row as Record<string, unknown>));
  }

  async createProject(
    userId: string,
    input: Omit<PlannerProject, 'id' | 'createdAt' | 'sortOrder'>
  ): Promise<PlannerProject> {
    await this.assertOwnGoal(userId, input.goalId);
    const { data, error } = await this.admin
      .from('projects')
      .insert({
        user_id: userId,
        title: input.title,
        life_area: input.lifeArea,
        color: input.color,
        target_date: input.targetDate,
        status: input.status,
        goal_id: input.goalId ?? null,
      })
      .select('*')
      .single();
    if (error) throw error;
    return this.mapProjectRow(data as Record<string, unknown>);
  }

  async updateProject(
    userId: string,
    projectId: string,
    patch: Partial<Omit<PlannerProject, 'id' | 'createdAt'>>
  ): Promise<PlannerProject | null> {
    const updatePayload: Record<string, unknown> = {};
    if (patch.title !== undefined) updatePayload.title = patch.title;
    if (patch.lifeArea !== undefined) updatePayload.life_area = patch.lifeArea;
    if (patch.color !== undefined) updatePayload.color = patch.color;
    if (patch.targetDate !== undefined) updatePayload.target_date = patch.targetDate;
    if (patch.status !== undefined) updatePayload.status = patch.status;
    if (patch.sortOrder !== undefined) updatePayload.sort_order = patch.sortOrder;
    if (patch.goalId !== undefined) {
      await this.assertOwnGoal(userId, patch.goalId);
      updatePayload.goal_id = patch.goalId;
    }

    const { data, error } = await this.admin
      .from('projects')
      .update(updatePayload)
      .eq('id', projectId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? this.mapProjectRow(data as Record<string, unknown>) : null;
  }

  async deleteProject(userId: string, projectId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('projects')
      .delete({ count: 'exact' })
      .eq('id', projectId)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  private mapTaskRow(row: Record<string, unknown>): PlannerTask {
    return {
      id: String(row.id),
      projectId: row.project_id ? String(row.project_id) : null,
      title: String(row.title),
      category: String(row.category || 'General'),
      priority: (row.priority as PlannerTask['priority']) ?? 'medium',
      status: (row.status as PlannerTask['status']) ?? 'not_started',
      wasStartedBefore: Boolean(row.was_started_before),
      isTopThree: Boolean(row.is_top_three),
      scheduledDate: row.scheduled_date ? String(row.scheduled_date) : null,
      dueDate: row.due_date ? String(row.due_date) : null,
      estimatedMinutes: row.estimated_minutes != null ? Number(row.estimated_minutes) : null,
      completedAt: row.completed_at ? String(row.completed_at) : null,
      deferredFromWeek: row.deferred_from_week ? String(row.deferred_from_week) : null,
      sortOrder: Number(row.sort_order || 0),
      createdAt: String(row.created_at),
    };
  }

  async listTasks(userId: string): Promise<PlannerTask[]> {
    const { data, error } = await this.admin
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('is_top_three', { ascending: false })
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => this.mapTaskRow(row as Record<string, unknown>));
  }

  async createTask(
    userId: string,
    input: Omit<PlannerTask, 'id' | 'createdAt' | 'sortOrder'>
  ): Promise<PlannerTask> {
    const { data, error } = await this.admin
      .from('tasks')
      .insert({
        user_id: userId,
        project_id: input.projectId,
        title: input.title,
        category: input.category,
        priority: input.priority,
        status: input.status,
        was_started_before: input.wasStartedBefore,
        is_top_three: input.isTopThree,
        scheduled_date: input.scheduledDate,
        due_date: input.dueDate,
        estimated_minutes: input.estimatedMinutes,
        completed_at: input.completedAt,
        deferred_from_week: input.deferredFromWeek,
      })
      .select('*')
      .single();
    if (error) throw error;
    return this.mapTaskRow(data as Record<string, unknown>);
  }

  async updateTask(
    userId: string,
    taskId: string,
    patch: Partial<Omit<PlannerTask, 'id' | 'createdAt'>>
  ): Promise<PlannerTask | null> {
    const updatePayload: Record<string, unknown> = {};
    if (patch.projectId !== undefined) updatePayload.project_id = patch.projectId;
    if (patch.title !== undefined) updatePayload.title = patch.title;
    if (patch.category !== undefined) updatePayload.category = patch.category;
    if (patch.priority !== undefined) updatePayload.priority = patch.priority;
    if (patch.status !== undefined) updatePayload.status = patch.status;
    if (patch.wasStartedBefore !== undefined)
      updatePayload.was_started_before = patch.wasStartedBefore;
    if (patch.isTopThree !== undefined) updatePayload.is_top_three = patch.isTopThree;
    if (patch.scheduledDate !== undefined) updatePayload.scheduled_date = patch.scheduledDate;
    if (patch.dueDate !== undefined) updatePayload.due_date = patch.dueDate;
    if (patch.estimatedMinutes !== undefined)
      updatePayload.estimated_minutes = patch.estimatedMinutes;
    if (patch.completedAt !== undefined) updatePayload.completed_at = patch.completedAt;
    if (patch.deferredFromWeek !== undefined)
      updatePayload.deferred_from_week = patch.deferredFromWeek;
    if (patch.sortOrder !== undefined) updatePayload.sort_order = patch.sortOrder;

    const { data, error } = await this.admin
      .from('tasks')
      .update(updatePayload)
      .eq('id', taskId)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? this.mapTaskRow(data as Record<string, unknown>) : null;
  }

  async deleteTask(userId: string, taskId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('tasks')
      .update({ deleted_at: new Date().toISOString() }, { count: 'exact' })
      .eq('id', taskId)
      .eq('user_id', userId)
      .is('deleted_at', null);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  private mapDailyPlanRow(row: Record<string, unknown>): DailyPlan {
    return {
      id: String(row.id),
      planDate: String(row.plan_date),
      affirmation: String(row.affirmation || ''),
      hydrationTarget: Number(row.hydration_target || 8),
      hydrationCups: Number(row.hydration_cups || 0),
      dailyNotes: String(row.daily_notes || ''),
      eodWin: String(row.eod_win || ''),
      eodGratitude: String(row.eod_gratitude || ''),
      eodTomorrowPlan: String(row.eod_tomorrow_plan || ''),
      topFocus: String(row.top_focus || ''),
      updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
    };
  }

  async listDailyPlans(userId: string, fromDate: string, toDate: string): Promise<DailyPlan[]> {
    const { data, error } = await this.admin
      .from('daily_plans')
      .select('*')
      .eq('user_id', userId)
      .gte('plan_date', fromDate)
      .lte('plan_date', toDate);
    if (error) throw error;
    return (data || []).map((row) => this.mapDailyPlanRow(row as Record<string, unknown>));
  }

  async getDailyPlan(userId: string, planDate: string): Promise<DailyPlan> {
    const { data, error } = await this.admin
      .from('daily_plans')
      .select('*')
      .eq('user_id', userId)
      .eq('plan_date', planDate)
      .maybeSingle();
    if (error) throw error;
    if (data) return this.mapDailyPlanRow(data as Record<string, unknown>);
    return createEmptyDailyPlan(planDate, await this.waterGoalFor(userId));
  }

  /** The daily water goal chosen in first-use setup (ADR-040); 8 if none or unreadable. */
  private async waterGoalFor(userId: string): Promise<number> {
    const { data, error } = await this.admin
      .from('profiles')
      .select('water_goal_cups')
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return DEFAULT_WATER_GOAL;
    return normalizeWaterGoal((data as Record<string, unknown>).water_goal_cups);
  }

  async upsertDailyPlan(
    userId: string,
    planDate: string,
    patch: Partial<Omit<DailyPlan, 'id' | 'planDate' | 'updatedAt'>>
  ): Promise<DailyPlan> {
    const existing = await this.getDailyPlan(userId, planDate);
    const { data, error } = await this.admin
      .from('daily_plans')
      .upsert(
        {
          user_id: userId,
          plan_date: planDate,
          affirmation: patch.affirmation ?? existing.affirmation,
          hydration_target: patch.hydrationTarget ?? existing.hydrationTarget,
          hydration_cups: patch.hydrationCups ?? existing.hydrationCups,
          daily_notes: patch.dailyNotes ?? existing.dailyNotes,
          eod_win: patch.eodWin ?? existing.eodWin,
          eod_gratitude: patch.eodGratitude ?? existing.eodGratitude,
          eod_tomorrow_plan: patch.eodTomorrowPlan ?? existing.eodTomorrowPlan,
          top_focus: patch.topFocus ?? existing.topFocus,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,plan_date' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return this.mapDailyPlanRow(data as Record<string, unknown>);
  }

  private mapTimeBlockRow(row: Record<string, unknown>): TimeBlock {
    return {
      id: String(row.id),
      planDate: String(row.plan_date),
      taskId: row.task_id ? String(row.task_id) : null,
      title: String(row.title),
      lifeArea: (row.life_area as TimeBlock['lifeArea']) ?? null,
      category: row.category ? String(row.category) : null,
      priority: (row.priority as TimeBlock['priority']) ?? 'medium',
      startMinute: Number(row.start_minute),
      endMinute: Number(row.end_minute),
      color: String(row.color || '#B85D43'),
      source: (row.source as TimeBlock['source']) ?? 'manual',
      externalIcsUid: row.external_ics_uid ? String(row.external_ics_uid) : null,
      isCompleted: Boolean(row.is_completed),
    };
  }

  async listTimeBlocks(userId: string, fromDate: string, toDate: string): Promise<TimeBlock[]> {
    const { data, error } = await this.admin
      .from('time_blocks')
      .select('*')
      .eq('user_id', userId)
      .gte('plan_date', fromDate)
      .lte('plan_date', toDate)
      .order('plan_date', { ascending: true })
      .order('start_minute', { ascending: true });
    if (error) throw error;
    return (data || []).map((row) => this.mapTimeBlockRow(row as Record<string, unknown>));
  }

  async createTimeBlock(userId: string, input: Omit<TimeBlock, 'id'>): Promise<TimeBlock> {
    const { data, error } = await this.admin
      .from('time_blocks')
      .insert({
        user_id: userId,
        plan_date: input.planDate,
        task_id: input.taskId,
        title: input.title,
        life_area: input.lifeArea,
        category: input.category ?? null,
        priority: input.priority,
        start_minute: input.startMinute,
        end_minute: input.endMinute,
        color: input.color,
        source: input.source,
        external_ics_uid: input.externalIcsUid ?? null,
        is_completed: input.isCompleted,
      })
      .select('*')
      .single();
    if (error) throw error;
    return this.mapTimeBlockRow(data as Record<string, unknown>);
  }

  async updateTimeBlock(
    userId: string,
    blockId: string,
    patch: Partial<Omit<TimeBlock, 'id'>>
  ): Promise<TimeBlock | null> {
    const updatePayload: Record<string, unknown> = {};
    if (patch.planDate !== undefined) updatePayload.plan_date = patch.planDate;
    if (patch.taskId !== undefined) updatePayload.task_id = patch.taskId;
    if (patch.title !== undefined) updatePayload.title = patch.title;
    if (patch.lifeArea !== undefined) updatePayload.life_area = patch.lifeArea;
    if (patch.category !== undefined) updatePayload.category = patch.category;
    if (patch.priority !== undefined) updatePayload.priority = patch.priority;
    if (patch.startMinute !== undefined) updatePayload.start_minute = patch.startMinute;
    if (patch.endMinute !== undefined) updatePayload.end_minute = patch.endMinute;
    if (patch.color !== undefined) updatePayload.color = patch.color;
    if (patch.isCompleted !== undefined) updatePayload.is_completed = patch.isCompleted;

    const { data, error } = await this.admin
      .from('time_blocks')
      .update(updatePayload)
      .eq('id', blockId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? this.mapTimeBlockRow(data as Record<string, unknown>) : null;
  }

  async deleteTimeBlock(userId: string, blockId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('time_blocks')
      .delete({ count: 'exact' })
      .eq('id', blockId)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async upsertIcsTimeBlocks(
    userId: string,
    blocks: Array<Omit<TimeBlock, 'id'> & { externalIcsUid: string }>
  ): Promise<{ imported: number; skippedDuplicates: number; blocks: TimeBlock[] }> {
    if (blocks.length === 0) {
      return { imported: 0, skippedDuplicates: 0, blocks: [] };
    }
    const dates = blocks.map((b) => b.planDate).sort();
    const existing = await this.listTimeBlocks(userId, dates[0], dates[dates.length - 1]);
    const existingKeys = new Set(
      existing
        .filter((b) => Boolean(b.externalIcsUid))
        .map((b) => `${b.planDate}::${b.externalIcsUid}`)
    );

    const toInsert = blocks.filter((b) => !existingKeys.has(`${b.planDate}::${b.externalIcsUid}`));
    const skippedDuplicates = blocks.length - toInsert.length;
    if (toInsert.length === 0) {
      return { imported: 0, skippedDuplicates, blocks: [] };
    }

    const { data, error } = await this.admin
      .from('time_blocks')
      .insert(
        toInsert.map((input) => ({
          user_id: userId,
          plan_date: input.planDate,
          task_id: null,
          title: input.title,
          life_area: input.lifeArea,
          priority: input.priority,
          start_minute: input.startMinute,
          end_minute: input.endMinute,
          color: input.color,
          source: 'ics_import',
          external_ics_uid: input.externalIcsUid,
          is_completed: false,
        }))
      )
      .select('*');
    if (error) throw error;
    const created = (data || []).map((row) => this.mapTimeBlockRow(row as Record<string, unknown>));
    return { imported: created.length, skippedDuplicates, blocks: created };
  }

  private mapFocusSessionRow(row: Record<string, unknown>): FocusSessionRecord {
    return {
      id: String(row.id),
      sessionDate: String(row.session_date),
      timeBlockId: row.time_block_id ? String(row.time_block_id) : null,
      taskId: row.task_id ? String(row.task_id) : null,
      label: String(row.label || 'Focus block'),
      category:
        row.category === 'studies' || row.category === 'work' || row.category === 'learning'
          ? row.category
          : null,
      durationSeconds: Number(row.duration_seconds || 0),
      startedAt: String(row.started_at || row.created_at || new Date().toISOString()),
      endedAt: String(row.ended_at || row.created_at || new Date().toISOString()),
    };
  }

  async listFocusSessions(userId: string, sessionDate: string): Promise<FocusSessionRecord[]> {
    const { data, error } = await this.admin
      .from('focus_sessions')
      .select('*')
      .eq('user_id', userId)
      .eq('session_date', sessionDate)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => this.mapFocusSessionRow(row as Record<string, unknown>));
  }

  async listFocusSessionsRange(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<FocusSessionRecord[]> {
    const { data, error } = await this.admin
      .from('focus_sessions')
      .select('*')
      .eq('user_id', userId)
      .gte('session_date', fromDate)
      .lte('session_date', toDate)
      .order('session_date', { ascending: true });
    if (error) throw error;
    return (data || []).map((row) => this.mapFocusSessionRow(row as Record<string, unknown>));
  }

  async createFocusSession(
    userId: string,
    input: Omit<FocusSessionRecord, 'id'>
  ): Promise<FocusSessionRecord> {
    const { data, error } = await this.admin
      .from('focus_sessions')
      .insert({
        user_id: userId,
        session_date: input.sessionDate,
        time_block_id: input.timeBlockId,
        task_id: input.taskId,
        label: input.label,
        category: input.category ?? null,
        duration_seconds: input.durationSeconds,
        started_at: input.startedAt,
        ended_at: input.endedAt,
      })
      .select('*')
      .single();
    if (error) throw error;
    return this.mapFocusSessionRow(data as Record<string, unknown>);
  }

  async deleteFocusSession(userId: string, sessionId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('focus_sessions')
      .delete({ count: 'exact' })
      .eq('id', sessionId)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async getHealthSyncToken(userId: string): Promise<StoredHealthSyncToken | null> {
    const { data, error } = await this.admin
      .from('health_sync_tokens')
      .select('*')
      .eq('user_id', userId)
      .is('revoked_at', null)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const row = data as Record<string, unknown>;
    return {
      userId: String(row.user_id),
      tokenHash: String(row.token_hash),
      tokenPrefix: String(row.token_prefix),
      lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : null,
      createdAt: String(row.created_at),
    };
  }

  async saveHealthSyncToken(
    userId: string,
    tokenHash: string,
    tokenPrefix: string
  ): Promise<StoredHealthSyncToken> {
    const now = new Date().toISOString();
    const { data, error } = await this.admin
      .from('health_sync_tokens')
      .upsert(
        {
          user_id: userId,
          token_hash: tokenHash,
          token_prefix: tokenPrefix,
          last_synced_at: null,
          created_at: now,
          revoked_at: null,
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();
    if (error) throw error;
    const row = data as Record<string, unknown>;
    return {
      userId: String(row.user_id),
      tokenHash: String(row.token_hash),
      tokenPrefix: String(row.token_prefix),
      lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : null,
      createdAt: String(row.created_at),
    };
  }

  async revokeHealthSyncToken(userId: string): Promise<void> {
    const { error } = await this.admin
      .from('health_sync_tokens')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', userId);
    if (error) throw error;
  }

  async findUserIdByHealthSyncTokenHash(tokenHash: string): Promise<string | null> {
    const { data, error } = await this.admin
      .from('health_sync_tokens')
      .select('user_id, token_hash')
      .eq('token_hash', tokenHash)
      .is('revoked_at', null)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const row = data as { user_id: string; token_hash: string };
    const expectedBuf = Buffer.from(row.token_hash, 'utf8');
    const actualBuf = Buffer.from(tokenHash, 'utf8');
    if (
      expectedBuf.length !== actualBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, actualBuf)
    ) {
      return null;
    }
    return String(row.user_id);
  }

  async touchHealthSyncLastSynced(userId: string): Promise<void> {
    const { error } = await this.admin
      .from('health_sync_tokens')
      .update({ last_synced_at: new Date().toISOString() })
      .eq('user_id', userId)
      .is('revoked_at', null);
    if (error) throw error;
  }

  private mapReviewRow(row: Record<string, unknown>): WeeklyReview {
    return {
      id: String(row.id),
      weekStart: String(row.week_start),
      resetDate: String(row.reset_date),
      status: (row.status as WeeklyReview['status']) ?? 'open',
      tasksCompletedCount: Number(row.tasks_completed_count || 0),
      tasksUnaccomplishedCount: Number(row.tasks_unaccomplished_count || 0),
      unaccomplishedItems: Array.isArray(row.unaccomplished_items)
        ? (row.unaccomplished_items as WeeklyReview['unaccomplishedItems'])
        : [],
      habitCompletionPct: Number(row.habit_completion_pct || 0),
      avgSleepMinutes: row.avg_sleep_minutes != null ? Number(row.avg_sleep_minutes) : null,
      topMood: row.top_mood ? String(row.top_mood) : null,
      totalSpentCentavos: Number(row.total_spent_centavos || 0),
      closingBalanceCentavos: Number(row.closing_balance_centavos || 0),
      nextWeekFocus: String(row.next_week_focus || ''),
      reflectionNote: String(row.reflection_note || ''),
      completedAt: row.completed_at ? String(row.completed_at) : null,
    };
  }

  async getWeeklyReview(userId: string, weekStart: string): Promise<WeeklyReview | null> {
    const { data, error } = await this.admin
      .from('weekly_reviews')
      .select('*')
      .eq('user_id', userId)
      .eq('week_start', weekStart)
      .maybeSingle();
    if (error) throw error;
    return data ? this.mapReviewRow(data as Record<string, unknown>) : null;
  }

  async listWeeklyReviews(userId: string, limit = 16): Promise<WeeklyReview[]> {
    const { data, error } = await this.admin
      .from('weekly_reviews')
      .select('*')
      .eq('user_id', userId)
      .order('week_start', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data || []).map((row) => this.mapReviewRow(row as Record<string, unknown>));
  }

  async upsertWeeklyReview(
    userId: string,
    review: Omit<WeeklyReview, 'id'>
  ): Promise<WeeklyReview> {
    const { data, error } = await this.admin
      .from('weekly_reviews')
      .upsert(
        {
          user_id: userId,
          week_start: review.weekStart,
          reset_date: review.resetDate,
          status: review.status,
          tasks_completed_count: review.tasksCompletedCount,
          tasks_unaccomplished_count: review.tasksUnaccomplishedCount,
          unaccomplished_items: review.unaccomplishedItems,
          habit_completion_pct: review.habitCompletionPct,
          avg_sleep_minutes: review.avgSleepMinutes,
          top_mood: review.topMood,
          total_spent_centavos: review.totalSpentCentavos,
          closing_balance_centavos: review.closingBalanceCentavos,
          next_week_focus: review.nextWeekFocus,
          reflection_note: review.reflectionNote,
          completed_at: review.completedAt,
        },
        { onConflict: 'user_id,week_start' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return this.mapReviewRow(data as Record<string, unknown>);
  }
}

/**
 * In-memory LifeStore for deterministic Vitest integration tests & local dev without service role key.
 * Still enforces AES-256-GCM encryption on stored cycle notes so tests verify real ciphertext handling!
 */
export class InMemoryLifeStore implements LifeStore {
  private readonly encryptionKey: string;
  private readonly energyLogs = new Map<string, DailyEnergyLog>(); // `${userId}:${date}`
  private readonly cycleSettings = new Map<string, CycleSettings>();
  public readonly rawCycleLogCiphertexts = new Map<string, string | null>();
  private readonly cycleLogs = new Map<
    string,
    Array<{
      userId: string;
      id: string;
      periodStartDate: string;
      periodEndDate: string | null;
      notesCiphertext: string | null;
      source: 'manual' | 'huawei_api';
      createdAt: string;
    }>
  >();
  private readonly movementDays = new Map<string, Map<string, HuaweiMovementDay>>();
  private readonly activityCategories = new Map<string, ActivityCategory[]>();
  private readonly aiInsights = new Map<string, StoredAiInsight[]>();
  private readonly projects = new Map<string, PlannerProject[]>();
  private readonly tasks = new Map<string, PlannerTask[]>();
  private readonly dailyPlans = new Map<string, DailyPlan>();
  private readonly timeBlocks = new Map<string, TimeBlock[]>();
  private readonly focusSessions = new Map<string, FocusSessionRecord[]>();
  private readonly healthSyncTokens = new Map<string, StoredHealthSyncToken>();
  private readonly weeklyReviews = new Map<string, WeeklyReview[]>();

  constructor(encryptionKey: string) {
    this.encryptionKey = encryptionKey;
  }

  async getDailyEnergyLog(userId: string, logDate: string): Promise<DailyEnergyLog | null> {
    return this.energyLogs.get(`${userId}:${logDate}`) ?? null;
  }

  async listDailyEnergyLogs(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<DailyEnergyLog[]> {
    const out: DailyEnergyLog[] = [];
    for (const [key, value] of this.energyLogs.entries()) {
      if (!key.startsWith(`${userId}:`)) continue;
      if (value.logDate >= fromDate && value.logDate <= toDate) {
        out.push(value);
      }
    }
    return out.sort((a, b) => (a.logDate < b.logDate ? 1 : -1));
  }

  async upsertDailyEnergyLog(
    userId: string,
    logDate: string,
    patch: Partial<Omit<DailyEnergyLog, 'id' | 'logDate' | 'updatedAt'>>
  ): Promise<DailyEnergyLog> {
    const key = `${userId}:${logDate}`;
    const existing = this.energyLogs.get(key);
    const updated: DailyEnergyLog = {
      id: existing?.id ?? crypto.randomUUID(),
      logDate,
      sleepMinutes:
        patch.sleepMinutes !== undefined ? patch.sleepMinutes : (existing?.sleepMinutes ?? null),
      bedtime: patch.bedtime !== undefined ? patch.bedtime : (existing?.bedtime ?? null),
      wakeTime: patch.wakeTime !== undefined ? patch.wakeTime : (existing?.wakeTime ?? null),
      sleepScore:
        patch.sleepScore !== undefined ? patch.sleepScore : (existing?.sleepScore ?? null),
      sleepStages:
        patch.sleepStages !== undefined ? patch.sleepStages : (existing?.sleepStages ?? null),
      restingHr: patch.restingHr !== undefined ? patch.restingHr : (existing?.restingHr ?? null),
      stressScore:
        patch.stressScore !== undefined ? patch.stressScore : (existing?.stressScore ?? null),
      steps: patch.steps !== undefined ? patch.steps : (existing?.steps ?? null),
      energyLevel:
        patch.energyLevel !== undefined ? patch.energyLevel : (existing?.energyLevel ?? null),
      recommendedCapacityMinutes:
        patch.recommendedCapacityMinutes !== undefined
          ? patch.recommendedCapacityMinutes
          : (existing?.recommendedCapacityMinutes ?? null),
      mood: patch.mood !== undefined ? patch.mood : (existing?.mood ?? null),
      weather: patch.weather !== undefined ? patch.weather : (existing?.weather ?? null),
      moodReflection:
        patch.moodReflection !== undefined
          ? patch.moodReflection
          : (existing?.moodReflection ?? ''),
      source: patch.source ?? existing?.source ?? 'manual',
      updatedAt: new Date().toISOString(),
    };
    this.energyLogs.set(key, updated);
    return updated;
  }

  private readonly fitnessActivities = new Map<string, FitnessActivity[]>();
  private readonly fitnessSettings = new Map<string, FitnessSettings>();

  private readonly calendarFeeds = new Map<string, string>(); // encrypted JSON, like the DB

  async getCalendarFeed(userId: string): Promise<StoredCalendarFeed | null> {
    const raw = this.calendarFeeds.get(userId);
    return raw ? (JSON.parse(decryptText(raw, this.encryptionKey)) as StoredCalendarFeed) : null;
  }

  async saveCalendarFeed(userId: string, feed: StoredCalendarFeed): Promise<StoredCalendarFeed> {
    this.calendarFeeds.set(userId, encryptText(JSON.stringify(feed), this.encryptionKey));
    return { ...feed };
  }

  async deleteCalendarFeed(userId: string): Promise<void> {
    this.calendarFeeds.delete(userId);
  }

  async upsertDailyEnergyLogsBulk(
    userId: string,
    entries: DailyEnergyLogBulkEntry[]
  ): Promise<number> {
    for (const { logDate, patch } of entries) {
      await this.upsertDailyEnergyLog(userId, logDate, patch);
    }
    return entries.length;
  }

  async listStepHistory(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<StepHistoryDay[]> {
    const logs = await this.listDailyEnergyLogs(userId, fromDate, toDate);
    return logs.filter((l) => l.steps != null).map((l) => ({ date: l.logDate, steps: l.steps }));
  }

  async listFitnessActivities(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<FitnessActivity[]> {
    return (this.fitnessActivities.get(userId) ?? [])
      .filter((a) => a.activityDate >= fromDate && a.activityDate <= toDate)
      .sort((a, b) => (a.startAt < b.startAt ? 1 : -1));
  }

  async upsertFitnessActivities(
    userId: string,
    items: Array<Omit<FitnessActivity, 'id'>>
  ): Promise<number> {
    const list = this.fitnessActivities.get(userId) ?? [];
    for (const item of items) {
      const idx = list.findIndex((a) => a.externalId === item.externalId);
      if (idx >= 0) list[idx] = { ...list[idx], ...item };
      else list.push({ id: crypto.randomUUID(), ...item });
    }
    this.fitnessActivities.set(userId, list);
    return items.length;
  }

  async getFitnessSettings(userId: string): Promise<FitnessSettings> {
    return this.fitnessSettings.get(userId) ?? { ...DEFAULT_FITNESS_SETTINGS };
  }

  async upsertFitnessSettings(userId: string, settings: FitnessSettings): Promise<FitnessSettings> {
    const saved = { ...settings };
    this.fitnessSettings.set(userId, saved);
    return saved;
  }

  async getCycleSettings(userId: string): Promise<CycleSettings> {
    return this.cycleSettings.get(userId) ?? { ...DEFAULT_CYCLE_SETTINGS };
  }

  async upsertCycleSettings(userId: string, settings: CycleSettings): Promise<CycleSettings> {
    const saved = { ...settings };
    this.cycleSettings.set(userId, saved);
    return saved;
  }

  async listCycleLogs(userId: string): Promise<CycleLog[]> {
    const list = this.cycleLogs.get(userId) ?? [];
    return [...list]
      .sort((a, b) => (a.periodStartDate < b.periodStartDate ? 1 : -1))
      .map((item) => ({
        id: item.id,
        periodStartDate: item.periodStartDate,
        periodEndDate: item.periodEndDate,
        notes: decryptCycleNoteSafe(item.notesCiphertext, this.encryptionKey),
        source: item.source,
        createdAt: item.createdAt,
      }));
  }

  async upsertCycleLog(
    userId: string,
    input: {
      periodStartDate: string;
      periodEndDate?: string | null;
      notes?: string;
      source?: 'manual' | 'huawei_api';
    }
  ): Promise<CycleLog> {
    const list = this.cycleLogs.get(userId) ?? [];
    const trimmedNotes = input.notes?.trim() || '';
    const notesCiphertext = trimmedNotes ? encryptText(trimmedNotes, this.encryptionKey) : null;
    const idx = list.findIndex((i) => i.periodStartDate === input.periodStartDate);
    const record = {
      userId,
      id: idx >= 0 ? list[idx].id : crypto.randomUUID(),
      periodStartDate: input.periodStartDate,
      periodEndDate: input.periodEndDate ?? null,
      notesCiphertext,
      source: input.source ?? ('manual' as const),
      createdAt: idx >= 0 ? list[idx].createdAt : new Date().toISOString(),
    };
    if (idx >= 0) {
      list[idx] = record;
    } else {
      list.push(record);
    }
    this.cycleLogs.set(userId, list);
    this.rawCycleLogCiphertexts.set(record.id, notesCiphertext);
    return {
      id: record.id,
      periodStartDate: record.periodStartDate,
      periodEndDate: record.periodEndDate,
      notes: decryptCycleNoteSafe(record.notesCiphertext, this.encryptionKey),
      source: record.source,
      createdAt: record.createdAt,
    };
  }

  // Planner routines (ADR-056)
  // Meals (ADR-063)
  private readonly mealPlans = new Map<string, PlannedMeal[]>();
  private readonly groceries = new Map<string, GroceryItem[]>();

  async listMealPlans(userId: string, fromDate: string, toDate: string): Promise<PlannedMeal[]> {
    return (this.mealPlans.get(userId) ?? [])
      .filter((m) => m.date >= fromDate && m.date <= toDate)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((m) => ({ ...m }));
  }

  async setMealPlan(
    userId: string,
    date: string,
    slot: MealSlot,
    title: string
  ): Promise<PlannedMeal | null> {
    const list = (this.mealPlans.get(userId) ?? []).filter(
      (m) => !(m.date === date && m.slot === slot)
    );
    let row: PlannedMeal | null = null;
    if (title) {
      row = { id: crypto.randomUUID(), date, slot, title };
      list.push(row);
    }
    this.mealPlans.set(userId, list);
    return row ? { ...row } : null;
  }

  async listGroceries(userId: string): Promise<GroceryItem[]> {
    return [...(this.groceries.get(userId) ?? [])]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((g) => ({ ...g }));
  }

  async addGrocery(
    userId: string,
    input: { name: string; priceCentavos: number }
  ): Promise<GroceryItem> {
    const list = this.groceries.get(userId) ?? [];
    const row: GroceryItem = {
      id: crypto.randomUUID(),
      ...input,
      bought: false,
      sortOrder: list.length,
    };
    list.push(row);
    this.groceries.set(userId, list);
    return { ...row };
  }

  async updateGrocery(
    userId: string,
    id: string,
    patch: { name?: string; priceCentavos?: number; bought?: boolean }
  ): Promise<GroceryItem | null> {
    const row = (this.groceries.get(userId) ?? []).find((g) => g.id === id);
    if (!row) return null;
    Object.assign(
      row,
      Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
    );
    return { ...row };
  }

  async deleteGrocery(userId: string, id: string): Promise<boolean> {
    const list = this.groceries.get(userId) ?? [];
    const next = list.filter((g) => g.id !== id);
    this.groceries.set(userId, next);
    return next.length !== list.length;
  }

  async clearBoughtGroceries(userId: string): Promise<number> {
    const list = this.groceries.get(userId) ?? [];
    const next = list.filter((g) => !g.bought);
    this.groceries.set(userId, next);
    return list.length - next.length;
  }

  private readonly routines = new Map<string, Array<Omit<Routine, 'items'>>>();
  private readonly routineItems = new Map<
    string,
    Array<{ id: string; routineId: string; title: string; sortOrder: number }>
  >();
  private readonly routineChecks = new Map<string, Set<string>>(); // userId → "itemId:date"

  async listRoutines(userId: string, date: string): Promise<Routine[]> {
    const checks = this.routineChecks.get(userId) ?? new Set<string>();
    const items = this.routineItems.get(userId) ?? [];
    return [...(this.routines.get(userId) ?? [])]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((r) => ({
        ...r,
        items: items
          .filter((i) => i.routineId === r.id)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((i) => ({
            id: i.id,
            title: i.title,
            sortOrder: i.sortOrder,
            done: checks.has(`${i.id}:${date}`),
          })),
      }));
  }

  async seedRoutines(userId: string, date: string): Promise<Routine[]> {
    this.routines.set(userId, [
      { id: crypto.randomUUID(), name: 'Morning routine', icon: 'sun', sortOrder: 0 },
      { id: crypto.randomUUID(), name: 'Night routine', icon: 'moon', sortOrder: 1 },
    ]);
    return this.listRoutines(userId, date);
  }

  async createRoutine(userId: string, input: { name: string; icon: string }): Promise<Routine> {
    const list = this.routines.get(userId) ?? [];
    const row = { id: crypto.randomUUID(), ...input, sortOrder: list.length };
    list.push(row);
    this.routines.set(userId, list);
    return { ...row, items: [] };
  }

  async updateRoutine(
    userId: string,
    id: string,
    patch: { name?: string; icon?: string }
  ): Promise<boolean> {
    const r = (this.routines.get(userId) ?? []).find((x) => x.id === id);
    if (!r) return false;
    Object.assign(r, patch);
    return true;
  }

  async deleteRoutine(userId: string, id: string): Promise<boolean> {
    const list = this.routines.get(userId) ?? [];
    const next = list.filter((x) => x.id !== id);
    if (next.length === list.length) return false;
    this.routines.set(userId, next);
    this.routineItems.set(
      userId,
      (this.routineItems.get(userId) ?? []).filter((i) => i.routineId !== id)
    );
    return true;
  }

  async addRoutineItem(userId: string, routineId: string, title: string): Promise<boolean> {
    if (!(this.routines.get(userId) ?? []).some((r) => r.id === routineId)) return false;
    const items = this.routineItems.get(userId) ?? [];
    items.push({
      id: crypto.randomUUID(),
      routineId,
      title,
      sortOrder: items.filter((i) => i.routineId === routineId).length,
    });
    this.routineItems.set(userId, items);
    return true;
  }

  async updateRoutineItem(userId: string, itemId: string, title: string): Promise<boolean> {
    const it = (this.routineItems.get(userId) ?? []).find((i) => i.id === itemId);
    if (!it) return false;
    it.title = title;
    return true;
  }

  async deleteRoutineItem(userId: string, itemId: string): Promise<boolean> {
    const items = this.routineItems.get(userId) ?? [];
    const next = items.filter((i) => i.id !== itemId);
    if (next.length === items.length) return false;
    this.routineItems.set(userId, next);
    return true;
  }

  async setRoutineItemCheck(
    userId: string,
    itemId: string,
    date: string,
    done: boolean
  ): Promise<boolean> {
    if (!(this.routineItems.get(userId) ?? []).some((i) => i.id === itemId)) return false;
    const set = this.routineChecks.get(userId) ?? new Set<string>();
    if (done) set.add(`${itemId}:${date}`);
    else set.delete(`${itemId}:${date}`);
    this.routineChecks.set(userId, set);
    return true;
  }

  async listActivityCategories(userId: string): Promise<ActivityCategory[]> {
    return [...(this.activityCategories.get(userId) ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder
    );
  }

  async seedActivityCategories(userId: string): Promise<ActivityCategory[]> {
    const list = this.activityCategories.get(userId) ?? [];
    for (const c of DEFAULT_ACTIVITY_CATEGORIES) {
      if (list.some((x) => x.name.toLowerCase() === c.name.toLowerCase())) continue;
      list.push({ id: crypto.randomUUID(), ...c, sortOrder: list.length, isArchived: false });
    }
    this.activityCategories.set(userId, list);
    return this.listActivityCategories(userId);
  }

  async createActivityCategory(
    userId: string,
    input: ActivityCategoryInput
  ): Promise<ActivityCategory> {
    const list = this.activityCategories.get(userId) ?? [];
    if (list.some((x) => x.name.toLowerCase() === input.name.toLowerCase())) {
      throw Object.assign(new Error('duplicate'), { code: '23505' });
    }
    const row: ActivityCategory = {
      id: crypto.randomUUID(),
      ...input,
      sortOrder: list.length,
      isArchived: false,
    };
    list.push(row);
    this.activityCategories.set(userId, list);
    return row;
  }

  async updateActivityCategory(
    userId: string,
    id: string,
    patch: Partial<ActivityCategoryInput> & { isArchived?: boolean; sortOrder?: number }
  ): Promise<ActivityCategory | null> {
    const list = this.activityCategories.get(userId) ?? [];
    const idx = list.findIndex((c) => c.id === id);
    if (idx < 0) return null;
    const oldName = list[idx].name;
    list[idx] = { ...list[idx], ...patch };
    if (patch.name !== undefined && patch.name !== oldName) {
      for (const t of this.tasks.get(userId) ?? [])
        if (t.category === oldName) t.category = patch.name;
      for (const b of this.timeBlocks.get(userId) ?? [])
        if (b.category === oldName) b.category = patch.name;
    }
    return list[idx];
  }

  async listMovementDays(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<HuaweiMovementDay[]> {
    return [...(this.movementDays.get(userId)?.values() ?? [])]
      .filter((d) => d.logDate >= fromDate && d.logDate <= toDate)
      .sort((a, b) => a.logDate.localeCompare(b.logDate));
  }

  async upsertMovementDays(userId: string, days: HuaweiMovementDay[]): Promise<number> {
    const map = this.movementDays.get(userId) ?? new Map<string, HuaweiMovementDay>();
    for (const d of days) map.set(d.logDate, { ...d });
    this.movementDays.set(userId, map);
    return days.length;
  }

  async deleteCycleLog(userId: string, logId: string): Promise<boolean> {
    const list = this.cycleLogs.get(userId) ?? [];
    const next = list.filter((i) => i.id !== logId);
    if (next.length === list.length) return false;
    this.cycleLogs.set(userId, next);
    this.rawCycleLogCiphertexts.delete(logId);
    return true;
  }

  async saveAiEnergyInsight(
    userId: string,
    input: {
      kind: 'day_plan' | 'pattern_report';
      windowStart: string;
      windowEnd: string;
      payload: Record<string, unknown>;
    }
  ): Promise<StoredAiInsight> {
    const list = this.aiInsights.get(userId) ?? [];
    const insight: StoredAiInsight = {
      id: crypto.randomUUID(),
      kind: input.kind,
      windowStart: input.windowStart,
      windowEnd: input.windowEnd,
      payload: input.payload,
      applied: false,
      createdAt: new Date().toISOString(),
    };
    list.unshift(insight);
    this.aiInsights.set(userId, list);
    return insight;
  }

  async getLatestAiEnergyInsight(
    userId: string,
    kind: 'day_plan' | 'pattern_report'
  ): Promise<StoredAiInsight | null> {
    const list = this.aiInsights.get(userId) ?? [];
    return list.find((i) => i.kind === kind) ?? null;
  }

  async listProjects(userId: string): Promise<PlannerProject[]> {
    return [...(this.projects.get(userId) ?? [])];
  }

  async createProject(
    userId: string,
    input: Omit<PlannerProject, 'id' | 'createdAt' | 'sortOrder'>
  ): Promise<PlannerProject> {
    const list = this.projects.get(userId) ?? [];
    const project: PlannerProject = {
      ...input,
      id: crypto.randomUUID(),
      sortOrder: list.length,
      createdAt: new Date().toISOString(),
    };
    list.push(project);
    this.projects.set(userId, list);
    return project;
  }

  async updateProject(
    userId: string,
    projectId: string,
    patch: Partial<Omit<PlannerProject, 'id' | 'createdAt'>>
  ): Promise<PlannerProject | null> {
    const list = this.projects.get(userId) ?? [];
    const idx = list.findIndex((p) => p.id === projectId);
    if (idx < 0) return null;
    list[idx] = { ...list[idx], ...patch };
    return list[idx];
  }

  async deleteProject(userId: string, projectId: string): Promise<boolean> {
    const list = this.projects.get(userId) ?? [];
    const next = list.filter((p) => p.id !== projectId);
    if (next.length === list.length) return false;
    this.projects.set(userId, next);
    return true;
  }

  async listTasks(userId: string): Promise<PlannerTask[]> {
    return [...(this.tasks.get(userId) ?? [])];
  }

  async createTask(
    userId: string,
    input: Omit<PlannerTask, 'id' | 'createdAt' | 'sortOrder'>
  ): Promise<PlannerTask> {
    const list = this.tasks.get(userId) ?? [];
    const task: PlannerTask = {
      ...input,
      id: crypto.randomUUID(),
      sortOrder: list.length,
      createdAt: new Date().toISOString(),
    };
    list.unshift(task);
    this.tasks.set(userId, list);
    return task;
  }

  async updateTask(
    userId: string,
    taskId: string,
    patch: Partial<Omit<PlannerTask, 'id' | 'createdAt'>>
  ): Promise<PlannerTask | null> {
    const list = this.tasks.get(userId) ?? [];
    const idx = list.findIndex((t) => t.id === taskId);
    if (idx < 0) return null;
    list[idx] = { ...list[idx], ...patch };
    return list[idx];
  }

  async deleteTask(userId: string, taskId: string): Promise<boolean> {
    const list = this.tasks.get(userId) ?? [];
    const next = list.filter((t) => t.id !== taskId);
    if (next.length === list.length) return false;
    this.tasks.set(userId, next);
    return true;
  }

  async listDailyPlans(userId: string, fromDate: string, toDate: string): Promise<DailyPlan[]> {
    return [...this.dailyPlans.entries()]
      .filter(
        ([k, p]) => k.startsWith(`${userId}:`) && p.planDate >= fromDate && p.planDate <= toDate
      )
      .map(([, p]) => p);
  }

  /** Water goal per user, standing in for profiles.water_goal_cups in tests. */
  readonly waterGoals = new Map<string, number>();

  async getDailyPlan(userId: string, planDate: string): Promise<DailyPlan> {
    return (
      this.dailyPlans.get(`${userId}:${planDate}`) ??
      createEmptyDailyPlan(planDate, normalizeWaterGoal(this.waterGoals.get(userId)))
    );
  }

  async upsertDailyPlan(
    userId: string,
    planDate: string,
    patch: Partial<Omit<DailyPlan, 'id' | 'planDate' | 'updatedAt'>>
  ): Promise<DailyPlan> {
    const key = `${userId}:${planDate}`;
    const existing = await this.getDailyPlan(userId, planDate);
    const updated: DailyPlan = {
      ...existing,
      ...patch,
      id: existing.id.startsWith('draft-') ? crypto.randomUUID() : existing.id,
      planDate,
      updatedAt: new Date().toISOString(),
    };
    this.dailyPlans.set(key, updated);
    return updated;
  }

  async listTimeBlocks(userId: string, fromDate: string, toDate: string): Promise<TimeBlock[]> {
    const list = this.timeBlocks.get(userId) ?? [];
    return list
      .filter((b) => b.planDate >= fromDate && b.planDate <= toDate)
      .sort((a, b) =>
        a.planDate !== b.planDate
          ? a.planDate.localeCompare(b.planDate)
          : a.startMinute - b.startMinute
      );
  }

  async createTimeBlock(userId: string, input: Omit<TimeBlock, 'id'>): Promise<TimeBlock> {
    const list = this.timeBlocks.get(userId) ?? [];
    const block: TimeBlock = { ...input, id: crypto.randomUUID() };
    list.push(block);
    this.timeBlocks.set(userId, list);
    return block;
  }

  async updateTimeBlock(
    userId: string,
    blockId: string,
    patch: Partial<Omit<TimeBlock, 'id'>>
  ): Promise<TimeBlock | null> {
    const list = this.timeBlocks.get(userId) ?? [];
    const idx = list.findIndex((b) => b.id === blockId);
    if (idx < 0) return null;
    list[idx] = { ...list[idx], ...patch };
    return list[idx];
  }

  async deleteTimeBlock(userId: string, blockId: string): Promise<boolean> {
    const list = this.timeBlocks.get(userId) ?? [];
    const next = list.filter((b) => b.id !== blockId);
    if (next.length === list.length) return false;
    this.timeBlocks.set(userId, next);
    return true;
  }

  async getWeeklyReview(userId: string, weekStart: string): Promise<WeeklyReview | null> {
    const list = this.weeklyReviews.get(userId) ?? [];
    return list.find((r) => r.weekStart === weekStart) ?? null;
  }

  async listWeeklyReviews(userId: string, limit = 16): Promise<WeeklyReview[]> {
    const list = this.weeklyReviews.get(userId) ?? [];
    return [...list].sort((a, b) => (a.weekStart < b.weekStart ? 1 : -1)).slice(0, limit);
  }

  async upsertWeeklyReview(
    userId: string,
    review: Omit<WeeklyReview, 'id'>
  ): Promise<WeeklyReview> {
    const list = this.weeklyReviews.get(userId) ?? [];
    const idx = list.findIndex((r) => r.weekStart === review.weekStart);
    const saved: WeeklyReview = {
      ...review,
      id: idx >= 0 ? list[idx].id : crypto.randomUUID(),
    };
    if (idx >= 0) {
      list[idx] = saved;
    } else {
      list.push(saved);
    }
    this.weeklyReviews.set(userId, list);
    return saved;
  }

  async upsertIcsTimeBlocks(
    userId: string,
    blocks: Array<Omit<TimeBlock, 'id'> & { externalIcsUid: string }>
  ): Promise<{ imported: number; skippedDuplicates: number; blocks: TimeBlock[] }> {
    const list = this.timeBlocks.get(userId) ?? [];
    const existingKeys = new Set(
      list.filter((b) => Boolean(b.externalIcsUid)).map((b) => `${b.planDate}::${b.externalIcsUid}`)
    );

    const created: TimeBlock[] = [];
    let skippedDuplicates = 0;

    for (const input of blocks) {
      const key = `${input.planDate}::${input.externalIcsUid}`;
      if (existingKeys.has(key)) {
        skippedDuplicates += 1;
        continue;
      }
      existingKeys.add(key);
      const saved: TimeBlock = {
        ...input,
        id: crypto.randomUUID(),
        source: 'ics_import',
        isCompleted: false,
      };
      list.push(saved);
      created.push(saved);
    }

    this.timeBlocks.set(userId, list);
    return { imported: created.length, skippedDuplicates, blocks: created };
  }

  async listFocusSessions(userId: string, sessionDate: string): Promise<FocusSessionRecord[]> {
    const list = this.focusSessions.get(userId) ?? [];
    return list.filter((s) => s.sessionDate === sessionDate);
  }

  async listFocusSessionsRange(
    userId: string,
    fromDate: string,
    toDate: string
  ): Promise<FocusSessionRecord[]> {
    const list = this.focusSessions.get(userId) ?? [];
    return list.filter((s) => s.sessionDate >= fromDate && s.sessionDate <= toDate);
  }

  async createFocusSession(
    userId: string,
    input: Omit<FocusSessionRecord, 'id'>
  ): Promise<FocusSessionRecord> {
    const list = this.focusSessions.get(userId) ?? [];
    const saved: FocusSessionRecord = {
      ...input,
      id: crypto.randomUUID(),
    };
    list.unshift(saved);
    this.focusSessions.set(userId, list);
    return saved;
  }

  async deleteFocusSession(userId: string, sessionId: string): Promise<boolean> {
    const list = this.focusSessions.get(userId) ?? [];
    const next = list.filter((s) => s.id !== sessionId);
    if (next.length === list.length) return false;
    this.focusSessions.set(userId, next);
    return true;
  }

  async getHealthSyncToken(userId: string): Promise<StoredHealthSyncToken | null> {
    return this.healthSyncTokens.get(userId) ?? null;
  }

  async saveHealthSyncToken(
    userId: string,
    tokenHash: string,
    tokenPrefix: string
  ): Promise<StoredHealthSyncToken> {
    const record: StoredHealthSyncToken = {
      userId,
      tokenHash,
      tokenPrefix,
      lastSyncedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.healthSyncTokens.set(userId, record);
    return record;
  }

  async revokeHealthSyncToken(userId: string): Promise<void> {
    this.healthSyncTokens.delete(userId);
  }

  async findUserIdByHealthSyncTokenHash(tokenHash: string): Promise<string | null> {
    const targetBuf = Buffer.from(tokenHash, 'utf8');
    for (const record of this.healthSyncTokens.values()) {
      const candidateBuf = Buffer.from(record.tokenHash, 'utf8');
      if (
        candidateBuf.length === targetBuf.length &&
        crypto.timingSafeEqual(candidateBuf, targetBuf)
      ) {
        return record.userId;
      }
    }
    return null;
  }

  async touchHealthSyncLastSynced(userId: string): Promise<void> {
    const existing = this.healthSyncTokens.get(userId);
    if (!existing) return;
    this.healthSyncTokens.set(userId, {
      ...existing,
      lastSyncedAt: new Date().toISOString(),
    });
  }
}
