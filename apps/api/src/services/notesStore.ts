import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ServerConfig } from '../config.ts';
import { decryptText, encryptText, isEncryptedPayload } from './crypto.ts';
import { NOTES_UNLOCK_TTL_MS } from './pin.ts';

export interface NotesSecurityRecord {
  userId: string;
  pinHash: string;
  isConfigured: boolean;
  failedAttempts: number;
  lockoutLevel: number;
  lockedUntilMs: number | null;
}

export interface NotesUnlockSessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAtMs: number;
  revokedAtMs: number | null;
}

export interface StoredDiaryEntry {
  id: string;
  userId: string;
  title?: string;
  date: string;
  formattedDate?: string;
  content: string;
  wordCount: number;
  mood: string;
  moodSource: string;
  detectedLanguage?: string;
  aiSummary?: string;
  aiEnergy?: string;
  aiThemes?: string[];
  analyzedHash?: string;
  location?: string;
  stickers: unknown[];
  attachedSong?: unknown;
  createdAt: number;
  updatedAt: number;
}

export interface NotesSecurityStore {
  getSecurity(userId: string): Promise<NotesSecurityRecord | null>;
  upsertSecurity(record: NotesSecurityRecord): Promise<void>;
  createUnlockSession(userId: string, tokenHash: string, nowMs?: number): Promise<void>;
  validateAndSlideSession(
    userId: string,
    tokenHash: string,
    nowMs?: number
  ): Promise<boolean>;
  revokeUnlockSession(tokenHash: string): Promise<void>;
  revokeAllUserSessions(userId: string): Promise<void>;
  listDiaryEntries(userId: string): Promise<StoredDiaryEntry[]>;
  upsertDiaryEntry(userId: string, entry: StoredDiaryEntry): Promise<StoredDiaryEntry>;
  deleteDiaryEntry(userId: string, entryId: string): Promise<boolean>;
}

/**
 * Supabase service-role implementation of NotesSecurityStore.
 * Encrypts diary bodies with AES-256-GCM before persisting to `diary_entries.body_ciphertext`.
 */
export class SupabaseNotesStore implements NotesSecurityStore {
  private readonly admin: SupabaseClient;
  private readonly encryptionKey: string;

  constructor(config: ServerConfig) {
    this.admin = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    this.encryptionKey = config.diaryEncryptionKey;
  }

