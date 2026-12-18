import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ServerConfig } from '../config.ts';

export type UsageKind = 'ai';

export interface UsageResult {
  allowed: boolean;
  /** Uses counted today after this call (equal to the limit when refused). */
  used: number;
}

/** Per-account daily usage counters (ADR-059). Keyed by the signed-in user id only. */
export interface UsageStore {
  consume(userId: string, kind: UsageKind, day: string, limit: number): Promise<UsageResult>;
}

export class SupabaseUsageStore implements UsageStore {
  private readonly admin: SupabaseClient;

  constructor(config: ServerConfig) {
    this.admin = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }

  async consume(userId: string, kind: UsageKind, day: string, limit: number): Promise<UsageResult> {
    const { data, error } = await this.admin.rpc('consume_usage', {
      p_user_id: userId,
      p_day: day,
      p_kind: kind,
      p_limit: limit,
    });
    if (error) throw error;
    const n = Number(data);
    return n < 0 ? { allowed: false, used: limit } : { allowed: true, used: n };
  }
}

export class InMemoryUsageStore implements UsageStore {
  private readonly counts = new Map<string, number>();

  async consume(userId: string, kind: UsageKind, day: string, limit: number): Promise<UsageResult> {
    const key = `${userId}|${day}|${kind}`;
    const current = this.counts.get(key) ?? 0;
    if (current >= limit) return { allowed: false, used: limit };
    this.counts.set(key, current + 1);
    return { allowed: true, used: current + 1 };
  }
}
