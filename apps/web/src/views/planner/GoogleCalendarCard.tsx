import React, { useState } from 'react';
import {
  CalendarDays,
  Link2,
  Loader2,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Unlink,
  X,
} from 'lucide-react';

import type { GoogleCalendarStatus } from '@chestlist/domain/types';

import {
  connectGoogleCalendar,
  disconnectGoogleCalendar,
  getGoogleCalendarAuthUrl,
  refreshGoogleCalendar,
} from '../../services/planner';
import { StitchButton, StitchCard, StitchMedallion } from '../../components/ui';

interface GoogleCalendarCardProps {
  status: GoogleCalendarStatus | undefined;
  onChanged: () => Promise<void>;
  onClose: () => void;
  showToast?: (message: string) => void;
}

type BusyKind = 'signin' | 'connect' | 'refresh' | 'disconnect';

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
 * Connects Google Calendar read-only. Preferred: sign in with Google (ADR-029), which brings in
 * every calendar shown in Google Calendar, holidays and birthdays included. Fallback: one
 * calendar's secret iCal link (ADR-028). Chestlist never changes anything in Google.
 */
export const GoogleCalendarCard: React.FC<GoogleCalendarCardProps> = ({
  status,
  onChanged,
  onClose,
  showToast,
}) => {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<BusyKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  const connected = Boolean(status?.connected);
  const viaApi = status?.method === 'api';
  const apiConfigured = Boolean(status?.apiConfigured);
  const calendars = status?.calendars ?? [];

  const run = async (kind: BusyKind) => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'signin') {
        // Leaves Chestlist for Google's sign-in page; Google sends the browser back after.
        window.location.assign(await getGoogleCalendarAuthUrl());
        return;
      }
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
    }
    setBusy(null);
  };

  const signInButton = (label: string) => (
    <StitchButton size="sm" disabled={busy !== null} onClick={() => void run('signin')}>
      {busy === 'signin' ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : (
        <LogIn className="w-3.5 h-3.5" />
      )}
      <span>{busy === 'signin' ? 'Opening Google…' : label}</span>
    </StitchButton>
  );

  const linkForm = (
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
        <StitchButton
          type="submit"
          size="sm"
          variant={apiConfigured ? 'secondary' : undefined}
          disabled={busy !== null || !link.trim()}
        >
          {busy === 'connect' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Link2 className="w-3.5 h-3.5" />
          )}
          <span>{busy === 'connect' ? 'Checking link…' : 'Connect link'}</span>
        </StitchButton>
      </form>
      <p className="text-[12px] font-semibold text-[var(--c-muted)] flex items-start gap-1.5">
        <ShieldCheck className="w-3.5 h-3.5 text-[var(--c-secondary-ink)] shrink-0 mt-0.5" />
        <span>
          Treat this link like a password: anyone with it can see your events. Chestlist stores it
          encrypted. A link covers one calendar only, without birthdays or holidays.
        </span>
      </p>
    </div>
  );

  return (
    <StitchCard className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <StitchMedallion tone="secondary" size="sm">
            <CalendarDays className="w-4 h-4" />
          </StitchMedallion>
          <div>
            <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">Google Calendar</h2>
            <p className="text-[12px] font-semibold text-[var(--c-muted)]">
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
          <div className="rounded-[14px] bg-[var(--c-secondary-soft)] border border-[var(--c-secondary)]/30 px-3.5 py-3 space-y-2">
            <div>
              <p className="text-sm font-extrabold text-[var(--c-tertiary)]">
                {viaApi
                  ? `Connected with Google${status?.calendarName ? ` (${status.calendarName})` : ''}`
                  : `Connected by link${status?.calendarName ? ` to ${status.calendarName}` : ''}`}
              </p>
              <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                {status?.eventCount ?? 0} event days ·{' '}
                {viaApi ? 'last 2 months to next 13 months' : 'last 2 months to next 6 months'} ·
                Updated {timeAgo(status?.lastSyncedAt ?? null)} · Refreshes every 30 minutes
              </p>
            </div>
            {viaApi && calendars.length > 0 && (
              <ul
                className="flex flex-wrap gap-x-3 gap-y-1"
                aria-label="Calendars shown in Planner"
              >
                {calendars.map((c) => (
                  <li
                    key={c.name}
                    className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--c-tertiary)]"
                  >
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10"
                      style={{ backgroundColor: c.color ?? 'var(--c-secondary)' }}
                    />
                    {c.name}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {status?.lastError && (
            <p className="text-xs font-bold text-[var(--c-alert)]">{status.lastError}</p>
          )}
          {!viaApi && apiConfigured && (
            <p className="text-xs font-semibold text-[var(--c-tertiary)]">
              A calendar link leaves out birthdays, holidays and your other calendars. Sign in with
              Google to bring them all in.
            </p>
          )}
          {viaApi && calendars.length > 0 && (
            <p className="text-[12px] font-semibold text-[var(--c-muted)]">
              Shows every calendar ticked under <strong>My calendars</strong> and{' '}
              <strong>Other calendars</strong> in Google Calendar. Tick or untick one there to add
              or hide it here.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {status?.needsReconnect || (!viaApi && apiConfigured)
              ? signInButton(
                  status?.needsReconnect ? 'Reconnect with Google' : 'Sign in with Google'
                )
              : null}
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
      ) : apiConfigured ? (
        <div className="space-y-3">
          <p className="text-xs font-semibold text-[var(--c-tertiary)]">
            Brings in all your Google calendars, including birthdays and holidays. Chestlist can
            only read them, never change them.
          </p>
          <div>{signInButton('Sign in with Google')}</div>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            Google may say it hasn’t verified Chestlist, since it’s your personal app. Choose{' '}
            <strong>Advanced</strong>, then <strong>Go to Chestlist</strong>, then tick both
            calendar boxes.
          </p>
          <details className="group">
            <summary className="text-[12px] font-bold text-[var(--c-muted)] cursor-pointer hover:text-[var(--c-tertiary)]">
              Use a calendar link instead
            </summary>
            <div className="pt-3">{linkForm}</div>
          </details>
        </div>
      ) : (
        linkForm
      )}

      {error && <p className="text-xs font-bold text-[var(--c-alert)]">{error}</p>}
    </StitchCard>
  );
};
