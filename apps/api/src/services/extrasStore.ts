/**
 * Achievements + Cravings store (ADR-031). Server-only tables; achievement notes are
 * AES-256-GCM encrypted.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { ServerConfig } from '../config.ts';
import { decryptText, encryptText } from './crypto.ts';
import type { Achievement, AchievementKind, Craving, CravingStatus } from '@chestlist/domain/types';

export type AchievementInput = Omit<Achievement, 'id' | 'createdAt' | 'proofPhotoUrl'>;

/** Proof photos live in the private `memories` bucket, in her own folder (ADR-063). */
const PROOF_PHOTO_BUCKET = 'memories';
const PROOF_SIGNED_URL_TTL_SECONDS = 3600;

/** `<userId>/achievements/<achievementId>-<uuid>.webp` — the only shape a proof photo key may take. */
export function buildProofPhotoKey(userId: string, achievementId: string, id: string): string {
  return `${userId}/achievements/${achievementId}-${id}.webp`;
}

export function isOwnProofPhotoKey(userId: string, achievementId: string, key: string): boolean {
  return (
    key.startsWith(`${userId}/achievements/${achievementId}-`) &&
    key.endsWith('.webp') &&
    !key.includes('..') &&
    key.split('/').length === 3
  );
}

export interface ProofPhotoUploadGrant {
  mode: 'signed_url' | 'direct';
  uploadUrl: string | null;
}
export interface CravingInput {
  item: string;
  price: number;
  wantedOn: string;
}

export interface ExtrasStore {
  listAchievements(userId: string): Promise<Achievement[]>;
  createAchievement(userId: string, input: AchievementInput): Promise<Achievement>;
  updateAchievement(
    userId: string,
    id: string,
    input: AchievementInput
  ): Promise<Achievement | null>;
  deleteAchievement(userId: string, id: string): Promise<boolean>;
  createProofPhotoUpload(storageKey: string): Promise<ProofPhotoUploadGrant>;
  /** Point the achievement at its proof photo (null removes it). Returns null if not hers. */
  setProofPhoto(
    userId: string,
    id: string,
    storageKey: string | null,
    imageBase64?: string
  ): Promise<Achievement | null>;

  listCravings(userId: string): Promise<Craving[]>;
  createCraving(userId: string, input: CravingInput): Promise<Craving>;
  decideCraving(
    userId: string,
    id: string,
    status: CravingStatus,
    decidedOn: string | null
  ): Promise<Craving | null>;
  deleteCraving(userId: string, id: string): Promise<boolean>;

  getLetter(userId: string, year: number): Promise<StoredLetter | null>;
  saveLetter(userId: string, letter: StoredLetter): Promise<StoredLetter>;
}

/** A letter as the server sees it (decrypted). Never sent to the browser before opensOn. */
export interface StoredLetter {
  year: number;
  body: string;
  writtenOn: string;
  opensOn: string;
}

const byDateDesc =
  <T extends { createdAt: string }>(date: (x: T) => string) =>
  (a: T, b: T) =>
    date(b).localeCompare(date(a)) || b.createdAt.localeCompare(a.createdAt);

export class SupabaseExtrasStore implements ExtrasStore {
  private readonly admin: SupabaseClient;
  private readonly key: string;

  constructor(config: ServerConfig) {
    this.admin = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    this.key = config.diaryEncryptionKey;
  }

  private mapAchievement(row: Record<string, unknown>): Achievement {
    let note = '';
    if (typeof row.note_ciphertext === 'string' && row.note_ciphertext) {
      try {
        note = decryptText(row.note_ciphertext, this.key);
      } catch {
        note = '';
      }
    }
    return {
      id: String(row.id),
      title: String(row.title),
      kind: row.kind as AchievementKind,
      achievedOn: String(row.achieved_on),
      proofUrl: (row.proof_url as string | null) ?? null,
      proofPhotoUrl: null,
      note,
      createdAt: String(row.created_at),
    };
  }

