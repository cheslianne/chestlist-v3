import { hc } from 'hono/client';
import type { AppType } from '@chestlist/api/rpc';
import { isSupabaseConfigured, supabase } from './supabase';

/**
 * End-to-end typed Hono RPC client for Chestlist's same-origin backend.
 * Imports strictly the compile-time `AppType` from `@chestlist/api/rpc` so zero
 * backend runtime code is bundled into the browser SPA.
 */
export async function getAuthHeaders(
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };
  if (isSupabaseConfigured) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`;
    }
  }
  return headers;
}

export async function unwrapRpcEnvelope<T>(
  res: Response,
  fallbackMessage = 'Something went wrong. Please try again.'
): Promise<T> {
  let payload: { data?: T | null; error?: { code?: string; message?: string } | null } = {};
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    payload = {};
  }
  if (!res.ok || payload.error || payload.data == null) {
    throw new Error(payload.error?.message || fallbackMessage);
  }
  return payload.data;
}

export function createRpcClient(baseUrl = '/') {
  return hc<AppType>(baseUrl, {
    init: {
      credentials: 'include',
    },
  });
}

export const rpcClient = createRpcClient('/');
