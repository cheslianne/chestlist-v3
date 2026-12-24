import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ServerConfig } from '../config.ts';
import { decryptText, encryptText, isEncryptedPayload } from './crypto.ts';
import { CHESTY_CLOSET_CATALOG } from '@chestlist/domain/companion';
import type {
  CompanionProfile,
  HuaweiConnectionStatus,
  RewardEventKind,
  RewardEventRecord,
} from '@chestlist/domain/types';

export interface StoredHuaweiTokens {
  status: HuaweiConnectionStatus;
  accessToken: string | null;
  refreshToken: string | null;
  tokenExpiresAt: string | null;
  scopes: string[];
  lastSyncedAt: string | null;
  /** When she signed in (`created_at`). Huawei refuses requests for any earlier time (ADR-068). */
  connectedAt: string | null;
}

export interface PhaseFStore {
  // Tier 3 Huawei Health Kit OAuth (service-role only, AES-256-GCM encrypted tokens)
  getHuaweiIntegration(userId: string): Promise<StoredHuaweiTokens | null>;
  saveHuaweiTokens(
    userId: string,
    input: {
      accessToken: string;
      refreshToken: string | null;
      tokenExpiresAt: string;
      scopes: string[];
      /** Set on a new sign-in, left out on a token refresh. */
      connectedAt?: string;
    }
  ): Promise<StoredHuaweiTokens>;
  markHuaweiReconnectRequired(userId: string): Promise<void>;
  touchHuaweiLastSynced(userId: string): Promise<void>;
  disconnectHuawei(userId: string): Promise<void>;

  // Chesty Companion & Append-Only Stars Ledger (R-32..R-34)
  getCompanionProfile(userId: string): Promise<CompanionProfile>;
  upsertCompanionProfile(
    userId: string,
    patch: Partial<CompanionProfile>
  ): Promise<CompanionProfile>;
  listRewardEvents(userId: string): Promise<RewardEventRecord[]>;
  appendRewardEvent(
    userId: string,
    input: {
      kind: RewardEventKind;
      deltaStars: number;
      label: string;
      dedupeKey?: string | null;
    }
  ): Promise<{ event: RewardEventRecord; inserted: boolean }>;
  listUnlockedItemIds(userId: string): Promise<string[]>;
  unlockClosetItem(userId: string, itemId: string): Promise<void>;
}

const DEFAULT_COMPANION: CompanionProfile = {
  name: 'Chesty',
  currentStreak: 0,
  bestStreak: 0,
  lastCheckinDate: null,
  equippedHat: 'hat-beret',
  equippedAccessory: null,
  equippedAura: null,
};

const FREE_STARTER_IDS = CHESTY_CLOSET_CATALOG.filter((i) => i.costStars === 0).map((i) => i.id);

function safeDecrypt(raw: string | null | undefined, keyHex: string): string | null {
  if (!raw) return null;
  if (!isEncryptedPayload(raw)) return raw;
  try {
    return decryptText(raw, keyHex);
  } catch {
    return null;
  }
}

/**
 * Supabase service-role implementation of PhaseFStore.
 * Encrypts Huawei OAuth tokens with dedicated HEALTH_TOKEN_ENCRYPTION_KEY (AES-256-GCM).
 */
export class SupabasePhaseFStore implements PhaseFStore {
  private readonly admin: SupabaseClient;
  private readonly healthKeyHex: string;

  constructor(config: ServerConfig) {
    this.admin = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    this.healthKeyHex = config.healthTokenEncryptionKey;
  }

  async getHuaweiIntegration(userId: string): Promise<StoredHuaweiTokens | null> {
    const { data, error } = await this.admin
      .from('health_integrations')
      .select('*')
      .eq('user_id', userId)
      .eq('provider', 'huawei_health')
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const row = data as Record<string, unknown>;
    return {
      status: (row.status as HuaweiConnectionStatus) || 'disconnected',
      accessToken: safeDecrypt(row.access_token_ciphertext as string | null, this.healthKeyHex),
      refreshToken: safeDecrypt(row.refresh_token_ciphertext as string | null, this.healthKeyHex),
      tokenExpiresAt: row.token_expires_at ? String(row.token_expires_at) : null,
      scopes: Array.isArray(row.scopes) ? (row.scopes as string[]) : [],
      lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : null,
      connectedAt: row.created_at ? String(row.created_at) : null,
    };
  }