  /** Adds a fresh private link for each proof photo. */
  private async withPhotos(rows: Record<string, unknown>[]): Promise<Achievement[]> {
    const keys = rows
      .map((r) => (typeof r.proof_photo_key === 'string' ? r.proof_photo_key : null))
      .filter((k): k is string => Boolean(k));
    const signed = new Map<string, string>();
    if (keys.length) {
      const { data } = await this.admin.storage
        .from(PROOF_PHOTO_BUCKET)
        .createSignedUrls(keys, PROOF_SIGNED_URL_TTL_SECONDS);
      for (const d of data ?? []) {
        if (d.path && d.signedUrl) signed.set(d.path, d.signedUrl);
      }
    }
    return rows.map((r) => ({
      ...this.mapAchievement(r),
      proofPhotoUrl:
        typeof r.proof_photo_key === 'string' ? (signed.get(r.proof_photo_key) ?? null) : null,
    }));
  }

  private achievementRow(input: AchievementInput) {
    return {
      title: input.title,
      kind: input.kind,
      achieved_on: input.achievedOn,
      proof_url: input.proofUrl,
      note_ciphertext: input.note ? encryptText(input.note, this.key) : null,
      updated_at: new Date().toISOString(),
    };
  }

  private mapCraving(row: Record<string, unknown>): Craving {
    return {
      id: String(row.id),
      item: String(row.item),
      price: Number(row.price),
      wantedOn: String(row.wanted_on),
      status: row.status as CravingStatus,
      decidedOn: (row.decided_on as string | null) ?? null,
      createdAt: String(row.created_at),
    };
  }

  async listAchievements(userId: string) {
    const { data, error } = await this.admin
      .from('achievements')
      .select('*')
      .eq('user_id', userId)
      .order('achieved_on', { ascending: false });
    if (error) throw error;
    return this.withPhotos(data ?? []);
  }

  async createAchievement(userId: string, input: AchievementInput) {
    const { data, error } = await this.admin
      .from('achievements')
      .insert({ user_id: userId, ...this.achievementRow(input) })
      .select('*')
      .single();
    if (error) throw error;
    return { ...this.mapAchievement(data), proofPhotoUrl: null };
  }

  async updateAchievement(userId: string, id: string, input: AchievementInput) {
    const { data, error } = await this.admin
      .from('achievements')
      .update(this.achievementRow(input))
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? (await this.withPhotos([data]))[0] : null;
  }

  async deleteAchievement(userId: string, id: string) {
    const { data: prev } = await this.admin
      .from('achievements')
      .select('proof_photo_key')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    const { error, count } = await this.admin
      .from('achievements')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw error;
    const key = (prev as { proof_photo_key?: string | null } | null)?.proof_photo_key;
    if (key) await this.admin.storage.from(PROOF_PHOTO_BUCKET).remove([key]);
    return (count ?? 0) > 0;
  }

  async createProofPhotoUpload(storageKey: string): Promise<ProofPhotoUploadGrant> {
    const { data, error } = await this.admin.storage
      .from(PROOF_PHOTO_BUCKET)
      .createSignedUploadUrl(storageKey);
    if (error || !data?.signedUrl) throw new Error('Could not create a private upload link.');
    return { mode: 'signed_url', uploadUrl: data.signedUrl };
  }

