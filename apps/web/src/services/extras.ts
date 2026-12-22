/**
 * Achievements + Cravings client (ADR-031). Demo mode keeps data in this browser only.
 */

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { getAuthHeaders, rpcClient, unwrapRpcEnvelope } from '../lib/rpc';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  canWriteLetterFor,
  computeCravingTotals,
  countWords,
  letterOpensOn,
} from '@chestlist/domain/achievementsCravings';
import type {
  Achievement,
  AchievementKind,
  Craving,
  CravingStatus,
  CravingTotals,
  FutureLetterStatus,
} from '@chestlist/domain/types';

export interface AchievementDraft {
  title: string;
  kind: AchievementKind;
  achievedOn: string;
  proofUrl: string | null;
  note: string;
}

async function getBearerToken(): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token ?? null;
}

async function isDemoMode(): Promise<boolean> {
  return isDevDemoModeEnabled() && !(await getBearerToken());
}

// ---------------- demo store ----------------
const DEMO_KEY = 'chestlist_dev_demo_extras_v1';
interface DemoState {
  achievements: Achievement[];
  cravings: Craving[];
}
function loadDemo(): DemoState {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) return JSON.parse(raw) as DemoState;
  } catch {
    // ignore
  }
  const year = getManilaDateString().slice(0, 4);
  return {
    achievements: [
      {
        id: 'demo-ach-1',
        title: 'Capstone proposal approved',
        kind: 'milestone',
        achievedOn: `${year}-10-15`,
        proofUrl: null,
        note: '',
        createdAt: new Date().toISOString(),
      },
    ],
    cravings: [
      {
        id: 'demo-cr-1',
        item: 'Mechanical keyboard',
        price: 2400,
        wantedOn: `${year}-11-20`,
        status: 'resisted',
        decidedOn: `${year}-11-22`,
        createdAt: new Date().toISOString(),
      },
    ],
  };
}
function saveDemo(s: DemoState) {
  try {
    localStorage.setItem(DEMO_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

// ---------------- Achievements ----------------
export async function listAchievements(): Promise<Achievement[]> {
  if (await isDemoMode()) {
    return [...loadDemo().achievements].sort((a, b) => b.achievedOn.localeCompare(a.achievedOn));
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.achievements.$get(undefined, { headers });
  const data = await unwrapRpcEnvelope<{ achievements: Achievement[] }>(res);
  return data.achievements;
}

export async function saveAchievement(draft: AchievementDraft, id?: string): Promise<Achievement> {
  if (await isDemoMode()) {
    const s = loadDemo();
    const prev = id ? s.achievements.find((a) => a.id === id) : undefined;
    const saved: Achievement = {
      ...draft,
      title: draft.title.trim(),
      proofPhotoUrl: prev?.proofPhotoUrl ?? null,
      id: id ?? `demo-ach-${Date.now()}`,
      createdAt: prev?.createdAt ?? new Date().toISOString(),
    };
    s.achievements = id
      ? s.achievements.map((a) => (a.id === id ? saved : a))
      : [...s.achievements, saved];
    saveDemo(s);
    return saved;
  }
  const headers = await getAuthHeaders();
  const res = id
    ? await rpcClient.api.v1.achievements[':id'].$put({ param: { id }, json: draft }, { headers })
    : await rpcClient.api.v1.achievements.$post({ json: draft }, { headers });
  const data = await unwrapRpcEnvelope<{ achievement: Achievement }>(res);
  return data.achievement;
}

export async function removeAchievement(id: string): Promise<void> {
  if (await isDemoMode()) {
    const s = loadDemo();
    s.achievements = s.achievements.filter((a) => a.id !== id);
    saveDemo(s);
    return;
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.achievements[':id'].$delete({ param: { id } }, { headers });
  await unwrapRpcEnvelope<{ deleted: boolean }>(res);
}

/**
 * Proof photo (ADR-063): asks for a private upload link, sends the already-compressed WebP
 * straight to private storage, then points the achievement at it.
 */
export async function uploadAchievementPhoto(
  id: string,
  photo: { blob: Blob; dataUrl: string; byteSize: number }
): Promise<Achievement> {
  if (await isDemoMode()) {
    const s = loadDemo();
    s.achievements = s.achievements.map((a) =>
      a.id === id ? { ...a, proofPhotoUrl: photo.dataUrl } : a
    );
    saveDemo(s);
    const found = s.achievements.find((a) => a.id === id);
    if (!found) throw new Error('That achievement was not found.');
    return found;
  }
  const headers = await getAuthHeaders();
  const grantRes = await rpcClient.api.v1.achievements[':id'].photo['upload-url'].$post(
    { param: { id }, json: { mimeType: 'image/webp', byteSize: photo.byteSize } },
    { headers }
  );
  const grant = await unwrapRpcEnvelope<{
    storageKey: string;
    mode: 'signed_url' | 'direct';
    uploadUrl: string | null;
  }>(grantRes);
  if (grant.mode === 'signed_url' && grant.uploadUrl) {
    const put = await fetch(grant.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/webp' },
      body: photo.blob,
    });
    if (!put.ok) throw new Error('Could not upload your photo. Check your connection and try again.');
  }
  const res = await rpcClient.api.v1.achievements[':id'].photo.$put(
    {
      param: { id },
      json: {
        storageKey: grant.storageKey,
        ...(grant.mode === 'direct' ? { imageBase64: photo.dataUrl } : {}),
      },
    },
    { headers }
  );
  const data = await unwrapRpcEnvelope<{ achievement: Achievement }>(res);
  return data.achievement;
}

export async function removeAchievementPhoto(id: string): Promise<void> {
  if (await isDemoMode()) {
    const s = loadDemo();
    s.achievements = s.achievements.map((a) => (a.id === id ? { ...a, proofPhotoUrl: null } : a));
    saveDemo(s);
    return;
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.achievements[':id'].photo.$delete(
    { param: { id } },
    { headers }
  );
  await unwrapRpcEnvelope<{ achievement: Achievement }>(res);
}

// ---------------- Cravings ----------------
export async function listCravings(
  year: number
): Promise<{ cravings: Craving[]; totals: CravingTotals }> {
  if (await isDemoMode()) {
    const all = loadDemo().cravings;
    return {
      cravings: all
        .filter((c) => c.wantedOn.startsWith(`${year}-`) || c.status === 'waiting')
        .sort((a, b) => b.wantedOn.localeCompare(a.wantedOn)),
      totals: computeCravingTotals(all, year),
    };
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.cravings.$get({ query: { year: String(year) } }, { headers });
  return unwrapRpcEnvelope<{ cravings: Craving[]; totals: CravingTotals }>(res);
}

export async function addCraving(item: string, price: number): Promise<Craving> {
  if (await isDemoMode()) {
    const s = loadDemo();
    const c: Craving = {
      id: `demo-cr-${Date.now()}`,
      item: item.trim(),
      price,
      wantedOn: getManilaDateString(),
      status: 'waiting',
      decidedOn: null,
      createdAt: new Date().toISOString(),
    };
    s.cravings.push(c);
    saveDemo(s);
    return c;
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.cravings.$post({ json: { item, price } }, { headers });
  const data = await unwrapRpcEnvelope<{ craving: Craving }>(res);
  return data.craving;
}

export async function decideCraving(id: string, status: CravingStatus): Promise<Craving> {
  if (await isDemoMode()) {
    const s = loadDemo();
    const today = getManilaDateString();
    s.cravings = s.cravings.map((c) =>
      c.id === id ? { ...c, status, decidedOn: status === 'waiting' ? null : today } : c
    );
    saveDemo(s);
    return s.cravings.find((c) => c.id === id)!;
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.cravings[':id'].decision.$put(
    { param: { id }, json: { status } },
    { headers }
  );
  const data = await unwrapRpcEnvelope<{ craving: Craving }>(res);
  return data.craving;
}

export async function removeCraving(id: string): Promise<void> {
  if (await isDemoMode()) {
    const s = loadDemo();
    s.cravings = s.cravings.filter((c) => c.id !== id);
    saveDemo(s);
    return;
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.cravings[':id'].$delete({ param: { id } }, { headers });
  await unwrapRpcEnvelope<{ deleted: boolean }>(res);
}

// ---------------- Letter to future me (ADR-032) ----------------
const DEMO_LETTER_KEY = 'chestlist_dev_demo_letters_v1';

export async function fetchLetter(year: number): Promise<FutureLetterStatus> {
  if (await isDemoMode()) {
    const today = getManilaDateString();
    const letters = JSON.parse(localStorage.getItem(DEMO_LETTER_KEY) ?? '{}') as Record<
      string,
      { body: string; writtenOn: string }
    >;
    const l = letters[String(year)];
    const opensOn = letterOpensOn(year);
    const isOpen = today >= opensOn;
    return {
      year,
      written: Boolean(l),
      writtenOn: l?.writtenOn ?? null,
      opensOn,
      isOpen,
      body: l && isOpen ? l.body : null,
      wordCount: l && isOpen ? countWords(l.body) : null,
    };
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.letters[':year'].$get(
    { param: { year: String(year) } },
    { headers }
  );
  return unwrapRpcEnvelope<FutureLetterStatus>(res);
}

export async function sealLetter(year: number, body: string): Promise<FutureLetterStatus> {
  if (await isDemoMode()) {
    const today = getManilaDateString();
    if (!canWriteLetterFor(year, today)) {
      throw new Error(`The ${year} letter can't be written now.`);
    }
    const letters = JSON.parse(localStorage.getItem(DEMO_LETTER_KEY) ?? '{}') as Record<
      string,
      unknown
    >;
    letters[String(year)] = { body: body.trim(), writtenOn: today };
    localStorage.setItem(DEMO_LETTER_KEY, JSON.stringify(letters));
    return fetchLetter(year);
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.letters[':year'].$put(
    { param: { year: String(year) }, json: { body } },
    { headers }
  );
  return unwrapRpcEnvelope<FutureLetterStatus>(res);
}