  async saveHuaweiTokens(
    userId: string,
    input: {
      accessToken: string;
      refreshToken: string | null;
      tokenExpiresAt: string;
      scopes: string[];
      /** Set on a new sign-in, left out on a token refresh. */
      connectedAt?: string;
    }
  ): Promise<StoredHuaweiTokens> {
    const existing = await this.getHuaweiIntegration(userId);
    const accessCipher = encryptText(input.accessToken, this.healthKeyHex);
    const effectiveRefresh = input.refreshToken ?? existing?.refreshToken ?? null;
    const refreshCipher = effectiveRefresh
      ? encryptText(effectiveRefresh, this.healthKeyHex)
      : null;

    const { data, error } = await this.admin
      .from('health_integrations')
      .upsert(
        {
          user_id: userId,
          provider: 'huawei_health',
          status: 'connected',
          access_token_ciphertext: accessCipher,
          refresh_token_ciphertext: refreshCipher,
          token_expires_at: input.tokenExpiresAt,
          scopes: input.scopes,
          updated_at: new Date().toISOString(),
          ...(input.connectedAt ? { created_at: input.connectedAt } : {}),
        },
        { onConflict: 'user_id,provider' }
      )
      .select('*')
      .single();
    if (error) throw error;
    const row = data as Record<string, unknown>;
    return {
      status: 'connected',
      accessToken: input.accessToken,
      refreshToken: effectiveRefresh,
      tokenExpiresAt: String(row.token_expires_at),
      scopes: Array.isArray(row.scopes) ? (row.scopes as string[]) : input.scopes,
      lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : null,
      connectedAt: row.created_at ? String(row.created_at) : null,
    };
  }

