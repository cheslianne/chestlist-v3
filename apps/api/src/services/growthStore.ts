import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ServerConfig } from '../config.ts';
import type {
  HabitLogRecord,
  HabitRecord,
  LifeCompassItem,
  LifeGoal,
  LifeSubgoal,
  MonthlyLearningRecord,
  VisionBoardYear,
} from '@chestlist/domain/types';
import { normalizeDaysOfWeek } from '@chestlist/domain/habits';

export interface GrowthStore {
  // Habits & Logs
  listHabits(userId: string, includeArchived?: boolean): Promise<HabitRecord[]>;
  createHabit(
    userId: string,
    input: Omit<HabitRecord, 'id' | 'createdAt' | 'sortOrder'>
  ): Promise<HabitRecord>;
  updateHabit(
    userId: string,
    habitId: string,
    patch: Partial<Omit<HabitRecord, 'id' | 'createdAt'>>
  ): Promise<HabitRecord | null>;
  deleteHabit(userId: string, habitId: string): Promise<boolean>;

  listHabitLogs(userId: string, fromDate: string, toDate: string): Promise<HabitLogRecord[]>;
  upsertHabitLog(
    userId: string,
    input: {
      habitId: string;
      logDate: string;
      completed: boolean;
      durationMinutes?: number | null;
      note?: string;
    }
  ): Promise<HabitLogRecord>;

  getMonthlyLearning(userId: string, year: number, month: number): Promise<MonthlyLearningRecord>;
  upsertMonthlyLearning(
    userId: string,
    year: number,
    month: number,
    patch: Partial<Omit<MonthlyLearningRecord, 'id' | 'year' | 'month' | 'updatedAt'>>
  ): Promise<MonthlyLearningRecord>;

  // Life Compass, Goals, Sub-Goals & Word of the Year
  listCompassItems(userId: string): Promise<LifeCompassItem[]>;
  createCompassItem(
    userId: string,
    input: Omit<LifeCompassItem, 'id' | 'createdAt' | 'updatedAt' | 'sortOrder'>
  ): Promise<LifeCompassItem>;
  updateCompassItem(
    userId: string,
    itemId: string,
    patch: Partial<Omit<LifeCompassItem, 'id' | 'createdAt' | 'updatedAt'>>
  ): Promise<LifeCompassItem | null>;
  deleteCompassItem(userId: string, itemId: string): Promise<boolean>;

  listGoals(userId: string, year?: number): Promise<LifeGoal[]>;
  createGoal(
    userId: string,
    input: Omit<LifeGoal, 'id' | 'createdAt' | 'subgoals'>
  ): Promise<LifeGoal>;
  updateGoal(
    userId: string,
    goalId: string,
    patch: Partial<Omit<LifeGoal, 'id' | 'createdAt' | 'subgoals'>>
  ): Promise<LifeGoal | null>;
  deleteGoal(userId: string, goalId: string): Promise<boolean>;

  createSubgoal(userId: string, goalId: string, title: string): Promise<LifeSubgoal | null>;
  updateSubgoal(
    userId: string,
    subgoalId: string,
    patch: Partial<Pick<LifeSubgoal, 'title' | 'completed' | 'sortOrder'>>
  ): Promise<LifeSubgoal | null>;
  deleteSubgoal(userId: string, subgoalId: string): Promise<boolean>;

  getVisionYear(userId: string, year: number): Promise<VisionBoardYear>;
  upsertVisionYear(
    userId: string,
    year: number,
    patch: Partial<Omit<VisionBoardYear, 'id' | 'year' | 'updatedAt'>>
  ): Promise<VisionBoardYear>;
  /** Private upload slot for a new vision board photo (ADR-051). */
  createVisionPhotoUpload(storageKey: string): Promise<VisionPhotoUploadGrant>;
  /** Makes `storageKey` the year's photo and removes the previous one. */
  setVisionPhoto(
    userId: string,
    year: number,
    storageKey: string,
    imageDataUrl?: string
  ): Promise<VisionBoardYear>;
}

function emptyMonthlyLearning(year: number, month: number): MonthlyLearningRecord {
  return {
    id: `draft-learning-${year}-${month}`,
    year,
    month,
    learnings: [],
    habitReflection: '',
    moodReflection: '',
    reminders: [],
    updatedAt: new Date().toISOString(),
  };
}

