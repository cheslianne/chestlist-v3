import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { DiaryEntry, NotesPinState } from '@chestlist/domain/types';

export interface ServerPinVerifyResult {
  success: boolean;
  isLocked: boolean;
  remainingLockoutSeconds: number;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (isSupabaseConfigured) {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }
  return headers;
}

async function notesFetch<T>(path: string, init: RequestInit = {}): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
  error: { code?: string; message?: string } | null;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/v1/notes${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...headers,
      ...(init.headers || {}),
    },
  });

  let payload: { data?: T | null; error?: { code?: string; message?: string } | null } = {};
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    payload = {};
  }

  return {
    ok: res.ok,
    status: res.status,
    data: payload.data ?? null,
    error: payload.error ?? null,
  };
}

export async function fetchServerNotesPinState(): Promise<NotesPinState & { isUnlocked: boolean }> {
  const res = await notesFetch<{
    isConfigured: boolean;
    failedAttempts: number;
    lockedUntil: number;
    lockoutDurationLevel: number;
    isUnlocked: boolean;
  }>('/pin-status', { method: 'GET' });

  if (!res.ok || !res.data) {
    throw new Error(res.error?.message || 'Could not load Diary lock status.');
  }

  return {
    pinHash: '', // Server never returns PIN hashes to the browser (ADR-006)
    isConfigured: res.data.isConfigured,
    failedAttempts: res.data.failedAttempts,
    lockedUntil: res.data.lockedUntil,
    lockoutDurationLevel: res.data.lockoutDurationLevel,
    isUnlocked: res.data.isUnlocked,
  };
}

export async function setServerNotesPin(pin: string): Promise<boolean> {
  const res = await notesFetch<{ isConfigured: boolean }>('/pin/set', {
    method: 'POST',
    body: JSON.stringify({ pin }),
  });
  if (!res.ok) {
    throw new Error(res.error?.message || 'Could not save your Diary PIN.');
  }
  return true;
}

export async function unlockServerNotesWithPin(pin: string): Promise<ServerPinVerifyResult> {
  const res = await notesFetch<ServerPinVerifyResult>('/unlock', {
    method: 'POST',
    body: JSON.stringify({ pin }),
  });

  if (res.ok && res.data?.success) {
    return { success: true, isLocked: false, remainingLockoutSeconds: 0 };
  }

  if (res.status === 401 || res.status === 429) {
    return {
      success: false,
      isLocked: Boolean(res.data?.isLocked),
      remainingLockoutSeconds: Number(res.data?.remainingLockoutSeconds || 0),
    };
  }

  throw new Error(res.error?.message || 'Could not verify your Diary PIN.');
}

export async function lockServerNotes(): Promise<void> {
  await notesFetch('/lock', { method: 'POST' });
}

export async function resetServerNotesPinWithPassword(
  password: string,
  newPin: string
): Promise<boolean> {
  const res = await notesFetch<{ reset: boolean }>('/pin/reset', {
    method: 'POST',
    body: JSON.stringify({ password, newPin }),
  });
  if (!res.ok) {
    throw new Error(res.error?.message || 'Could not reset your Diary PIN.');
  }
  return true;
}

export async function fetchServerDiaryEntries(): Promise<DiaryEntry[]> {
  const res = await notesFetch<{ entries: DiaryEntry[] }>('/entries', { method: 'GET' });
  if (res.status === 423) {
    return [];
  }
  if (!res.ok || !res.data) {
    throw new Error(res.error?.message || 'Could not load your Private Diary.');
  }
  return res.data.entries;
}

export async function saveServerDiaryEntry(entry: Partial<DiaryEntry> & {
  date: string;
  content: string;
}): Promise<DiaryEntry> {
  const res = await notesFetch<{ entry: DiaryEntry }>('/entries', {
    method: 'POST',
    body: JSON.stringify(entry),
  });
  if (!res.ok || !res.data?.entry) {
    throw new Error(res.error?.message || 'Could not save your diary entry.');
  }
  return res.data.entry;
}

export async function deleteServerDiaryEntry(entryId: string): Promise<boolean> {
  const res = await notesFetch<{ deleted: boolean }>(`/entries/${encodeURIComponent(entryId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error(res.error?.message || 'Could not delete diary entry.');
  }
  return true;
}
