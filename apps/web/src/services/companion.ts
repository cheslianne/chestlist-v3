import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { getAuthHeaders, rpcClient, unwrapRpcEnvelope } from '../lib/rpc';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import {
  CHESTY_CLOSET_CATALOG,
  computeNextCheckinStreak,
  computeStarsFromLedger,
  DAILY_CHECKIN_STARS,
  HABIT_BLOOM_STARS,
  resolveChestyStage,
  SAVINGS_DEPOSIT_STARS,
  SUNDAY_RESET_STARS,
} from '@chestlist/domain/companion';
import type {
  CompanionDashboardPayload,
  CompanionProfile,
  RewardEventRecord,
} from '@chestlist/domain/types';

export type CompanionMilestoneKind = 'habit_bloom' | 'sunday_reset' | 'savings_deposit';

const DEMO_STORAGE_KEY = 'chestlist_dev_demo_companion_v1';

interface DemoCompanionState {
  profile: CompanionProfile;
  events: RewardEventRecord[];
  unlockedItemIds: string[];
}

async function getBearerToken(): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token ?? null;
}

async function shouldUseDevDemoStore(): Promise<boolean> {
  if (!isDevDemoModeEnabled()) return false;
  const token = await getBearerToken();
  return !token;
}

function loadDemoState(): DemoCompanionState {
  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoCompanionState;
      if (parsed && parsed.profile && Array.isArray(parsed.events)) {
        return parsed;
      }
    }
  } catch {
    // ignore storage read errors in demo mode
  }

  const today = getManilaDateString();
  const yesterday = addCalendarDays(today, -1);
  const twoDaysAgo = addCalendarDays(today, -2);
  const nowIso = new Date().toISOString();

  // Seed 35 starter Stars + 2-day streak (last check-in yesterday so "Say Hi (+5 ★)" is live!)
  const initial: DemoCompanionState = {
    profile: {
      name: 'Chesty',
      currentStreak: 2,
      bestStreak: 4,
      lastCheckinDate: yesterday,
      equippedHat: 'hat-beret',
      equippedAccessory: null,
      equippedAura: null,
    },
    events: [
      {
        id: 'demo-star-3',
        kind: 'habit_bloom',
        deltaStars: HABIT_BLOOM_STARS,
        label: 'Daily Habit Tree Full Bloom',
        dedupeKey: `habit_bloom:${yesterday}`,
        createdAt: nowIso,
      },
      {
        id: 'demo-star-2',
        kind: 'sunday_reset',
        deltaStars: SUNDAY_RESET_STARS,
        label: 'Sunday Reset Completed',
        dedupeKey: `sunday_reset:${twoDaysAgo}`,
        createdAt: nowIso,
      },
      {
        id: 'demo-star-1',
        kind: 'bonus',
        deltaStars: 10,
        label: 'Welcome to Chestlist v4.0',
        dedupeKey: 'welcome_bonus',
        createdAt: nowIso,
      },
    ],
    unlockedItemIds: ['hat-beret'],
  };

  saveDemoState(initial);
  return initial;
}

function saveDemoState(state: DemoCompanionState): void {
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

function buildDemoDashboard(state: DemoCompanionState): CompanionDashboardPayload {
  const todayStr = getManilaDateString();
  const { starsBalance, lifetimeStars } = computeStarsFromLedger(state.events);
  const stageMeta = resolveChestyStage(lifetimeStars);

  return {
    todayStr,
    companion: state.profile,
    checkedInToday: state.profile.lastCheckinDate === todayStr,
    starsBalance,
    lifetimeStars,
    stageInfo: stageMeta.current,
    progressToNextPct: stageMeta.progressToNextPct,
    starsNeededForNext: stageMeta.starsNeededForNext,
    unlockedItemIds: Array.from(new Set(['hat-beret', ...state.unlockedItemIds])),
    catalog: [...CHESTY_CLOSET_CATALOG],
    recentEvents: state.events.slice(0, 15),
  };
}

export async function fetchCompanionDashboard(): Promise<CompanionDashboardPayload> {
  if (await shouldUseDevDemoStore()) {
    return buildDemoDashboard(loadDemoState());
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.companion.$get(undefined, { headers });
  return unwrapRpcEnvelope<CompanionDashboardPayload>(res, 'Could not update Chesty right now.');
}

export async function checkinCompanion(): Promise<{
  alreadyCheckedIn: boolean;
  starsAwarded: number;
  dashboard: CompanionDashboardPayload;
}> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    const todayStr = getManilaDateString();
    const streak = computeNextCheckinStreak({
      todayStr,
      lastCheckinDate: state.profile.lastCheckinDate,
      currentStreak: state.profile.currentStreak,
      bestStreak: state.profile.bestStreak,
    });

    let starsAwarded = 0;
    if (!streak.alreadyCheckedInToday) {
      const dedupeKey = `daily_checkin:${todayStr}`;
      if (!state.events.some((e) => e.dedupeKey === dedupeKey)) {
        state.events.unshift({
          id: `demo-star-${Date.now()}`,
          kind: 'daily_checkin',
          deltaStars: DAILY_CHECKIN_STARS,
          label: `Daily calm check-in (${todayStr})`,
          dedupeKey,
          createdAt: new Date().toISOString(),
        });
        starsAwarded = DAILY_CHECKIN_STARS;
      }
      state.profile = {
        ...state.profile,
        currentStreak: streak.currentStreak,
        bestStreak: streak.bestStreak,
        lastCheckinDate: streak.lastCheckinDate,
      };
      saveDemoState(state);
    }

    return {
      alreadyCheckedIn: streak.alreadyCheckedInToday,
      starsAwarded,
      dashboard: buildDemoDashboard(state),
    };
  }

  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.companion.checkin.$post(undefined, { headers });
  return unwrapRpcEnvelope<{
    alreadyCheckedIn: boolean;
    starsAwarded: number;
    dashboard: CompanionDashboardPayload;
  }>(res, 'Could not update Chesty right now.');
}

