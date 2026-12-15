/**
 * Reminders store (ADR-039). Server-only tables: reminder_settings, push_subscriptions
 * (endpoint and keys AES-256-GCM encrypted), reminder_log and app_secrets. Also reads
 * the money figures reminders need: debts with payments, this week's spending, budget.
 */

import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { ServerConfig } from '../config.ts';
import { decryptText, encryptText } from './crypto.ts';
import {
  DEFAULT_REMINDER_SETTINGS,
  normalizeReminderSettings,
  type ReminderDebt,
  type ReminderSettings,
} from '../../src/domain/reminders.ts';

/** A browser push subscription, as PushSubscription.toJSON() gives it. */
export interface PushSubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface StoredSubscription {
  id: string;
  userId: string;
  subscription: PushSubscriptionJson;
  deviceLabel: string;
  failureCount: number;
}

export interface ReminderStore {
  getSettings(userId: string): Promise<ReminderSettings>;
  saveSettings(userId: string, settings: ReminderSettings): Promise<ReminderSettings>;

  addSubscription(userId: string, sub: PushSubscriptionJson, deviceLabel: string): Promise<void>;
  removeSubscription(userId: string, endpoint: string): Promise<boolean>;
  listSubscriptions(userId: string): Promise<StoredSubscription[]>;
  listUserIdsWithSubscriptions(): Promise<string[]>;
  markSent(subscriptionId: string): Promise<void>;
  markFailed(subscriptionId: string, gone: boolean): Promise<void>;

  sentKeys(userId: string, keys: string[]): Promise<Set<string>>;
  logSent(userId: string, keys: string[]): Promise<void>;

  getSecret(name: string): Promise<string | null>;
  /** Stores only if missing; returns the value that is stored. */
  putSecretIfMissing(name: string, value: string): Promise<string>;

  listOpenDebts(userId: string): Promise<ReminderDebt[]>;
  weekSpentCentavos(userId: string, fromIso: string, toIso: string): Promise<number>;
  weeklyBudgetCentavos(userId: string): Promise<number | null>;
}

export const endpointHash = (endpoint: string) =>
  crypto.createHash('sha256').update(endpoint).digest('hex');

/** Debt due dates are stored as text; keep only real YYYY-MM-DD dates. */
function dueDateOf(raw: unknown): string | null {
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : null;
}

export class SupabaseReminderStore implements ReminderStore {
  private readonly admin: SupabaseClient;
  private readonly key: string;

  constructor(config: ServerConfig) {
    this.admin = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    this.key = config.diaryEncryptionKey;
  }

  async getSettings(userId: string) {
    const { data, error } = await this.admin
      .from('reminder_settings')
      .select('settings')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    return data ? normalizeReminderSettings(data.settings) : { ...DEFAULT_REMINDER_SETTINGS };
  }

  async saveSettings(userId: string, settings: ReminderSettings) {
    const clean = normalizeReminderSettings(settings);
    const { error } = await this.admin
      .from('reminder_settings')
      .upsert({ user_id: userId, settings: clean, updated_at: new Date().toISOString() });
    if (error) throw error;
    return clean;
  }

