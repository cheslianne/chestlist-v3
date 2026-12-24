import React, { useEffect, useState } from 'react';
import { RefreshCw, Watch } from 'lucide-react';
import { StitchButton, StitchCard } from '../../components/ui';
import { cn } from '../../lib/cn';
import {
  fetchIntervalsStatus,
  syncIntervals,
  type IntervalsStatus,
} from '../../services/intervals';

interface IntervalsSyncCardProps {
  onSynced: () => Promise<void> | void;
  showToast?: (message: string) => void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Energy & Cycle: watch data through Intervals.icu (ADR-069). Hidden until it is set up. */
export const IntervalsSyncCard: React.FC<IntervalsSyncCardProps> = ({ onSynced, showToast }) => {
  const [status, setStatus] = useState<IntervalsStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    fetchIntervalsStatus()
      .then((s) => {
        if (!ignore) setStatus(s);
      })
      .catch(() => undefined);
    return () => {
      ignore = true;
    };
  }, []);

  if (!status?.connected) return null;

  const handleSync = async () => {
    setSyncing(true);
    setError(null);
    try {
      const res = await syncIntervals();
      setStatus({ connected: true, lastSyncedAt: new Date().toISOString() });
      await onSynced();
      const parts = [
        res.daysUpdated > 0 && plural(res.daysUpdated, 'day'),
        res.workoutsAdded > 0 && plural(res.workoutsAdded, 'workout'),
      ].filter(Boolean);
      showToast?.(
        parts.length > 0
          ? `Synced ${parts.join(' and ')} from your watch.`
          : 'Everything from your watch is already here.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach Intervals.icu right now.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <StitchCard className="space-y-3" aria-labelledby="watch-sync-title">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-full bg-[var(--c-secondary-soft)] text-[var(--c-secondary-ink)] flex items-center justify-center shrink-0">
            <Watch className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id="watch-sync-title" className="font-display text-[21px] text-[var(--c-tertiary)]">
              Watch sync
            </h2>
            <p className="text-[12px] font-semibold text-[var(--c-muted)]">
              Sleep, sleep score, resting heart rate, steps and workouts from Huawei Health, through
              Intervals.icu. Syncs when you open Chestlist. Sleep you typed yourself stays as it is.
            </p>
            {status.lastSyncedAt && (
              <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                Last sync: {new Date(status.lastSyncedAt).toLocaleString()}
              </p>
            )}
          </div>
        </div>
        <StitchButton
          type="button"
          size="sm"
          className="shrink-0 self-start sm:self-center"
          disabled={syncing}
          onClick={() => void handleSync()}
        >
          <RefreshCw className={cn('w-3.5 h-3.5', syncing && 'animate-spin')} aria-hidden="true" />
          <span>{syncing ? 'Syncing...' : 'Sync now'}</span>
        </StitchButton>
      </div>
      {error && (
        <p role="alert" className="text-xs font-bold text-[var(--c-alert)]">
          {error}
        </p>
      )}
    </StitchCard>
  );
};
