import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../apps/web/src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } },
}));
vi.mock('../../../apps/web/src/lib/demoMode', () => ({ isDevDemoModeEnabled: () => false }));

import {
  fetchCheckinDay,
  flushOfflineCheckins,
  OFFLINE_CHECKINS_KEY,
  pendingOfflineCheckins,
  saveCheckin,
} from '../../../apps/web/src/services/checkins';

const store = new Map<string, string>();
const ok = (checkin: Record<string, unknown>) =>
  new Response(
    JSON.stringify({
      data: {
        checkin,
        auto: { sleepMinutes: null, deepSleepMinutes: null, steps: null, hydrationCups: null },
        streak: { current: 3, best: 5 },
      },
      error: null,
    }),
    { status: 200 }
  );

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('window', { dispatchEvent: () => true });
  vi.stubGlobal('CustomEvent', class {});
});
afterEach(() => vi.unstubAllGlobals());

describe('offline check-ins (ADR-037)', () => {
  it('saves on the device when offline, then sends the queue in order once online', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    const first = await saveCheckin({ date: '2026-12-20', part: 'morning', energy: 4 });
    expect(first).toMatchObject({ queued: true, offline: true, checkin: { energy: 4 } });
    const second = await saveCheckin({
      date: '2026-12-20',
      part: 'night',
      emotions: ['happy'],
      positive: 'Passed my OJT eval',
    });
    expect(second.checkin).toMatchObject({ energy: 4, emotions: ['happy'] });
    expect(pendingOfflineCheckins()).toBe(2);

    // Opening the card offline shows the saved copy.
    const reopened = await fetchCheckinDay('2026-12-20');
    expect(reopened).toMatchObject({ offline: true, checkin: { positive: 'Passed my OJT eval' } });

    const sent: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      sent.push(body);
      return ok({ logDate: body.date });
    });
    expect(await flushOfflineCheckins()).toBe(2);
    expect(sent.map((b) => b.part)).toEqual(['morning', 'night']);
    expect(pendingOfflineCheckins()).toBe(0);
  });

  it('keeps the queue when the server is unreachable or the session is missing', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await saveCheckin({ date: '2026-12-21', part: 'morning', energy: 2 });
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(JSON.stringify({ data: null, error: { message: 'x' } }), { status: 401 })
    );
    expect(await flushOfflineCheckins()).toBe(0);
    expect(pendingOfflineCheckins()).toBe(1);
  });

  it('drops only a save the server calls invalid', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await saveCheckin({ date: '2026-12-22', part: 'morning', energy: 3 });
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(JSON.stringify({ data: null, error: { message: 'bad' } }), { status: 400 })
    );
    expect(await flushOfflineCheckins()).toBe(1);
    expect(pendingOfflineCheckins()).toBe(0);
  });

  it('keeps at most 3 days on the device', async () => {
    for (const d of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']) {
      vi.stubGlobal('fetch', async () => ok({ logDate: d, emotions: [] }));
      await fetchCheckinDay(d);
    }
    const kept = Object.keys(JSON.parse(store.get(OFFLINE_CHECKINS_KEY)!).days);
    expect(kept).toEqual(['2026-12-02', '2026-12-03', '2026-12-04']);
  });
});