  async addSubscription(userId: string, sub: PushSubscriptionJson, deviceLabel: string) {
    const { error } = await this.admin.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint_hash: endpointHash(sub.endpoint),
        subscription_ciphertext: encryptText(JSON.stringify(sub), this.key),
        device_label: deviceLabel.slice(0, 60),
        failure_count: 0,
      },
      { onConflict: 'endpoint_hash' }
    );
    if (error) throw error;
  }

  async removeSubscription(userId: string, endpoint: string) {
    const { data, error } = await this.admin
      .from('push_subscriptions')
      .delete()
      .eq('user_id', userId)
      .eq('endpoint_hash', endpointHash(endpoint))
      .select('id');
    if (error) throw error;
    return (data ?? []).length > 0;
  }

  async listSubscriptions(userId: string) {
    const { data, error } = await this.admin
      .from('push_subscriptions')
      .select('id, user_id, subscription_ciphertext, device_label, failure_count')
      .eq('user_id', userId);
    if (error) throw error;
    const out: StoredSubscription[] = [];
    for (const row of data ?? []) {
      try {
        out.push({
          id: row.id,
          userId: row.user_id,
          subscription: JSON.parse(decryptText(row.subscription_ciphertext, this.key)),
          deviceLabel: row.device_label ?? '',
          failureCount: row.failure_count ?? 0,
        });
      } catch {
        // unreadable (key changed): skip; the device can turn reminders on again
      }
    }
    return out;
  }

  async listUserIdsWithSubscriptions() {
    const { data, error } = await this.admin.from('push_subscriptions').select('user_id');
    if (error) throw error;
    return [...new Set((data ?? []).map((r) => r.user_id as string))];
  }

  async markSent(subscriptionId: string) {
    await this.admin
      .from('push_subscriptions')
      .update({ last_sent_at: new Date().toISOString(), failure_count: 0 })
      .eq('id', subscriptionId);
  }

  async markFailed(subscriptionId: string, gone: boolean) {
    if (gone) {
      await this.admin.from('push_subscriptions').delete().eq('id', subscriptionId);
      return;
    }
    const { data } = await this.admin
      .from('push_subscriptions')
      .select('failure_count')
      .eq('id', subscriptionId)
      .maybeSingle();
    const next = (data?.failure_count ?? 0) + 1;
    // A device that fails many times in a row is gone in practice.
    if (next >= 10) await this.admin.from('push_subscriptions').delete().eq('id', subscriptionId);
    else
      await this.admin
        .from('push_subscriptions')
        .update({ failure_count: next })
        .eq('id', subscriptionId);
  }

  async sentKeys(userId: string, keys: string[]) {
    if (keys.length === 0) return new Set<string>();
    const { data, error } = await this.admin
      .from('reminder_log')
      .select('reminder_key')
      .eq('user_id', userId)
      .in('reminder_key', keys);
    if (error) throw error;
    return new Set((data ?? []).map((r) => r.reminder_key as string));
  }

  async logSent(userId: string, keys: string[]) {
    if (keys.length === 0) return;
    await this.admin.from('reminder_log').upsert(
      keys.map((k) => ({ user_id: userId, reminder_key: k })),
      { ignoreDuplicates: true }
    );
    // Keep the log small: 40 days is plenty to avoid repeats.
    const cutoff = new Date(Date.now() - 40 * 86_400_000).toISOString();
    await this.admin.from('reminder_log').delete().lt('sent_at', cutoff);
  }

  async getSecret(name: string) {
    const { data, error } = await this.admin
      .from('app_secrets')
      .select('value')
      .eq('name', name)
      .maybeSingle();
    if (error) throw error;
    return (data?.value as string | undefined) ?? null;
  }

  async putSecretIfMissing(name: string, value: string) {
    await this.admin.from('app_secrets').upsert({ name, value }, { ignoreDuplicates: true });
    return (await this.getSecret(name)) ?? value;
  }

  async listOpenDebts(userId: string) {
    const [{ data: debts, error }, { data: payments }] = await Promise.all([
      this.admin
        .from('debts')
        .select(
          'id, title, total_centavos, due_date, reminders_enabled, is_archived, was_completed'
        )
        .eq('user_id', userId),
      this.admin.from('debt_payments').select('debt_id, amount_centavos').eq('user_id', userId),
    ]);
    if (error) throw error;
    const paid = new Map<string, number>();
    for (const p of payments ?? []) {
      paid.set(p.debt_id, (paid.get(p.debt_id) ?? 0) + Number(p.amount_centavos ?? 0));
    }
    const out: ReminderDebt[] = [];
    for (const d of debts ?? []) {
      const dueDate = dueDateOf(d.due_date);
      if (!dueDate || d.is_archived || d.was_completed || d.reminders_enabled === false) continue;
      out.push({
        id: d.id,
        title: String(d.title ?? 'A debt').slice(0, 60),
        remainingCentavos: Math.max(0, Number(d.total_centavos ?? 0) - (paid.get(d.id) ?? 0)),
        dueDate,
      });
    }
    return out;
  }

  async weekSpentCentavos(userId: string, fromIso: string, toIso: string) {
    const { data, error } = await this.admin
      .from('transactions')
      .select('amount_centavos')
      .eq('user_id', userId)
      .eq('type', 'expense')
      .is('deleted_at', null)
      .gte('occurred_at', fromIso)
      .lt('occurred_at', toIso);
    if (error) throw error;
    return (data ?? []).reduce((s, r) => s + Number(r.amount_centavos ?? 0), 0);
  }

  async weeklyBudgetCentavos(userId: string) {
    const { data } = await this.admin
      .from('profiles')
      .select('weekly_budget_centavos')
      .eq('id', userId)
      .maybeSingle();
    const v = Number(data?.weekly_budget_centavos ?? 0);
    return v > 0 ? v : null;
  }
}

