import React, { useState } from 'react';
import { CalendarDays, Link2, Loader2, RefreshCw, ShieldCheck, Unlink, X } from 'lucide-react';

import type { GoogleCalendarStatus } from '../../types';

import {
  connectGoogleCalendar,
  disconnectGoogleCalendar,
  refreshGoogleCalendar,
} from '../../services/planner';
import { StitchButton, StitchCard, StitchMedallion } from '../../components/ui';

interface GoogleCalendarCardProps {
  status: GoogleCalendarStatus | undefined;
  onChanged: () => Promise<void>;
  onClose: () => void;
  showToast?: (message: string) => void;
}

function timeAgo(iso: string | null): string {
  if (!iso) return 'never';
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * Connect a Google Calendar by its "Secret address in iCal format" (ADR-028).
 * Read-only and one-way: Google events show in Planner; Chestlist never changes Google.
 */
export const GoogleCalendarCard: React.FC<GoogleCalendarCardProps> = ({
  status,
  onChanged,
  onClose,
  showToast,
}) => {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<'connect' | 'refresh' | 'disconnect' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: 'connect' | 'refresh' | 'disconnect') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'connect') {
        const res = await connectGoogleCalendar(link);
        setLink('');
        showToast?.(
          `Google Calendar connected${res.calendarName ? ` (${res.calendarName})` : ''}: ${res.eventCount} event${res.eventCount === 1 ? '' : 's'} added to Planner.`
        );
      } else if (kind === 'refresh') {
        const res = await refreshGoogleCalendar();
        showToast?.(res.lastError ?? 'Google Calendar is up to date.');
      } else {
        await disconnectGoogleCalendar();
        showToast?.('Google Calendar disconnected. Its events were removed from Planner.');
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const connected = Boolean(status?.connected);

  return (
    <StitchCard className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <StitchMedallion tone="secondary" size="sm">
            <CalendarDays className="w-4 h-4" />
          </StitchMedallion>
          <div>
            <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">Google Calendar</h2>
            <p className="text-[11px] font-semibold text-[var(--c-muted)]">
              Read-only: your Google events show in Planner. Edit them in Google Calendar.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Google Calendar settings"
          className="p-1.5 rounded-full text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {connected ? (
        <div className="space-y-3">
          <div className="rounded-[14px] bg-[var(--c-secondary-soft)] border border-[var(--c-secondary)]/30 px-3.5 py-3">
            <p className="text-sm font-extrabold text-[var(--c-tertiary)]">
              Connected{status?.calendarName ? ` to ${status.calendarName}` : ''}
            </p>
            <p className="text-[11px] font-semibold text-[var(--c-muted)]">
              {status?.eventCount ?? 0} events from the last 2 months and next 6 months · Updated{' '}
              {timeAgo(status?.lastSyncedAt ?? null)} · Refreshes every 30 minutes
            </p>
          </div>
          {!status?.lastError && (status?.eventCount ?? 0) === 0 && (
            <p className="text-xs font-semibold text-[var(--c-tertiary)]">
              No events found between 2 months ago and 6 months from now. If your events are in a
              different Google calendar (for example a School or Work calendar), open that
              calendar's settings instead and paste its own secret address.
            </p>
          )}
          {status?.lastError && (
            <p className="text-xs font-bold text-[var(--c-alert)]">{status.lastError}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <StitchButton
              size="sm"
              variant="secondary"
              disabled={busy !== null}
              onClick={() => void run('refresh')}
            >
              {busy === 'refresh' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Refresh now</span>
            </StitchButton>
            <StitchButton
              size="sm"
              variant="outlined"
              disabled={busy !== null}
              onClick={() => void run('disconnect')}
            >
              <Unlink className="w-3.5 h-3.5" />
              <span>Disconnect</span>
            </StitchButton>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <ol className="list-decimal pl-5 space-y-1 text-xs font-semibold text-[var(--c-tertiary)]">
            <li>Open Google Calendar on a computer (calendar.google.com).</li>
            <li>
              Go to <strong>Settings</strong>, then click your calendar under{' '}
              <strong>Settings for my calendars</strong>.
            </li>
            <li>
              Scroll to <strong>Integrate calendar</strong> and copy the{' '}
              <strong>Secret address in iCal format</strong>.
            </li>
            <li>Paste it below.</li>
          </ol>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (link.trim()) void run('connect');
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <label className="sr-only" htmlFor="google-ical-link">
              Secret address in iCal format
            </label>
            <input
              id="google-ical-link"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              disabled={busy !== null}
              className="h-9 flex-1 min-w-[220px] rounded-[11px] border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] px-3 text-sm font-semibold text-[var(--c-tertiary)]"
            />
            <StitchButton type="submit" size="sm" disabled={busy !== null || !link.trim()}>
              {busy === 'connect' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              <span>{busy === 'connect' ? 'Checking link…' : 'Connect'}</span>
            </StitchButton>
          </form>
          <p className="text-[11px] font-semibold text-[var(--c-muted)] flex items-start gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--c-secondary)] shrink-0 mt-0.5" />
            <span>
              Treat this link like a password: anyone with it can see your events. Chestlist stores
              it encrypted and only uses it to read from Google. If it ever leaks, reset it in
              Google Calendar and paste the new one here.
            </span>
          </p>
        </div>
      )}

      {error && <p className="text-xs font-bold text-[var(--c-alert)]">{error}</p>}
    </StitchCard>
  );
};
