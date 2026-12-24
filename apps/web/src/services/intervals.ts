/** Huawei watch data through Intervals.icu (ADR-069). The API key stays on the server. */
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { getAuthHeaders, rpcClient, unwrapRpcEnvelope } from '../lib/rpc';

export interface IntervalsStatus {
  connected: boolean;
  lastSyncedAt: string | null;
}

export interface IntervalsSyncResult {
  skipped: boolean;
  daysUpdated: number;
  workoutsAdded: number;
}

const routes = rpcClient.api.v1.integrations.intervals;

export async function fetchIntervalsStatus(): Promise<IntervalsStatus> {
  const headers = await getAuthHeaders();
  if (!headers.Authorization && isDevDemoModeEnabled()) {
    return { connected: false, lastSyncedAt: null };
  }
  const res = await routes.status.$get(undefined, { headers });
  return unwrapRpcEnvelope<IntervalsStatus>(res, 'Could not check Intervals.icu right now.');
}

export async function syncIntervals(auto = false): Promise<IntervalsSyncResult> {
  const headers = await getAuthHeaders();
  const res = await routes.sync.$post({ json: { auto } }, { headers });
  return unwrapRpcEnvelope<IntervalsSyncResult>(res, 'Could not reach Intervals.icu right now.');
}

/** Quiet sync when Chestlist opens. Never throws; returns how much changed. */
export async function autoSyncIntervals(): Promise<number> {
  try {
    if (!(await fetchIntervalsStatus()).connected) return 0;
    const res = await syncIntervals(true);
    return res.daysUpdated + res.workoutsAdded;
  } catch {
    return 0;
  }
}