/** For tests and local runs without Supabase. Money figures can be set with `fixtures`. */
export class InMemoryReminderStore implements ReminderStore {
  private settings = new Map<string, ReminderSettings>();
  private subs = new Map<string, StoredSubscription>();
  private log = new Map<string, Set<string>>();
  private secrets = new Map<string, string>();
  readonly fixtures = {
    debts: new Map<string, ReminderDebt[]>(),
    spent: new Map<string, number>(),
    budget: new Map<string, number>(),
  };

  async getSettings(userId: string) {
    return this.settings.get(userId) ?? { ...DEFAULT_REMINDER_SETTINGS };
  }
  async saveSettings(userId: string, settings: ReminderSettings) {
    const clean = normalizeReminderSettings(settings);
    this.settings.set(userId, clean);
    return clean;
  }
  async addSubscription(userId: string, sub: PushSubscriptionJson, deviceLabel: string) {
    const id = endpointHash(sub.endpoint);
    this.subs.set(id, { id, userId, subscription: sub, deviceLabel, failureCount: 0 });
  }
  async removeSubscription(userId: string, endpoint: string) {
    const id = endpointHash(endpoint);
    const s = this.subs.get(id);
    if (!s || s.userId !== userId) return false;
    return this.subs.delete(id);
  }
  async listSubscriptions(userId: string) {
    return [...this.subs.values()].filter((s) => s.userId === userId);
  }
  async listUserIdsWithSubscriptions() {
    return [...new Set([...this.subs.values()].map((s) => s.userId))];
  }
  async markSent(id: string) {
    const s = this.subs.get(id);
    if (s) s.failureCount = 0;
  }
  async markFailed(id: string, gone: boolean) {
    const s = this.subs.get(id);
    if (!s) return;
    if (gone || s.failureCount + 1 >= 10) this.subs.delete(id);
    else s.failureCount += 1;
  }
  async sentKeys(userId: string, keys: string[]) {
    const have = this.log.get(userId) ?? new Set<string>();
    return new Set(keys.filter((k) => have.has(k)));
  }
  async logSent(userId: string, keys: string[]) {
    const have = this.log.get(userId) ?? new Set<string>();
    keys.forEach((k) => have.add(k));
    this.log.set(userId, have);
  }
  async getSecret(name: string) {
    return this.secrets.get(name) ?? null;
  }
  async putSecretIfMissing(name: string, value: string) {
    if (!this.secrets.has(name)) this.secrets.set(name, value);
    return this.secrets.get(name)!;
  }
  async listOpenDebts(userId: string) {
    return this.fixtures.debts.get(userId) ?? [];
  }
  async weekSpentCentavos(userId: string) {
    return this.fixtures.spent.get(userId) ?? 0;
  }
  async weeklyBudgetCentavos(userId: string) {
    return this.fixtures.budget.get(userId) ?? null;
  }
}