export interface VisionPhotoUploadGrant {
  mode: 'signed_url' | 'direct';
  uploadUrl: string | null;
}

/** Private bucket shared with Bookshelf photos; per-user folder policies apply. */
const VISION_PHOTO_BUCKET = 'memories';
const VISION_SIGNED_URL_TTL_SECONDS = 3600;

/** `<userId>/vision/<year>-<uuid>.webp` — the only shape a vision photo key may take. */
export function buildVisionPhotoKey(userId: string, year: number, id: string): string {
  return `${userId}/vision/${year}-${id}.webp`;
}

export function isOwnVisionPhotoKey(userId: string, year: number, key: string): boolean {
  return (
    key.startsWith(`${userId}/vision/${year}-`) &&
    key.endsWith('.webp') &&
    !key.includes('..') &&
    /^[A-Za-z0-9-]+\/vision\/\d{4}-[0-9a-f-]{36}\.webp$/.test(key)
  );
}

function emptyVisionYear(year: number): VisionBoardYear {
  return {
    id: `draft-vision-${year}`,
    year,
    wordOfYear: '',
    yearlyFocus: '',
    bigVision: [],
    nonNegotiables: [],
    gratitudeIntentions: [],
    boardPhotoUrl: null,
    updatedAt: new Date().toISOString(),
  };
}

function toStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string');
}

export class SupabaseGrowthStore implements GrowthStore {
  private readonly admin: SupabaseClient;

  constructor(config: ServerConfig) {
    this.admin = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }

  private mapHabit(row: Record<string, unknown>): HabitRecord {
    return {
      id: String(row.id),
      title: String(row.title),
      cadence: (row.cadence as HabitRecord['cadence']) ?? 'daily',
      weeklyGoalCount: Number(row.weekly_goal_count || 5),
      daysOfWeek: normalizeDaysOfWeek(
        Array.isArray(row.days_of_week) ? row.days_of_week.map(Number) : null
      ),
      lifeArea: (row.life_area as HabitRecord['lifeArea']) ?? 'growth',
      category: row.category ? String(row.category) : null,
      icon: String(row.icon || 'sprout'),
      color: String(row.color || '#6D8C54'),
      isArchived: Boolean(row.is_archived),
      sortOrder: Number(row.sort_order || 0),
      createdAt: String(row.created_at),
    };
  }

  private mapHabitLog(row: Record<string, unknown>): HabitLogRecord {
    return {
      id: String(row.id),
      habitId: String(row.habit_id),
      logDate: String(row.log_date),
      completed: Boolean(row.completed),
      durationMinutes: row.duration_minutes != null ? Number(row.duration_minutes) : null,
      note: String(row.note || ''),
      createdAt: String(row.created_at),
    };
  }

  async listHabits(userId: string, includeArchived = true): Promise<HabitRecord[]> {
    let query = this.admin
      .from('habits')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (!includeArchived) {
      query = query.eq('is_archived', false);
    }
    const { data, error } = await query;
    if (error) throw error;
    return (data || []).map((r) => this.mapHabit(r as Record<string, unknown>));
  }

  async createHabit(
    userId: string,
    input: Omit<HabitRecord, 'id' | 'createdAt' | 'sortOrder'>
  ): Promise<HabitRecord> {
    const existing = await this.listHabits(userId, true);
    const { data, error } = await this.admin
      .from('habits')
      .insert({
        user_id: userId,
        title: input.title,
        cadence: input.cadence,
        weekly_goal_count: input.weeklyGoalCount,
        days_of_week: input.daysOfWeek,
        life_area: input.lifeArea,
        category: input.category ?? null,
        icon: input.icon,
        color: input.color,
        is_archived: input.isArchived,
        sort_order: existing.length,
      })
      .select('*')
      .single();
    if (error) throw error;
    return this.mapHabit(data as Record<string, unknown>);
  }

  async updateHabit(
    userId: string,
    habitId: string,
    patch: Partial<Omit<HabitRecord, 'id' | 'createdAt'>>
  ): Promise<HabitRecord | null> {
    const payload: Record<string, unknown> = {};
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.cadence !== undefined) payload.cadence = patch.cadence;
    if (patch.weeklyGoalCount !== undefined) payload.weekly_goal_count = patch.weeklyGoalCount;
    if (patch.daysOfWeek !== undefined) payload.days_of_week = patch.daysOfWeek;
    if (patch.lifeArea !== undefined) payload.life_area = patch.lifeArea;
    if (patch.category !== undefined) payload.category = patch.category;
    if (patch.icon !== undefined) payload.icon = patch.icon;
    if (patch.color !== undefined) payload.color = patch.color;
    if (patch.isArchived !== undefined) payload.is_archived = patch.isArchived;
    if (patch.sortOrder !== undefined) payload.sort_order = patch.sortOrder;

