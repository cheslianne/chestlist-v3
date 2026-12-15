/**
 * Pure Google Calendar API (v3) mapping for the read-only Planner integration (ADR-029).
 * Reads every calendar the user shows in Google Calendar (own, subscribed holidays, school…) and
 * birthday events, which Google stores as a special event type that iCal links leave out.
 * Zero I/O: the server fetches; this turns responses into per-day Chestlist events.
 */

import type { ExternalCalendarEvent, GoogleCalendarSource } from './types.ts';

import { splitEventIntoDays } from './icsFeed';

/** Read-only scopes: the list of calendars, and their events. Nothing can be changed. */
export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
] as const;

export const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3';

export function buildGoogleCalendarAuthUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: GOOGLE_CALENDAR_SCOPES.join(' '),
    // A refresh token so Chestlist can keep syncing without asking again.
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: input.state,
  });
  return `${GOOGLE_AUTHORIZE_URL}?${params.toString()}`;
}

export interface GoogleCalendarListEntry {
  id: string;
  name: string;
  color: string | null;
  primary: boolean;
}

/** Calendars the user has ticked (visible) in Google Calendar, primary first. */
export function pickVisibleCalendars(payload: unknown): GoogleCalendarListEntry[] {
  const items =
    payload && typeof payload === 'object' && Array.isArray((payload as { items?: unknown }).items)
      ? ((payload as { items: unknown[] }).items as Array<Record<string, unknown>>)
      : [];
  return items
    .filter((c) => c && typeof c.id === 'string' && c.selected !== false && c.hidden !== true)
    .map((c) => ({
      id: String(c.id),
      name: String(c.summaryOverride || c.summary || 'Calendar').slice(0, 80),
      color: typeof c.backgroundColor === 'string' ? c.backgroundColor : null,
      primary: c.primary === true,
    }))
    .sort((a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name));
}

interface GoogleTime {
  dateTime?: string;
  date?: string;
}

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

function parseGoogleTime(t: unknown): { ms: number; allDay: boolean } | null {
  if (!t || typeof t !== 'object') return null;
  const { dateTime, date } = t as GoogleTime;
  if (typeof dateTime === 'string') {
    const ms = Date.parse(dateTime); // RFC 3339 with offset
    return Number.isNaN(ms) ? null : { ms, allDay: false };
  }
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const [y, m, d] = date.split('-').map(Number);
    return { ms: Date.UTC(y, m - 1, d) - MANILA_OFFSET_MS, allDay: true };
  }
  return null;
}

/** Maps one calendar's `events.list` response (singleEvents=true) to per-day events. */
export function mapGoogleEvents(
  calendar: GoogleCalendarListEntry,
  payload: unknown,
  window: { fromDate: string; toDate: string }
): ExternalCalendarEvent[] {
  const items =
    payload && typeof payload === 'object' && Array.isArray((payload as { items?: unknown }).items)
      ? ((payload as { items: unknown[] }).items as Array<Record<string, unknown>>)
      : [];
  const out: ExternalCalendarEvent[] = [];
  for (const item of items) {
    if (!item || item.status === 'cancelled') continue;
    // Working location / out-of-office markers aren't events you attend.
    if (item.eventType === 'workingLocation') continue;
    const start = parseGoogleTime(item.start);
    const end = parseGoogleTime(item.end) ?? start;
    if (!start || !end) continue;
    out.push(
      ...splitEventIntoDays({
        key: `${calendar.id}:${String(item.id ?? start.ms)}`,
        title: typeof item.summary === 'string' ? item.summary : '',
        location: typeof item.location === 'string' ? item.location : '',
        startMs: start.ms,
        endMs: end.ms,
        allDay: start.allDay,
        fromDate: window.fromDate,
        toDate: window.toDate,
        extra: {
          calendarName: calendar.name,
          color: calendar.color,
          kind: item.eventType === 'birthday' ? 'birthday' : 'event',
        },
      })
    );
  }
  return out;
}

/**
 * Merges several calendars' events, dropping exact duplicates (same day, time and title) that
 * appear when the same event is in two calendars, e.g. a birthday in both the main calendar and
 * Google's older Birthdays calendar.
 */
export function mergeCalendarEvents(lists: ExternalCalendarEvent[][]): ExternalCalendarEvent[] {
  const seen = new Set<string>();
  const out: ExternalCalendarEvent[] = [];
  for (const list of lists) {
    for (const e of list) {
      const key = `${e.date}|${e.startMinute ?? 'x'}|${e.allDay}|${e.title.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(e);
    }
  }
  return out.sort((a, b) =>
    a.date !== b.date
      ? a.date.localeCompare(b.date)
      : (a.startMinute ?? -1) - (b.startMinute ?? -1) || a.title.localeCompare(b.title)
  );
}

export function toCalendarSources(calendars: GoogleCalendarListEntry[]): GoogleCalendarSource[] {
  return calendars.map((c) => ({ name: c.name, color: c.color }));
}