const MILESTONE_META: Record<CompanionMilestoneKind, { stars: number; label: string }> = {
  habit_bloom: { stars: HABIT_BLOOM_STARS, label: 'Daily Habit Tree Full Bloom' },
  sunday_reset: { stars: SUNDAY_RESET_STARS, label: 'Sunday Reset Completed' },
  savings_deposit: { stars: SAVINGS_DEPOSIT_STARS, label: 'Alkansya Savings Deposit' },
};

export async function awardCompanionMilestone(
  kind: CompanionMilestoneKind,
  date?: string
): Promise<{
  awarded: boolean;
  starsAwarded: number;
  dashboard: CompanionDashboardPayload;
}> {
  const dateStr = date || getManilaDateString();

  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    const dedupeKey = `${kind}:${dateStr}`;
    const already = state.events.some((e) => e.dedupeKey === dedupeKey);
    const meta = MILESTONE_META[kind];
    if (!already) {
      state.events.unshift({
        id: `demo-star-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        kind,
        deltaStars: meta.stars,
        label: meta.label,
        dedupeKey,
        createdAt: new Date().toISOString(),
      });
      saveDemoState(state);
    }
    return {
      awarded: !already,
      starsAwarded: already ? 0 : meta.stars,
      dashboard: buildDemoDashboard(state),
    };
  }

  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.companion.reward.$post(
    { json: { kind, date: dateStr } },
    { headers }
  );
  return unwrapRpcEnvelope<{
    awarded: boolean;
    starsAwarded: number;
    dashboard: CompanionDashboardPayload;
  }>(res, 'Could not update Chesty right now.');
}

export async function updateCompanionProfile(patch: {
  name?: string;
  equippedHat?: string | null;
  equippedAccessory?: string | null;
  equippedAura?: string | null;
}): Promise<CompanionDashboardPayload> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    const unlocked = new Set(['hat-beret', ...state.unlockedItemIds]);

    const validateSlot = (
      itemId: string | null | undefined,
      slot: 'hat' | 'accessory' | 'aura'
    ) => {
      if (itemId == null) return true;
      const item = CHESTY_CLOSET_CATALOG.find((c) => c.id === itemId && c.slot === slot);
      return Boolean(item && unlocked.has(itemId));
    };

    if (
      !validateSlot(patch.equippedHat, 'hat') ||
      !validateSlot(patch.equippedAccessory, 'accessory') ||
      !validateSlot(patch.equippedAura, 'aura')
    ) {
      throw new Error('Unlock this Closet item with Stars first before equipping it.');
    }

    const nextName = patch.name !== undefined ? patch.name.trim().slice(0, 32) : state.profile.name;
    state.profile = {
      ...state.profile,
      name: nextName || 'Chesty',
      equippedHat: patch.equippedHat !== undefined ? patch.equippedHat : state.profile.equippedHat,
      equippedAccessory:
        patch.equippedAccessory !== undefined
          ? patch.equippedAccessory
          : state.profile.equippedAccessory,
      equippedAura:
        patch.equippedAura !== undefined ? patch.equippedAura : state.profile.equippedAura,
    };
    saveDemoState(state);
    return buildDemoDashboard(state);
  }

  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.companion.profile.$patch({ json: patch }, { headers });
  const data = await unwrapRpcEnvelope<{ dashboard: CompanionDashboardPayload }>(
    res,
    'Could not update Chesty right now.'
  );
  return data.dashboard;
}

export async function unlockCompanionItem(itemId: string): Promise<{
  alreadyUnlocked: boolean;
  dashboard: CompanionDashboardPayload;
}> {
  if (await shouldUseDevDemoStore()) {
    const state = loadDemoState();
    const catalogItem = CHESTY_CLOSET_CATALOG.find((i) => i.id === itemId);
    if (!catalogItem) {
      throw new Error('Closet item not found.');
    }

    const unlocked = new Set(['hat-beret', ...state.unlockedItemIds]);
    if (unlocked.has(itemId)) {
      return { alreadyUnlocked: true, dashboard: buildDemoDashboard(state) };
    }

    const { starsBalance } = computeStarsFromLedger(state.events);
    if (starsBalance < catalogItem.costStars) {
      throw new Error(
        `You need ${catalogItem.costStars - starsBalance} more Stars to unlock ${catalogItem.label}.`
      );
    }

    if (catalogItem.costStars > 0) {
      state.events.unshift({
        id: `demo-star-${Date.now()}`,
        kind: 'closet_unlock',
        deltaStars: -catalogItem.costStars,
        label: `Unlocked ${catalogItem.label}`,
        dedupeKey: `closet_unlock:${itemId}`,
        createdAt: new Date().toISOString(),
      });
    }

    state.unlockedItemIds = Array.from(new Set([...state.unlockedItemIds, itemId]));
    if (catalogItem.slot === 'hat') state.profile.equippedHat = itemId;
    if (catalogItem.slot === 'accessory') state.profile.equippedAccessory = itemId;
    if (catalogItem.slot === 'aura') state.profile.equippedAura = itemId;
    saveDemoState(state);

    return { alreadyUnlocked: false, dashboard: buildDemoDashboard(state) };
  }

  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.companion.closet[':itemId'].unlock.$post(
    { param: { itemId } },
    { headers }
  );
  return unwrapRpcEnvelope<{
    alreadyUnlocked: boolean;
    dashboard: CompanionDashboardPayload;
  }>(res, 'Could not update Chesty right now.');
}