    const { data, error } = await this.admin
      .from('habits')
      .update(payload)
      .eq('id', habitId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? this.mapHabit(data as Record<string, unknown>) : null;
  }

  async deleteHabit(userId: string, habitId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('habits')
      .delete({ count: 'exact' })
      .eq('id', habitId)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async listHabitLogs(userId: string, fromDate: string, toDate: string): Promise<HabitLogRecord[]> {
    const { data, error } = await this.admin
      .from('habit_logs')
      .select('*')
      .eq('user_id', userId)
      .gte('log_date', fromDate)
      .lte('log_date', toDate)
      .order('log_date', { ascending: true });
    if (error) throw error;
    return (data || []).map((r) => this.mapHabitLog(r as Record<string, unknown>));
  }

  async upsertHabitLog(
    userId: string,
    input: {
      habitId: string;
      logDate: string;
      completed: boolean;
      durationMinutes?: number | null;
      note?: string;
    }
  ): Promise<HabitLogRecord> {
    const { data, error } = await this.admin
      .from('habit_logs')
      .upsert(
        {
          user_id: userId,
          habit_id: input.habitId,
          log_date: input.logDate,
          completed: input.completed,
          duration_minutes: input.durationMinutes ?? null,
          note: input.note ?? '',
        },
        { onConflict: 'habit_id,log_date' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return this.mapHabitLog(data as Record<string, unknown>);
  }

  async getMonthlyLearning(
    userId: string,
    year: number,
    month: number
  ): Promise<MonthlyLearningRecord> {
    const { data, error } = await this.admin
      .from('monthly_learnings')
      .select('*')
      .eq('user_id', userId)
      .eq('year', year)
      .eq('month', month)
      .maybeSingle();
    if (error) throw error;
    if (!data) return emptyMonthlyLearning(year, month);
    return {
      id: String(data.id),
      year: Number(data.year),
      month: Number(data.month),
      learnings: toStringArray(data.learnings),
      habitReflection: String(data.habit_reflection || ''),
      moodReflection: String(data.mood_reflection || ''),
      reminders: toStringArray(data.reminders),
      updatedAt: String(data.updated_at),
    };
  }

  async upsertMonthlyLearning(
    userId: string,
    year: number,
    month: number,
    patch: Partial<Omit<MonthlyLearningRecord, 'id' | 'year' | 'month' | 'updatedAt'>>
  ): Promise<MonthlyLearningRecord> {
    const existing = await this.getMonthlyLearning(userId, year, month);
    const { data, error } = await this.admin
      .from('monthly_learnings')
      .upsert(
        {
          user_id: userId,
          year,
          month,
          learnings: patch.learnings ?? existing.learnings,
          habit_reflection: patch.habitReflection ?? existing.habitReflection,
          mood_reflection: patch.moodReflection ?? existing.moodReflection,
          reminders: patch.reminders ?? existing.reminders,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,year,month' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return {
      id: String(data.id),
      year: Number(data.year),
      month: Number(data.month),
      learnings: toStringArray(data.learnings),
      habitReflection: String(data.habit_reflection || ''),
      moodReflection: String(data.mood_reflection || ''),
      reminders: toStringArray(data.reminders),
      updatedAt: String(data.updated_at),
    };
  }

  private mapCompass(row: Record<string, unknown>): LifeCompassItem {
    return {
      id: String(row.id),
      lifeArea: (row.life_area as LifeCompassItem['lifeArea']) ?? 'growth',
      dimension: (row.dimension as LifeCompassItem['dimension']) ?? 'current_reality',
      title: String(row.title),
      description: String(row.description || ''),
      icon: String(row.icon || 'compass'),
      sortOrder: Number(row.sort_order || 0),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at || row.created_at),
    };
  }

  async listCompassItems(userId: string): Promise<LifeCompassItem[]> {
    const { data, error } = await this.admin
      .from('life_compass_items')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((r) => this.mapCompass(r as Record<string, unknown>));
  }

  async createCompassItem(
    userId: string,
    input: Omit<LifeCompassItem, 'id' | 'createdAt' | 'updatedAt' | 'sortOrder'>
  ): Promise<LifeCompassItem> {
    const { data, error } = await this.admin
      .from('life_compass_items')
      .insert({
        user_id: userId,
        life_area: input.lifeArea,
        dimension: input.dimension,
        title: input.title,
        description: input.description,
        icon: input.icon,
      })
      .select('*')
      .single();
    if (error) throw error;
    return this.mapCompass(data as Record<string, unknown>);
  }

  async updateCompassItem(
    userId: string,
    itemId: string,
    patch: Partial<Omit<LifeCompassItem, 'id' | 'createdAt' | 'updatedAt'>>
  ): Promise<LifeCompassItem | null> {
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.lifeArea !== undefined) payload.life_area = patch.lifeArea;
    if (patch.dimension !== undefined) payload.dimension = patch.dimension;
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.description !== undefined) payload.description = patch.description;
    if (patch.icon !== undefined) payload.icon = patch.icon;
    if (patch.sortOrder !== undefined) payload.sort_order = patch.sortOrder;

    const { data, error } = await this.admin
      .from('life_compass_items')
      .update(payload)
      .eq('id', itemId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? this.mapCompass(data as Record<string, unknown>) : null;
  }

  async deleteCompassItem(userId: string, itemId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('life_compass_items')
      .delete({ count: 'exact' })
      .eq('id', itemId)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  private mapSubgoal(row: Record<string, unknown>): LifeSubgoal {
    return {
      id: String(row.id),
      goalId: String(row.goal_id),
      title: String(row.title),
      completed: Boolean(row.completed),
      sortOrder: Number(row.sort_order || 0),
      createdAt: String(row.created_at),
    };
  }

  async listGoals(userId: string, year?: number): Promise<LifeGoal[]> {
    let query = this.admin
      .from('life_goals')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (year != null) {
      query = query.eq('year', year);
    }

    const [{ data: goalsRows, error: gErr }, { data: subRows, error: sErr }] = await Promise.all([
      query,
      this.admin
        .from('life_subgoals')
        .select('*')
        .eq('user_id', userId)
        .order('sort_order', { ascending: true }),
    ]);

    if (gErr) throw gErr;
    if (sErr) throw sErr;

    const subsByGoal = new Map<string, LifeSubgoal[]>();
    for (const row of subRows || []) {
      const s = this.mapSubgoal(row as Record<string, unknown>);
      const arr = subsByGoal.get(s.goalId) ?? [];
      arr.push(s);
      subsByGoal.set(s.goalId, arr);
    }

    return (goalsRows || []).map((row) => ({
      id: String(row.id),
      title: String(row.title),
      lifeArea: (row.life_area as LifeGoal['lifeArea']) ?? 'growth',
      year: Number(row.year),
      month: row.month != null ? Number(row.month) : null,
      status: (row.status as LifeGoal['status']) ?? 'not_started',
      targetDate: row.target_date ? String(row.target_date) : null,
      createdAt: String(row.created_at),
      subgoals: subsByGoal.get(String(row.id)) ?? [],
    }));
  }

  async createGoal(
    userId: string,
    input: Omit<LifeGoal, 'id' | 'createdAt' | 'subgoals'>
  ): Promise<LifeGoal> {
    const { data, error } = await this.admin
      .from('life_goals')
      .insert({
        user_id: userId,
        title: input.title,
        life_area: input.lifeArea,
        year: input.year,
        month: input.month,
        status: input.status,
        target_date: input.targetDate,
      })
      .select('*')
      .single();
    if (error) throw error;
    return {
      id: String(data.id),
      title: String(data.title),
      lifeArea: data.life_area as LifeGoal['lifeArea'],
      year: Number(data.year),
      month: data.month != null ? Number(data.month) : null,
      status: data.status as LifeGoal['status'],
      targetDate: data.target_date ? String(data.target_date) : null,
      createdAt: String(data.created_at),
      subgoals: [],
    };
  }

  async updateGoal(
    userId: string,
    goalId: string,
    patch: Partial<Omit<LifeGoal, 'id' | 'createdAt' | 'subgoals'>>
  ): Promise<LifeGoal | null> {
    const payload: Record<string, unknown> = {};
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.lifeArea !== undefined) payload.life_area = patch.lifeArea;
    if (patch.year !== undefined) payload.year = patch.year;
    if (patch.month !== undefined) payload.month = patch.month;
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.targetDate !== undefined) payload.target_date = patch.targetDate;

    const { data, error } = await this.admin
      .from('life_goals')
      .update(payload)
      .eq('id', goalId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;

    const { data: subs } = await this.admin
      .from('life_subgoals')
      .select('*')
      .eq('goal_id', goalId)
      .eq('user_id', userId)
      .order('sort_order', { ascending: true });

    return {
      id: String(data.id),
      title: String(data.title),
      lifeArea: data.life_area as LifeGoal['lifeArea'],
      year: Number(data.year),
      month: data.month != null ? Number(data.month) : null,
      status: data.status as LifeGoal['status'],
      targetDate: data.target_date ? String(data.target_date) : null,
      createdAt: String(data.created_at),
      subgoals: (subs || []).map((r) => this.mapSubgoal(r as Record<string, unknown>)),
    };
  }

  async deleteGoal(userId: string, goalId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('life_goals')
      .delete({ count: 'exact' })
      .eq('id', goalId)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async createSubgoal(userId: string, goalId: string, title: string): Promise<LifeSubgoal | null> {
    // Verify goal belongs to user first
    const { data: goal } = await this.admin
      .from('life_goals')
      .select('id')
      .eq('id', goalId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!goal) return null;

    const { data, error } = await this.admin
      .from('life_subgoals')
      .insert({
        user_id: userId,
        goal_id: goalId,
        title,
        completed: false,
      })
      .select('*')
      .single();
    if (error) throw error;
    return this.mapSubgoal(data as Record<string, unknown>);
  }

  async updateSubgoal(
    userId: string,
    subgoalId: string,
    patch: Partial<Pick<LifeSubgoal, 'title' | 'completed' | 'sortOrder'>>
  ): Promise<LifeSubgoal | null> {
    const payload: Record<string, unknown> = {};
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.completed !== undefined) payload.completed = patch.completed;
    if (patch.sortOrder !== undefined) payload.sort_order = patch.sortOrder;

    const { data, error } = await this.admin
      .from('life_subgoals')
      .update(payload)
      .eq('id', subgoalId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? this.mapSubgoal(data as Record<string, unknown>) : null;
  }

  async deleteSubgoal(userId: string, subgoalId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('life_subgoals')
      .delete({ count: 'exact' })
      .eq('id', subgoalId)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  private async mapVisionRow(data: Record<string, unknown>): Promise<VisionBoardYear> {
    const key = typeof data.board_photo_key === 'string' ? data.board_photo_key : null;
    let boardPhotoUrl: string | null = null;
    if (key) {
      const { data: signed } = await this.admin.storage
        .from(VISION_PHOTO_BUCKET)
        .createSignedUrl(key, VISION_SIGNED_URL_TTL_SECONDS);
      boardPhotoUrl = signed?.signedUrl ?? null;
    }
    return {
      id: String(data.id),
      year: Number(data.year),
      wordOfYear: String(data.word_of_year || ''),
      yearlyFocus: String(data.yearly_focus || ''),
      bigVision: toStringArray(data.big_vision),
      nonNegotiables: toStringArray(data.non_negotiables),
      gratitudeIntentions: toStringArray(data.gratitude_intentions),
      boardPhotoUrl,
      updatedAt: String(data.updated_at),
    };
  }

  async getVisionYear(userId: string, year: number): Promise<VisionBoardYear> {
    const { data, error } = await this.admin
      .from('vision_board_years')
      .select('*')
      .eq('user_id', userId)
      .eq('year', year)
      .maybeSingle();
    if (error) throw error;
    if (!data) return emptyVisionYear(year);
    return this.mapVisionRow(data as Record<string, unknown>);
  }

  async upsertVisionYear(
    userId: string,
    year: number,
    patch: Partial<Omit<VisionBoardYear, 'id' | 'year' | 'updatedAt'>>
  ): Promise<VisionBoardYear> {
    const existing = await this.getVisionYear(userId, year);
    const { data, error } = await this.admin
      .from('vision_board_years')
      .upsert(
        {
          user_id: userId,
          year,
          word_of_year: patch.wordOfYear ?? existing.wordOfYear,
          yearly_focus: patch.yearlyFocus ?? existing.yearlyFocus,
          big_vision: patch.bigVision ?? existing.bigVision,
          non_negotiables: patch.nonNegotiables ?? existing.nonNegotiables,
          gratitude_intentions: patch.gratitudeIntentions ?? existing.gratitudeIntentions,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,year' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return this.mapVisionRow(data as Record<string, unknown>);
  }

  async createVisionPhotoUpload(storageKey: string): Promise<VisionPhotoUploadGrant> {
    const { data, error } = await this.admin.storage
      .from(VISION_PHOTO_BUCKET)
      .createSignedUploadUrl(storageKey);
    if (error || !data?.signedUrl) throw new Error('Could not create a private upload link.');
    return { mode: 'signed_url', uploadUrl: data.signedUrl };
  }

  async setVisionPhoto(userId: string, year: number, storageKey: string): Promise<VisionBoardYear> {
    // The object must exist in her own folder before the row points at it.
    const folder = storageKey.slice(0, storageKey.lastIndexOf('/'));
    const name = storageKey.slice(storageKey.lastIndexOf('/') + 1);
    const { data: listed, error: listErr } = await this.admin.storage
      .from(VISION_PHOTO_BUCKET)
      .list(folder, { search: name, limit: 1 });
    if (listErr || !listed?.some((o) => o.name === name)) {
      throw Object.assign(new Error('Uploaded photo not found.'), { code: 'VISION_PHOTO_MISSING' });
    }

    const { data: prev } = await this.admin
      .from('vision_board_years')
      .select('board_photo_key')
      .eq('user_id', userId)
      .eq('year', year)
      .maybeSingle();
    const prevKey = (prev as { board_photo_key?: string | null } | null)?.board_photo_key ?? null;

    const existing = await this.getVisionYear(userId, year);
    const { data, error } = await this.admin
      .from('vision_board_years')
      .upsert(
        {
          user_id: userId,
          year,
          word_of_year: existing.wordOfYear,
          yearly_focus: existing.yearlyFocus,
          big_vision: existing.bigVision,
          non_negotiables: existing.nonNegotiables,
          gratitude_intentions: existing.gratitudeIntentions,
          board_photo_key: storageKey,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,year' }
      )
      .select('*')
      .single();
    if (error) throw error;
    if (prevKey && prevKey !== storageKey) {
      await this.admin.storage.from(VISION_PHOTO_BUCKET).remove([prevKey]);
    }
    return this.mapVisionRow(data as Record<string, unknown>);
  }
}

export class InMemoryGrowthStore implements GrowthStore {
  private readonly habits = new Map<string, HabitRecord[]>();
  private readonly habitLogs = new Map<string, HabitLogRecord[]>();
  private readonly learnings = new Map<string, MonthlyLearningRecord>();
  private readonly compassItems = new Map<string, LifeCompassItem[]>();
  private readonly goals = new Map<string, Omit<LifeGoal, 'subgoals'>[]>();
  private readonly subgoals = new Map<string, LifeSubgoal[]>();
  private readonly visionYears = new Map<string, VisionBoardYear>();

  async listHabits(userId: string, includeArchived = true): Promise<HabitRecord[]> {
    const list = this.habits.get(userId) ?? [];
    return includeArchived ? [...list] : list.filter((h) => !h.isArchived);
  }

  async createHabit(
    userId: string,
    input: Omit<HabitRecord, 'id' | 'createdAt' | 'sortOrder'>
  ): Promise<HabitRecord> {
    const list = this.habits.get(userId) ?? [];
    const record: HabitRecord = {
      ...input,
      id: crypto.randomUUID(),
      sortOrder: list.length,
      createdAt: new Date().toISOString(),
    };
    list.push(record);
    this.habits.set(userId, list);
    return record;
  }

  async updateHabit(
    userId: string,
    habitId: string,
    patch: Partial<Omit<HabitRecord, 'id' | 'createdAt'>>
  ): Promise<HabitRecord | null> {
    const list = this.habits.get(userId) ?? [];
    const idx = list.findIndex((h) => h.id === habitId);
    if (idx < 0) return null;
    list[idx] = { ...list[idx], ...patch };
    return list[idx];
  }

  async deleteHabit(userId: string, habitId: string): Promise<boolean> {
    const list = this.habits.get(userId) ?? [];
    const next = list.filter((h) => h.id !== habitId);
    if (next.length === list.length) return false;
    this.habits.set(userId, next);
    const logs = this.habitLogs.get(userId) ?? [];
    this.habitLogs.set(
      userId,
      logs.filter((l) => l.habitId !== habitId)
    );
    return true;
  }

  async listHabitLogs(userId: string, fromDate: string, toDate: string): Promise<HabitLogRecord[]> {
    const logs = this.habitLogs.get(userId) ?? [];
    return logs
      .filter((l) => l.logDate >= fromDate && l.logDate <= toDate)
      .sort((a, b) => a.logDate.localeCompare(b.logDate));
  }

  async upsertHabitLog(
    userId: string,
    input: {
      habitId: string;
      logDate: string;
      completed: boolean;
      durationMinutes?: number | null;
      note?: string;
    }
  ): Promise<HabitLogRecord> {
    const logs = this.habitLogs.get(userId) ?? [];
    const idx = logs.findIndex((l) => l.habitId === input.habitId && l.logDate === input.logDate);
    const record: HabitLogRecord = {
      id: idx >= 0 ? logs[idx].id : crypto.randomUUID(),
      habitId: input.habitId,
      logDate: input.logDate,
      completed: input.completed,
      durationMinutes: input.durationMinutes ?? (idx >= 0 ? logs[idx].durationMinutes : null),
      note: input.note ?? (idx >= 0 ? logs[idx].note : ''),
      createdAt: idx >= 0 ? logs[idx].createdAt : new Date().toISOString(),
    };
    if (idx >= 0) logs[idx] = record;
    else logs.push(record);
    this.habitLogs.set(userId, logs);
    return record;
  }

  async getMonthlyLearning(
    userId: string,
    year: number,
    month: number
  ): Promise<MonthlyLearningRecord> {
    return this.learnings.get(`${userId}:${year}:${month}`) ?? emptyMonthlyLearning(year, month);
  }

  async upsertMonthlyLearning(
    userId: string,
    year: number,
    month: number,
    patch: Partial<Omit<MonthlyLearningRecord, 'id' | 'year' | 'month' | 'updatedAt'>>
  ): Promise<MonthlyLearningRecord> {
    const key = `${userId}:${year}:${month}`;
    const existing = this.learnings.get(key) ?? emptyMonthlyLearning(year, month);
    const saved: MonthlyLearningRecord = {
      ...existing,
      ...patch,
      id: existing.id.startsWith('draft-') ? crypto.randomUUID() : existing.id,
      year,
      month,
      updatedAt: new Date().toISOString(),
    };
    this.learnings.set(key, saved);
    return saved;
  }

  async listCompassItems(userId: string): Promise<LifeCompassItem[]> {
    return [...(this.compassItems.get(userId) ?? [])];
  }

  async createCompassItem(
    userId: string,
    input: Omit<LifeCompassItem, 'id' | 'createdAt' | 'updatedAt' | 'sortOrder'>
  ): Promise<LifeCompassItem> {
    const list = this.compassItems.get(userId) ?? [];
    const now = new Date().toISOString();
    const record: LifeCompassItem = {
      ...input,
      id: crypto.randomUUID(),
      sortOrder: list.length,
      createdAt: now,
      updatedAt: now,
    };
    list.push(record);
    this.compassItems.set(userId, list);
    return record;
  }

  async updateCompassItem(
    userId: string,
    itemId: string,
    patch: Partial<Omit<LifeCompassItem, 'id' | 'createdAt' | 'updatedAt'>>
  ): Promise<LifeCompassItem | null> {
    const list = this.compassItems.get(userId) ?? [];
    const idx = list.findIndex((i) => i.id === itemId);
    if (idx < 0) return null;
    list[idx] = { ...list[idx], ...patch, updatedAt: new Date().toISOString() };
    return list[idx];
  }

  async deleteCompassItem(userId: string, itemId: string): Promise<boolean> {
    const list = this.compassItems.get(userId) ?? [];
    const next = list.filter((i) => i.id !== itemId);
    if (next.length === list.length) return false;
    this.compassItems.set(userId, next);
    return true;
  }

  async listGoals(userId: string, year?: number): Promise<LifeGoal[]> {
    const list = (this.goals.get(userId) ?? []).filter((g) =>
      year != null ? g.year === year : true
    );
    const subs = this.subgoals.get(userId) ?? [];
    return list.map((g) => ({
      ...g,
      subgoals: subs.filter((s) => s.goalId === g.id),
    }));
  }

  async createGoal(
    userId: string,
    input: Omit<LifeGoal, 'id' | 'createdAt' | 'subgoals'>
  ): Promise<LifeGoal> {
    const list = this.goals.get(userId) ?? [];
    const base = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    list.unshift(base);
    this.goals.set(userId, list);
    return { ...base, subgoals: [] };
  }

  async updateGoal(
    userId: string,
    goalId: string,
    patch: Partial<Omit<LifeGoal, 'id' | 'createdAt' | 'subgoals'>>
  ): Promise<LifeGoal | null> {
    const list = this.goals.get(userId) ?? [];
    const idx = list.findIndex((g) => g.id === goalId);
    if (idx < 0) return null;
    list[idx] = { ...list[idx], ...patch };
    const subs = (this.subgoals.get(userId) ?? []).filter((s) => s.goalId === goalId);
    return { ...list[idx], subgoals: subs };
  }

  async deleteGoal(userId: string, goalId: string): Promise<boolean> {
    const list = this.goals.get(userId) ?? [];
    const next = list.filter((g) => g.id !== goalId);
    if (next.length === list.length) return false;
    this.goals.set(userId, next);
    const subs = this.subgoals.get(userId) ?? [];
    this.subgoals.set(
      userId,
      subs.filter((s) => s.goalId !== goalId)
    );
    return true;
  }

  async createSubgoal(userId: string, goalId: string, title: string): Promise<LifeSubgoal | null> {
    const goals = this.goals.get(userId) ?? [];
    if (!goals.some((g) => g.id === goalId)) return null;
    const subs = this.subgoals.get(userId) ?? [];
    const sub: LifeSubgoal = {
      id: crypto.randomUUID(),
      goalId,
      title,
      completed: false,
      sortOrder: subs.filter((s) => s.goalId === goalId).length,
      createdAt: new Date().toISOString(),
    };
    subs.push(sub);
    this.subgoals.set(userId, subs);
    return sub;
  }

  async updateSubgoal(
    userId: string,
    subgoalId: string,
    patch: Partial<Pick<LifeSubgoal, 'title' | 'completed' | 'sortOrder'>>
  ): Promise<LifeSubgoal | null> {
    const subs = this.subgoals.get(userId) ?? [];
    const idx = subs.findIndex((s) => s.id === subgoalId);
    if (idx < 0) return null;
    subs[idx] = { ...subs[idx], ...patch };
    return subs[idx];
  }

  async deleteSubgoal(userId: string, subgoalId: string): Promise<boolean> {
    const subs = this.subgoals.get(userId) ?? [];
    const next = subs.filter((s) => s.id !== subgoalId);
    if (next.length === subs.length) return false;
    this.subgoals.set(userId, next);
    return true;
  }

  async getVisionYear(userId: string, year: number): Promise<VisionBoardYear> {
    return this.visionYears.get(`${userId}:${year}`) ?? emptyVisionYear(year);
  }

  async upsertVisionYear(
    userId: string,
    year: number,
    patch: Partial<Omit<VisionBoardYear, 'id' | 'year' | 'updatedAt'>>
  ): Promise<VisionBoardYear> {
    const key = `${userId}:${year}`;
    const existing = this.visionYears.get(key) ?? emptyVisionYear(year);
    const saved: VisionBoardYear = {
      ...existing,
      ...patch,
      id: existing.id.startsWith('draft-') ? crypto.randomUUID() : existing.id,
      year,
      updatedAt: new Date().toISOString(),
    };
    this.visionYears.set(key, saved);
    return saved;
  }

  async createVisionPhotoUpload(): Promise<VisionPhotoUploadGrant> {
    return { mode: 'direct', uploadUrl: null };
  }

  async setVisionPhoto(
    userId: string,
    year: number,
    _storageKey: string,
    imageDataUrl?: string
  ): Promise<VisionBoardYear> {
    if (!imageDataUrl) {
      throw Object.assign(new Error('Uploaded photo not found.'), { code: 'VISION_PHOTO_MISSING' });
    }
    return this.upsertVisionYear(userId, year, { boardPhotoUrl: imageDataUrl });
  }
}
