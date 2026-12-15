/**
 * Daily check-ins store (ADR-030). Server-only table `daily_checkins`; free text (priorities,
 * daily positive, song, book title) is AES-256-GCM encrypted in `private_ciphertext`.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { ServerConfig } from '../config.ts';
import { decryptText, encryptText } from './crypto.ts';
import { emptyCheckin } from '@chestlist/domain/checkins';
import type { DailyCheckin, EmotionKey } from '@chestlist/domain/types';

export type CheckinPatch = Partial<
  Omit<
    DailyCheckin,
    'logDate' | 'morningDoneAt' | 'nightDoneAt' | 'updatedAt' | 'habits' | 'moments'
  >
> & {
  habits?: Partial<DailyCheckin['habits']>;
  moments?: Partial<DailyCheckin['moments']>;
  markMorningDone?: boolean;
  markNightDone?: boolean;
};

export interface CheckinStore {
  getCheckin(userId: string, logDate: string): Promise<DailyCheckin | null>;
  listCheckins(userId: string, fromDate: string, toDate: string): Promise<DailyCheckin[]>;
  /** Merges the patch into the day (creating it) and returns the saved day. */
  upsertCheckin(userId: string, logDate: string, patch: CheckinPatch): Promise<DailyCheckin>;
}

interface PrivateFields {
  priorities: DailyCheckin['priorities'];
  positive: string;
  song: DailyCheckin['song'];
  bookTitle: string;
}

function stripUndefined<T extends object>(o: T | undefined): Partial<T> {
  return Object.fromEntries(
    Object.entries(o ?? {}).filter(([, v]) => v !== undefined)
  ) as Partial<T>;
}

export function mergeCheckin(
  current: DailyCheckin,
  patch: CheckinPatch,
  nowIso: string
): DailyCheckin {
  const { markMorningDone, markNightDone, habits, moments, ...rest } = patch;
  const defined = Object.fromEntries(
    Object.entries(rest).filter(([, v]) => v !== undefined)
  ) as Partial<DailyCheckin>;
  return {
    ...current,
    ...defined,
    habits: { ...current.habits, ...stripUndefined(habits) },
    moments: { ...current.moments, ...stripUndefined(moments) },
    morningDoneAt: current.morningDoneAt ?? (markMorningDone ? nowIso : null),
    nightDoneAt: current.nightDoneAt ?? (markNightDone ? nowIso : null),
    updatedAt: nowIso,
  };
}

export class SupabaseCheckinStore implements CheckinStore {
  private readonly admin: SupabaseClient;
  private readonly key: string;

  constructor(config: ServerConfig) {
    this.admin = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    this.key = config.diaryEncryptionKey;
  }

  private fromRow(row: Record<string, unknown>): DailyCheckin {
    const base = emptyCheckin(String(row.log_date));
    let priv: Partial<PrivateFields> = {};
    if (typeof row.private_ciphertext === 'string' && row.private_ciphertext) {
      try {
        priv = JSON.parse(decryptText(row.private_ciphertext, this.key)) as Partial<PrivateFields>;
      } catch {
        priv = {};
      }
    }
    const num = (v: unknown) => (v == null ? null : Number(v));
    const bool = (v: unknown) => (v == null ? null : Boolean(v));
    return {
      ...base,
      sleepQuality: num(row.sleep_quality),
      energy: num(row.energy),
      emotions: Array.isArray(row.emotions) ? (row.emotions as EmotionKey[]) : [],
      criedCount: num(row.cried_count),
      waterGlasses: num(row.water_glasses),
      screenTimeMinutes: num(row.screen_time_minutes),
      habits: {
        studied: bool(row.habit_studied),
        prayed: bool(row.habit_prayed),
        read: bool(row.habit_read),
      },
      moments: {
        friends: bool(row.moment_friends),
        newPlace: bool(row.moment_new_place),
        fastFood: bool(row.moment_fast_food),
      },
      priorities: Array.isArray(priv.priorities) ? priv.priorities : [],
      positive: typeof priv.positive === 'string' ? priv.positive : '',
      song: priv.song ?? null,
      bookTitle: typeof priv.bookTitle === 'string' ? priv.bookTitle : '',
      morningDoneAt: (row.morning_done_at as string | null) ?? null,
      nightDoneAt: (row.night_done_at as string | null) ?? null,
      updatedAt: (row.updated_at as string | null) ?? null,
    };
  }