  async markHuaweiReconnectRequired(userId: string): Promise<void> {
    const { error } = await this.admin
      .from('health_integrations')
      .update({
        status: 'reconnect_required',
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .eq('provider', 'huawei_health');
    if (error) throw error;
  }

  async touchHuaweiLastSynced(userId: string): Promise<void> {
    const { error } = await this.admin
      .from('health_integrations')
      .update({
        last_synced_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .eq('provider', 'huawei_health');
    if (error) throw error;
  }

  async disconnectHuawei(userId: string): Promise<void> {
    const { error } = await this.admin
      .from('health_integrations')
      .update({
        status: 'disconnected',
        access_token_ciphertext: null,
        refresh_token_ciphertext: null,
        token_expires_at: null,
        scopes: [],
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .eq('provider', 'huawei_health');
    if (error) throw error;
  }

  private mapCompanionRow(row: Record<string, unknown>): CompanionProfile {
    return {
      name: String(row.name || 'Chesty'),
      currentStreak: Number(row.current_streak || 0),
      bestStreak: Number(row.best_streak || 0),
      lastCheckinDate: row.last_checkin_date ? String(row.last_checkin_date) : null,
      equippedHat: row.equipped_hat ? String(row.equipped_hat) : null,
      equippedAccessory: row.equipped_accessory ? String(row.equipped_accessory) : null,
      equippedAura: row.equipped_aura ? String(row.equipped_aura) : null,
    };
  }

  async getCompanionProfile(userId: string): Promise<CompanionProfile> {
    const { data, error } = await this.admin
      .from('companion')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return { ...DEFAULT_COMPANION };
    return this.mapCompanionRow(data as Record<string, unknown>);
  }

  async upsertCompanionProfile(
    userId: string,
    patch: Partial<CompanionProfile>
  ): Promise<CompanionProfile> {
    const existing = await this.getCompanionProfile(userId);
    const merged: CompanionProfile = { ...existing, ...patch };
    const { data, error } = await this.admin
      .from('companion')
      .upsert(
        {
          user_id: userId,
          name: merged.name,
          current_streak: merged.currentStreak,
          best_streak: merged.bestStreak,
          last_checkin_date: merged.lastCheckinDate,
          equipped_hat: merged.equippedHat,
          equipped_accessory: merged.equippedAccessory,
          equipped_aura: merged.equippedAura,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return this.mapCompanionRow(data as Record<string, unknown>);
  }

  async listRewardEvents(userId: string): Promise<RewardEventRecord[]> {
    const { data, error } = await this.admin
      .from('reward_events')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id),
        kind: r.kind as RewardEventKind,
        deltaStars: Number(r.delta_stars),
        label: String(r.label),
        dedupeKey: r.dedupe_key ? String(r.dedupe_key) : null,
        createdAt: String(r.created_at),
      };
    });
  }

  async appendRewardEvent(
    userId: string,
    input: {
      kind: RewardEventKind;
      deltaStars: number;
      label: string;
      dedupeKey?: string | null;
    }
  ): Promise<{ event: RewardEventRecord; inserted: boolean }> {
    if (input.dedupeKey) {
      const { data: existing, error: selErr } = await this.admin
        .from('reward_events')
        .select('*')
        .eq('user_id', userId)
        .eq('dedupe_key', input.dedupeKey)
        .maybeSingle();
      if (selErr) throw selErr;
      if (existing) {
        const r = existing as Record<string, unknown>;
        return {
          inserted: false,
          event: {
            id: String(r.id),
            kind: r.kind as RewardEventKind,
            deltaStars: Number(r.delta_stars),
            label: String(r.label),
            dedupeKey: r.dedupe_key ? String(r.dedupe_key) : null,
            createdAt: String(r.created_at),
          },
        };
      }
    }

    const { data, error } = await this.admin
      .from('reward_events')
      .insert({
        user_id: userId,
        kind: input.kind,
        delta_stars: input.deltaStars,
        label: input.label,
        dedupe_key: input.dedupeKey ?? null,
      })
      .select('*')
      .single();
    if (error) throw error;
    const r = data as Record<string, unknown>;
    return {
      inserted: true,
      event: {
        id: String(r.id),
        kind: r.kind as RewardEventKind,
        deltaStars: Number(r.delta_stars),
        label: String(r.label),
        dedupeKey: r.dedupe_key ? String(r.dedupe_key) : null,
        createdAt: String(r.created_at),
      },
    };
  }

  async listUnlockedItemIds(userId: string): Promise<string[]> {
    const { data, error } = await this.admin
      .from('user_inventory')
      .select('item_id')
      .eq('user_id', userId);
    if (error) throw error;
    const set = new Set<string>(FREE_STARTER_IDS);
    for (const row of data || []) {
      set.add(String((row as { item_id: string }).item_id));
    }
    return Array.from(set);
  }

  async unlockClosetItem(userId: string, itemId: string): Promise<void> {
    const { error } = await this.admin
      .from('user_inventory')
      .upsert(
        { user_id: userId, item_id: itemId },
        { onConflict: 'user_id,item_id', ignoreDuplicates: true }
      );
    if (error) throw error;
  }
}

/**
 * In-memory PhaseFStore for deterministic Vitest integration tests & local dev.
 * Still enforces real AES-256-GCM encryption on Huawei OAuth tokens so tests verify ciphertext at rest!
 */
export class InMemoryPhaseFStore implements PhaseFStore {
  private readonly healthKeyHex: string;
  public readonly rawHuaweiCiphertexts = new Map<
    string,
    {
      status: HuaweiConnectionStatus;
      accessCipher: string | null;
      refreshCipher: string | null;
      tokenExpiresAt: string | null;
      scopes: string[];
      lastSyncedAt: string | null;
      connectedAt: string | null;
    }
  >();
  private readonly companions = new Map<string, CompanionProfile>();
  private readonly rewardEvents = new Map<string, RewardEventRecord[]>();
  private readonly inventories = new Map<string, Set<string>>();

  constructor(healthKeyHex: string) {
    this.healthKeyHex = healthKeyHex;
  }

  async getHuaweiIntegration(userId: string): Promise<StoredHuaweiTokens | null> {
    const raw = this.rawHuaweiCiphertexts.get(userId);
    if (!raw) return null;
    return {
      status: raw.status,
      accessToken: safeDecrypt(raw.accessCipher, this.healthKeyHex),
      refreshToken: safeDecrypt(raw.refreshCipher, this.healthKeyHex),
      tokenExpiresAt: raw.tokenExpiresAt,
      scopes: [...raw.scopes],
      lastSyncedAt: raw.lastSyncedAt,
      connectedAt: raw.connectedAt,
    };
  }

  async saveHuaweiTokens(
    userId: string,
    input: {
      accessToken: string;
      refreshToken: string | null;
      tokenExpiresAt: string;
      scopes: string[];
      /** Set on a new sign-in, left out on a token refresh. */
      connectedAt?: string;
    }
  ): Promise<StoredHuaweiTokens> {
    const prev = await this.getHuaweiIntegration(userId);
    const effectiveRefresh = input.refreshToken ?? prev?.refreshToken ?? null;
    const connectedAt = input.connectedAt ?? prev?.connectedAt ?? new Date().toISOString();
    this.rawHuaweiCiphertexts.set(userId, {
      status: 'connected',
      accessCipher: encryptText(input.accessToken, this.healthKeyHex),
      refreshCipher: effectiveRefresh ? encryptText(effectiveRefresh, this.healthKeyHex) : null,
      tokenExpiresAt: input.tokenExpiresAt,
      scopes: [...input.scopes],
      lastSyncedAt: prev?.lastSyncedAt ?? null,
      connectedAt,
    });
    return {
      status: 'connected',
      accessToken: input.accessToken,
      refreshToken: effectiveRefresh,
      tokenExpiresAt: input.tokenExpiresAt,
      scopes: [...input.scopes],
      lastSyncedAt: prev?.lastSyncedAt ?? null,
      connectedAt,
    };
  }

  async markHuaweiReconnectRequired(userId: string): Promise<void> {
    const raw = this.rawHuaweiCiphertexts.get(userId);
    if (!raw) return;
    this.rawHuaweiCiphertexts.set(userId, { ...raw, status: 'reconnect_required' });
  }

  async touchHuaweiLastSynced(userId: string): Promise<void> {
    const raw = this.rawHuaweiCiphertexts.get(userId);
    if (!raw) return;
    this.rawHuaweiCiphertexts.set(userId, { ...raw, lastSyncedAt: new Date().toISOString() });
  }

  async disconnectHuawei(userId: string): Promise<void> {
    this.rawHuaweiCiphertexts.set(userId, {
      status: 'disconnected',
      accessCipher: null,
      refreshCipher: null,
      tokenExpiresAt: null,
      scopes: [],
      lastSyncedAt: null,
      connectedAt: null,
    });
  }

  async getCompanionProfile(userId: string): Promise<CompanionProfile> {
    return { ...(this.companions.get(userId) ?? DEFAULT_COMPANION) };
  }

  async upsertCompanionProfile(
    userId: string,
    patch: Partial<CompanionProfile>
  ): Promise<CompanionProfile> {
    const merged: CompanionProfile = {
      ...(this.companions.get(userId) ?? DEFAULT_COMPANION),
      ...patch,
    };
    this.companions.set(userId, merged);
    return { ...merged };
  }

  async listRewardEvents(userId: string): Promise<RewardEventRecord[]> {
    return [...(this.rewardEvents.get(userId) ?? [])];
  }

  async appendRewardEvent(
    userId: string,
    input: {
      kind: RewardEventKind;
      deltaStars: number;
      label: string;
      dedupeKey?: string | null;
    }
  ): Promise<{ event: RewardEventRecord; inserted: boolean }> {
    const list = this.rewardEvents.get(userId) ?? [];
    if (input.dedupeKey) {
      const existing = list.find((e) => e.dedupeKey === input.dedupeKey);
      if (existing) {
        return { event: existing, inserted: false };
      }
    }
    const created: RewardEventRecord = {
      id: crypto.randomUUID(),
      kind: input.kind,
      deltaStars: input.deltaStars,
      label: input.label,
      dedupeKey: input.dedupeKey ?? null,
      createdAt: new Date().toISOString(),
    };
    list.unshift(created);
    this.rewardEvents.set(userId, list);
    return { event: created, inserted: true };
  }

  async listUnlockedItemIds(userId: string): Promise<string[]> {
    const inv = this.inventories.get(userId) ?? new Set<string>();
    return Array.from(new Set([...FREE_STARTER_IDS, ...inv]));
  }

  async unlockClosetItem(userId: string, itemId: string): Promise<void> {
    const inv = this.inventories.get(userId) ?? new Set<string>();
    inv.add(itemId);
    this.inventories.set(userId, inv);
  }
}
