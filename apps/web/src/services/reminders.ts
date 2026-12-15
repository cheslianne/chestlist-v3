/**
 * Reminders client (ADR-039): settings, and turning notifications on or off for this
 * phone or browser (Web Push through the service worker).
 */
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { getAuthHeaders, rpcClient, unwrapRpcEnvelope } from '../lib/rpc';
import {
  DEFAULT_REMINDER_SETTINGS,
  normalizeReminderSettings,
  type ReminderSettings,
} from '@chestlist/domain/reminders';

export interface RemindersInfo {
  settings: ReminderSettings;
  devices: number;
  publicKey: string | null;
  /** Demo mode can't receive real notifications. */
  demo?: boolean;
}

const DEMO_KEY = 'chestlist_dev_demo_reminders_v1';

async function token(): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token ?? null;
}

async function isDemo(): Promise<boolean> {
  return isDevDemoModeEnabled() && !(await token());
}

export async function fetchReminders(): Promise<RemindersInfo> {
  if (await isDemo()) {
    let saved: unknown;
    try {
      saved = JSON.parse(localStorage.getItem(DEMO_KEY) ?? 'null');
    } catch {
      saved = null;
    }
    return {
      settings: saved ? normalizeReminderSettings(saved) : { ...DEFAULT_REMINDER_SETTINGS },
      devices: 0,
      publicKey: null,
      demo: true,
    };
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.reminders.$get(undefined, { headers });
  return unwrapRpcEnvelope<RemindersInfo>(res, 'Could not reach reminders right now.');
}

export async function saveReminderSettings(settings: ReminderSettings): Promise<ReminderSettings> {
  const clean = normalizeReminderSettings(settings);
  if (await isDemo()) {
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify(clean));
    } catch {
      // ignore
    }
    return clean;
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.reminders.settings.$put(
    { json: clean as unknown as Record<string, unknown> },
    { headers }
  );
  const data = await unwrapRpcEnvelope<{ settings: ReminderSettings }>(
    res,
    'Could not reach reminders right now.'
  );
  return data.settings;
}

/** What this phone/browser supports and has allowed. */
export type PushSupport = 'unsupported' | 'denied' | 'default' | 'granted';

export function pushSupport(): PushSupport {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    return 'unsupported';
  }
  return Notification.permission as PushSupport;
}

function keyBytes(base64Url: string): Uint8Array {
  const padded = (base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const model = /Android [\d.]+; ([^;)]+)/.exec(ua)?.[1];
  if (model) return model.trim().slice(0, 60);
  if (/iPhone|iPad/.test(ua)) return 'iPhone or iPad';
  return 'This browser';
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) return existing;
  // Not registered yet (first visit): register now so notifications can be shown.
  return navigator.serviceWorker.register('/sw.js').catch(() => null);
}

export async function isThisDeviceOn(): Promise<boolean> {
  if (pushSupport() !== 'granted') return false;
  const reg = await registration();
  return Boolean(await reg?.pushManager.getSubscription());
}

/** Asks for permission (from a tap) and adds this device. */
export async function turnOnThisDevice(publicKey: string): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notifications are blocked for Chestlist. Allow them in your phone settings, then try again.'
        : 'Chestlist needs permission to send notifications.'
    );
  }
  const reg = await registration();
  if (!reg) throw new Error('This browser cannot receive Chestlist notifications.');
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey) as BufferSource,
    }));
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('This device could not be added.');
  }
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.reminders.subscribe.$post(
    {
      json: {
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        deviceLabel: deviceLabel(),
      },
    },
    { headers }
  );
  await unwrapRpcEnvelope<{ ok: boolean }>(res, 'Could not reach reminders right now.');
}

export async function turnOffThisDevice(): Promise<void> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await getAuthHeaders()
    .then((headers) =>
      rpcClient.api.v1.reminders.unsubscribe.$post(
        { json: { endpoint: sub.endpoint } },
        { headers }
      )
    )
    .then((res) => unwrapRpcEnvelope<{ ok: boolean }>(res))
    .catch(() => undefined);
  await sub.unsubscribe().catch(() => undefined);
}

export async function sendTestReminder(): Promise<{ devices: number; delivered: number }> {
  const headers = await getAuthHeaders();
  const res = await rpcClient.api.v1.reminders.test.$post(undefined, { headers });
  return unwrapRpcEnvelope<{ devices: number; delivered: number }>(
    res,
    'Could not reach reminders right now.'
  );
}