  async getSecurity(userId: string): Promise<NotesSecurityRecord | null> {
    const { data, error } = await this.admin
      .from('notes_security')
      .select('user_id, pin_hash, is_configured, failed_attempts, lockout_level, locked_until')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
      userId: data.user_id,
      pinHash: data.pin_hash || '',
      isConfigured: Boolean(data.is_configured),
      failedAttempts: Number(data.failed_attempts || 0),
      lockoutLevel: Number(data.lockout_level || 0),
      lockedUntilMs: data.locked_until ? new Date(data.locked_until).getTime() : null,
    };
  }

  async upsertSecurity(record: NotesSecurityRecord): Promise<void> {
    const { error } = await this.admin.from('notes_security').upsert(
      {
        user_id: record.userId,
        pin_hash: record.pinHash,
        is_configured: record.isConfigured,
        failed_attempts: record.failedAttempts,
        lockout_level: record.lockoutLevel,
        locked_until: record.lockedUntilMs ? new Date(record.lockedUntilMs).toISOString() : null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
    if (error) throw error;
  }

  async createUnlockSession(
    userId: string,
    tokenHash: string,
    nowMs: number = Date.now()
  ): Promise<void> {
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + NOTES_UNLOCK_TTL_MS).toISOString();
    const { error } = await this.admin.from('notes_unlock_sessions').insert({
      user_id: userId,
      token_hash: tokenHash,
      last_activity_at: nowIso,
      expires_at: expiresIso,
    });
    if (error) throw error;
  }

  async validateAndSlideSession(
    userId: string,
    tokenHash: string,
    nowMs: number = Date.now()
  ): Promise<boolean> {
    const { data, error } = await this.admin
      .from('notes_unlock_sessions')
      .select('id, user_id, expires_at, revoked_at')
      .eq('token_hash', tokenHash)
      .eq('user_id', userId)
      .is('revoked_at', null)
      .maybeSingle();

    if (error || !data) return false;
    const expiresAtMs = new Date(data.expires_at).getTime();
    if (expiresAtMs <= nowMs) return false;

    const nextExpiresIso = new Date(nowMs + NOTES_UNLOCK_TTL_MS).toISOString();
    await this.admin
      .from('notes_unlock_sessions')
      .update({
        last_activity_at: new Date(nowMs).toISOString(),
        expires_at: nextExpiresIso,
      })
      .eq('id', data.id);

    return true;
  }

  async revokeUnlockSession(tokenHash: string): Promise<void> {
    await this.admin
      .from('notes_unlock_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('token_hash', tokenHash)
      .is('revoked_at', null);
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    await this.admin
      .from('notes_unlock_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', userId)
      .is('revoked_at', null);
  }

  /** Encrypts a short diary-derived text field (title, place, AI summary/themes). */
  private seal(value: string | null | undefined): string | null {
    if (value == null || value === '') return null;
    return encryptText(value, this.encryptionKey);
  }

  /** Reads a field that may be encrypted, or plain text from before encryption covered it. */
  private open(value: unknown): string {
    if (typeof value !== 'string' || value === '') return '';
    return isEncryptedPayload(value) ? decryptText(value, this.encryptionKey) : value;
  }

  /**
   * One-time catch-up (SECURITY.md P0): encrypts diary rows still holding plain text from
   * before encryption existed (body, title, place, AI summary/themes). Idempotent; returns
   * how many rows changed. Never logs any text.
   */
  async encryptLegacyDiaryRows(): Promise<number> {
    const { data, error } = await this.admin
      .from('diary_entries')
      .select('id, user_id, content, body_ciphertext, title, location, ai_summary, ai_themes');
    if (error) throw error;
    let changed = 0;
    for (const row of data ?? []) {
      const patch: Record<string, unknown> = {};
      const legacyBody = typeof row.content === 'string' && row.content.length > 0;
      if (legacyBody) {
        if (!(row.body_ciphertext && isEncryptedPayload(row.body_ciphertext))) {
          patch.body_ciphertext = encryptText(row.content, this.encryptionKey);
        }
        patch.content = '';
      }
      for (const col of ['title', 'location', 'ai_summary'] as const) {
        const v = row[col];
        if (typeof v === 'string' && v !== '' && !isEncryptedPayload(v)) {
          patch[col] = encryptText(v, this.encryptionKey);
        }
      }
      if (Array.isArray(row.ai_themes) && row.ai_themes.some((t: unknown) => typeof t === 'string' && t !== '' && !isEncryptedPayload(t))) {
        patch.ai_themes = (row.ai_themes as unknown[]).map((t) =>
          typeof t === 'string' && t !== '' && !isEncryptedPayload(t) ? encryptText(t, this.encryptionKey) : t
        );
      }
      if (Object.keys(patch).length === 0) continue;
      const { error: upErr } = await this.admin
        .from('diary_entries')
        .update(patch)
        .eq('id', row.id)
        .eq('user_id', row.user_id);
      if (upErr) throw upErr;
      changed += 1;
    }
    return changed;
  }

  async listDiaryEntries(userId: string): Promise<StoredDiaryEntry[]> {
    const { data, error } = await this.admin
      .from('diary_entries')
      .select('*')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (error) throw error;

    return (data || []).map((row) => {
      let plaintext = '';
      if (row.body_ciphertext && isEncryptedPayload(row.body_ciphertext)) {
        plaintext = decryptText(row.body_ciphertext, this.encryptionKey);
      } else if (typeof row.content === 'string') {
        // Safe read-through for any legacy unencrypted rows created before migration 0002
        plaintext = row.content;
      }

      return {
        id: row.id,
        userId: row.user_id,
        title: this.open(row.title) || undefined,
        date: row.date,
        formattedDate: row.formatted_date || undefined,
        content: plaintext,
        wordCount: Number(row.word_count || 0),
        mood: row.mood || 'Calm',
        moodSource: row.mood_source || 'auto',
        detectedLanguage: row.detected_language || undefined,
        aiSummary: this.open(row.ai_summary) || undefined,
        aiEnergy: row.ai_energy || undefined,
        aiThemes: Array.isArray(row.ai_themes)
          ? (row.ai_themes as unknown[]).map((t) => this.open(t)).filter(Boolean)
          : undefined,
        analyzedHash: row.analyzed_hash || undefined,
        location: this.open(row.location) || undefined,
        stickers: Array.isArray(row.stickers) ? row.stickers : [],
        attachedSong: row.attached_song || undefined,
        createdAt: Number(row.created_at || Date.now()),
        updatedAt: Number(row.updated_at || Date.now()),
      };
    });
  }

  async upsertDiaryEntry(userId: string, entry: StoredDiaryEntry): Promise<StoredDiaryEntry> {
    const ciphertext = encryptText(entry.content, this.encryptionKey);
    const { error } = await this.admin.from('diary_entries').upsert(
      {
        id: entry.id,
        user_id: userId,
        title: this.seal(entry.title),
        date: entry.date,
        formatted_date: entry.formattedDate ?? null,
        // Never write plaintext diary prose to the DB once encryption is enabled
        content: '',
        body_ciphertext: ciphertext,
        word_count: entry.wordCount,
        mood: entry.mood,
        mood_source: entry.moodSource,
        detected_language: entry.detectedLanguage ?? null,
        ai_summary: this.seal(entry.aiSummary),
        ai_energy: entry.aiEnergy ?? null,
        ai_themes: entry.aiThemes ? entry.aiThemes.map((t) => this.seal(t) ?? '') : null,
        analyzed_hash: entry.analyzedHash ?? null,
        location: this.seal(entry.location),
        stickers: entry.stickers || [],
        attached_song: entry.attachedSong ?? null,
        created_at: entry.createdAt,
        updated_at: entry.updatedAt,
      },
      { onConflict: 'id' }
    );
    if (error) throw error;
    return { ...entry, userId };
  }

  async deleteDiaryEntry(userId: string, entryId: string): Promise<boolean> {
    const { error } = await this.admin
      .from('diary_entries')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', entryId)
      .eq('user_id', userId);
    if (error) throw error;
    return true;
  }
}

/**
 * In-memory encrypted store strictly for automated tests & local dev without a Service Role Key.
 * Never instantiated in NODE_ENV=production.
 */
export class InMemoryNotesStore implements NotesSecurityStore {
  private readonly security = new Map<string, NotesSecurityRecord>();
  private readonly sessions = new Map<string, NotesUnlockSessionRecord>();
  private readonly entries = new Map<string, Map<string, StoredDiaryEntry & { ciphertext: string }>>();
  private readonly encryptionKey: string;

  constructor(encryptionKey: string) {
    this.encryptionKey = encryptionKey;
  }

  async getSecurity(userId: string): Promise<NotesSecurityRecord | null> {
    const rec = this.security.get(userId);
    return rec ? { ...rec } : null;
  }

  async upsertSecurity(record: NotesSecurityRecord): Promise<void> {
    this.security.set(record.userId, { ...record });
  }

  async createUnlockSession(
    userId: string,
    tokenHash: string,
    nowMs: number = Date.now()
  ): Promise<void> {
    this.sessions.set(tokenHash, {
      id: tokenHash.slice(0, 12),
      userId,
      tokenHash,
      expiresAtMs: nowMs + NOTES_UNLOCK_TTL_MS,
      revokedAtMs: null,
    });
  }

  async validateAndSlideSession(
    userId: string,
    tokenHash: string,
    nowMs: number = Date.now()
  ): Promise<boolean> {
    const session = this.sessions.get(tokenHash);
    if (!session || session.userId !== userId || session.revokedAtMs !== null) {
      return false;
    }
    if (session.expiresAtMs <= nowMs) {
      return false;
    }
    session.expiresAtMs = nowMs + NOTES_UNLOCK_TTL_MS;
    return true;
  }

  async revokeUnlockSession(tokenHash: string): Promise<void> {
    const session = this.sessions.get(tokenHash);
    if (session) session.revokedAtMs = Date.now();
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    for (const session of this.sessions.values()) {
      if (session.userId === userId && session.revokedAtMs === null) {
        session.revokedAtMs = Date.now();
      }
    }
  }

  async listDiaryEntries(userId: string): Promise<StoredDiaryEntry[]> {
    const userMap = this.entries.get(userId);
    if (!userMap) return [];
    return Array.from(userMap.values())
      .map((item) => ({
        ...item,
        content: decryptText(item.ciphertext, this.encryptionKey),
      }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async upsertDiaryEntry(userId: string, entry: StoredDiaryEntry): Promise<StoredDiaryEntry> {
    let userMap = this.entries.get(userId);
    if (!userMap) {
      userMap = new Map();
      this.entries.set(userId, userMap);
    }
    const ciphertext = encryptText(entry.content, this.encryptionKey);
    userMap.set(entry.id, { ...entry, userId, content: '', ciphertext });
    return { ...entry, userId };
  }

  async deleteDiaryEntry(userId: string, entryId: string): Promise<boolean> {
    const userMap = this.entries.get(userId);
    if (!userMap) return false;
    return userMap.delete(entryId);
  }

  /** Inspection helper for integration tests verifying plaintext is never stored raw */
  getRawStoredCiphertext(userId: string, entryId: string): string | null {
    return this.entries.get(userId)?.get(entryId)?.ciphertext ?? null;
  }
}