  private toRow(userId: string, c: DailyCheckin): Record<string, unknown> {
    const priv: PrivateFields = {
      priorities: c.priorities,
      positive: c.positive,
      song: c.song,
      bookTitle: c.bookTitle,
    };
    return {
      user_id: userId,
      log_date: c.logDate,
      sleep_quality: c.sleepQuality,
      energy: c.energy,
      emotions: c.emotions,
      cried_count: c.criedCount,
      water_glasses: c.waterGlasses,
      screen_time_minutes: c.screenTimeMinutes,
      habit_studied: c.habits.studied,
      habit_prayed: c.habits.prayed,
      habit_read: c.habits.read,
      moment_friends: c.moments.friends,
      moment_new_place: c.moments.newPlace,
      moment_fast_food: c.moments.fastFood,
      priorities_total: c.priorities.length,
      priorities_done: c.priorities.filter((p) => p.done).length,
      private_ciphertext: encryptText(JSON.stringify(priv), this.key),
      morning_done_at: c.morningDoneAt,
      night_done_at: c.nightDoneAt,
      updated_at: c.updatedAt,
    };
  }

  async getCheckin(userId: string, logDate: string): Promise<DailyCheckin | null> {
    const { data, error } = await this.admin
      .from('daily_checkins')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', logDate)
      .maybeSingle();
    if (error) throw error;
    return data ? this.fromRow(data) : null;
  }

  async listCheckins(userId: string, fromDate: string, toDate: string): Promise<DailyCheckin[]> {
    const { data, error } = await this.admin
      .from('daily_checkins')
      .select('*')
      .eq('user_id', userId)
      .gte('log_date', fromDate)
      .lte('log_date', toDate)
      .order('log_date', { ascending: true });
    if (error) throw error;
    return (data ?? []).map((r) => this.fromRow(r));
  }

  async upsertCheckin(userId: string, logDate: string, patch: CheckinPatch): Promise<DailyCheckin> {
    const current = (await this.getCheckin(userId, logDate)) ?? emptyCheckin(logDate);
    const next = mergeCheckin(current, patch, new Date().toISOString());
    const { data, error } = await this.admin
      .from('daily_checkins')
      .upsert(this.toRow(userId, next), { onConflict: 'user_id,log_date' })
      .select('*')
      .single();
    if (error) throw error;
    return this.fromRow(data);
  }
}

export class InMemoryCheckinStore implements CheckinStore {
  private readonly rows = new Map<string, DailyCheckin>();

  private k(userId: string, logDate: string) {
    return `${userId}|${logDate}`;
  }

  async getCheckin(userId: string, logDate: string): Promise<DailyCheckin | null> {
    const row = this.rows.get(this.k(userId, logDate));
    return row ? structuredClone(row) : null;
  }

  async listCheckins(userId: string, fromDate: string, toDate: string): Promise<DailyCheckin[]> {
    return [...this.rows.entries()]
      .filter(
        ([k, v]) => k.startsWith(`${userId}|`) && v.logDate >= fromDate && v.logDate <= toDate
      )
      .map(([, v]) => structuredClone(v))
      .sort((a, b) => a.logDate.localeCompare(b.logDate));
  }

  async upsertCheckin(userId: string, logDate: string, patch: CheckinPatch): Promise<DailyCheckin> {
    const current = (await this.getCheckin(userId, logDate)) ?? emptyCheckin(logDate);
    const next = mergeCheckin(current, patch, new Date().toISOString());
    this.rows.set(this.k(userId, logDate), structuredClone(next));
    return structuredClone(next);
  }
}