  async setProofPhoto(userId: string, id: string, storageKey: string | null) {
    if (storageKey) {
      // The object must exist in her own folder before the row points at it.
      const folder = storageKey.slice(0, storageKey.lastIndexOf('/'));
      const name = storageKey.slice(storageKey.lastIndexOf('/') + 1);
      const { data: listed, error: listErr } = await this.admin.storage
        .from(PROOF_PHOTO_BUCKET)
        .list(folder, { search: name, limit: 1 });
      if (listErr || !listed?.some((o) => o.name === name)) {
        throw Object.assign(new Error('Uploaded photo not found.'), {
          code: 'PROOF_PHOTO_MISSING',
        });
      }
    }
    const { data: prev } = await this.admin
      .from('achievements')
      .select('proof_photo_key')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (!prev) return null;
    const { data, error } = await this.admin
      .from('achievements')
      .update({ proof_photo_key: storageKey, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    const prevKey = (prev as { proof_photo_key?: string | null }).proof_photo_key ?? null;
    if (prevKey && prevKey !== storageKey) {
      await this.admin.storage.from(PROOF_PHOTO_BUCKET).remove([prevKey]);
    }
    return data ? (await this.withPhotos([data]))[0] : null;
  }

  async listCravings(userId: string) {
    const { data, error } = await this.admin
      .from('cravings')
      .select('*')
      .eq('user_id', userId)
      .order('wanted_on', { ascending: false });
    if (error) throw error;
    return (data ?? []).map((r) => this.mapCraving(r));
  }

  async createCraving(userId: string, input: CravingInput) {
    const { data, error } = await this.admin
      .from('cravings')
      .insert({ user_id: userId, item: input.item, price: input.price, wanted_on: input.wantedOn })
      .select('*')
      .single();
    if (error) throw error;
    return this.mapCraving(data);
  }

  async decideCraving(userId: string, id: string, status: CravingStatus, decidedOn: string | null) {
    const { data, error } = await this.admin
      .from('cravings')
      .update({ status, decided_on: decidedOn, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? this.mapCraving(data) : null;
  }

  async deleteCraving(userId: string, id: string) {
    const { error, count } = await this.admin
      .from('cravings')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

  async getLetter(userId: string, year: number): Promise<StoredLetter | null> {
    const { data, error } = await this.admin
      .from('future_letters')
      .select('*')
      .eq('user_id', userId)
      .eq('year', year)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      year,
      body: decryptText(String(data.body_ciphertext), this.key),
      writtenOn: String(data.written_on),
      opensOn: String(data.opens_on),
    };
  }

  async saveLetter(userId: string, letter: StoredLetter): Promise<StoredLetter> {
    const { error } = await this.admin.from('future_letters').upsert(
      {
        user_id: userId,
        year: letter.year,
        body_ciphertext: encryptText(letter.body, this.key),
        written_on: letter.writtenOn,
        opens_on: letter.opensOn,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,year' }
    );
    if (error) throw error;
    return letter;
  }
}

export class InMemoryExtrasStore implements ExtrasStore {
  private achievements = new Map<string, Achievement[]>();
  private cravings = new Map<string, Craving[]>();

  async listAchievements(userId: string) {
    return [...(this.achievements.get(userId) ?? [])].sort(byDateDesc((a) => a.achievedOn));
  }
  async createAchievement(userId: string, input: AchievementInput) {
    const saved: Achievement = {
      ...input,
      proofPhotoUrl: null,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.achievements.set(userId, [...(this.achievements.get(userId) ?? []), saved]);
    return saved;
  }
  async updateAchievement(userId: string, id: string, input: AchievementInput) {
    const list = this.achievements.get(userId) ?? [];
    const i = list.findIndex((a) => a.id === id);
    if (i < 0) return null;
    list[i] = { ...list[i], ...input };
    return list[i];
  }
  async createProofPhotoUpload(): Promise<ProofPhotoUploadGrant> {
    return { mode: 'direct', uploadUrl: null };
  }
  async setProofPhoto(userId: string, id: string, storageKey: string | null, imageBase64?: string) {
    const a = (this.achievements.get(userId) ?? []).find((x) => x.id === id);
    if (!a) return null;
    a.proofPhotoUrl = storageKey ? (imageBase64 ?? `https://signed.local/${storageKey}`) : null;
    return { ...a };
  }
  async deleteAchievement(userId: string, id: string) {
    const list = this.achievements.get(userId) ?? [];
    this.achievements.set(
      userId,
      list.filter((a) => a.id !== id)
    );
    return list.some((a) => a.id === id);
  }

  async listCravings(userId: string) {
    return [...(this.cravings.get(userId) ?? [])].sort(byDateDesc((c) => c.wantedOn));
  }
  async createCraving(userId: string, input: CravingInput) {
    const saved: Craving = {
      ...input,
      id: crypto.randomUUID(),
      status: 'waiting',
      decidedOn: null,
      createdAt: new Date().toISOString(),
    };
    this.cravings.set(userId, [...(this.cravings.get(userId) ?? []), saved]);
    return saved;
  }
  async decideCraving(userId: string, id: string, status: CravingStatus, decidedOn: string | null) {
    const list = this.cravings.get(userId) ?? [];
    const i = list.findIndex((c) => c.id === id);
    if (i < 0) return null;
    list[i] = { ...list[i], status, decidedOn };
    return list[i];
  }
  async deleteCraving(userId: string, id: string) {
    const list = this.cravings.get(userId) ?? [];
    this.cravings.set(
      userId,
      list.filter((c) => c.id !== id)
    );
    return list.some((c) => c.id === id);
  }

  private letters = new Map<string, StoredLetter>();
  async getLetter(userId: string, year: number) {
    return this.letters.get(`${userId}|${year}`) ?? null;
  }
  async saveLetter(userId: string, letter: StoredLetter) {
    this.letters.set(`${userId}|${letter.year}`, letter);
    return letter;
  }
}
