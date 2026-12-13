/**
 * Google Calendar "Secret address in iCal format" fetching & syncing (ADR-028).
 * Read-only, one-way (Google → Chestlist). No OAuth: the secret link is the credential, so it is
 * stored AES-256-GCM encrypted and only ever sent to calendar.google.com (no other host, no
 * redirects followed), which also rules out server-side request forgery.
 */

import { addCalendarDays, getManilaDateString } from '../../src/domain/dates.ts';
import { MAX_FEED_BYTES, parseIcsFeed } from '../../src/domain/icsFeed.ts';
import type { ExternalCalendarEvent, GoogleCalendarStatus } from '../../src/types.ts';
import type { LifeStore } from './lifeStore.ts';

export type CalendarFeedFetcher = (url: string) => Promise<string>;

const FETCH_TIMEOUT_MS = 12_000;
/** Events kept per sync: two months back, six months ahead. */
const SYNC_PAST_DAYS = 60;
const SYNC_FUTURE_DAYS = 180;
/** The Planner refreshes the feed when the last sync is older than this. */
export const CALENDAR_REFRESH_AFTER_MS = 30 * 60 * 1000;

/**
 * Accepts only Google Calendar iCal links, e.g.
 * https://calendar.google.com/calendar/ical/<id>/private-<token>/basic.ics
 */
export function normalizeGoogleIcalUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim().replace(/^webcal:\/\//i, 'https://'));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'calendar.google.com') return null;
  if (url.username || url.password || url.port) return null;
  if (!/^\/calendar\/ical\/[^/]+\/(private-[A-Za-z0-9]+|public)\/basic\.ics$/.test(url.pathname)) {
    return null;
  }
  url.search = '';
  url.hash = '';
  return url.toString();
}

export const fetchGoogleCalendarFeed: CalendarFeedFetcher = async (rawUrl) => {
  const url = normalizeGoogleIcalUrl(rawUrl);
  if (!url) throw new CalendarFeedError('INVALID_URL');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: controller.signal,
      headers: { Accept: 'text/calendar' },
    });
    if (res.status === 404 || res.status === 403 || res.status === 401) {
      throw new CalendarFeedError('LINK_REJECTED');
    }
    if (!res.ok) throw new CalendarFeedError('FETCH_FAILED');
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > MAX_FEED_BYTES) throw new CalendarFeedError('TOO_LARGE');
    const text = await res.text();
    if (text.length > MAX_FEED_BYTES) throw new CalendarFeedError('TOO_LARGE');
    return text;
  } catch (err) {
    if (err instanceof CalendarFeedError) throw err;
    throw new CalendarFeedError('FETCH_FAILED');
  } finally {
    clearTimeout(timer);
  }
};

export class CalendarFeedError extends Error {
  readonly code: 'INVALID_URL' | 'LINK_REJECTED' | 'FETCH_FAILED' | 'TOO_LARGE' | 'NOT_CALENDAR';

  constructor(code: CalendarFeedError['code']) {
    super(CALENDAR_ERROR_MESSAGES[code]);
    this.name = 'CalendarFeedError';
    this.code = code;
  }
}

export const CALENDAR_ERROR_MESSAGES: Record<CalendarFeedError['code'], string> = {
  INVALID_URL:
    'Paste the "Secret address in iCal format" from Google Calendar settings (it starts with https://calendar.google.com/calendar/ical/).',
  LINK_REJECTED:
    'Google no longer accepts this link. If you reset the secret address in Google Calendar, paste the new one.',
  FETCH_FAILED: 'Could not reach Google Calendar right now. Your saved events are still shown.',
  TOO_LARGE: 'This calendar is larger than 10 MB. Try a smaller calendar.',
  NOT_CALENDAR: 'That link did not return a calendar. Copy the iCal address again.',
};

export function fetchAndParseFeed(text: string, today: string = getManilaDateString()) {
  let parsed: ReturnType<typeof parseIcsFeed>;
  try {
    parsed = parseIcsFeed(text, {
      fromDate: addCalendarDays(today, -SYNC_PAST_DAYS),
      toDate: addCalendarDays(today, SYNC_FUTURE_DAYS),
    });
  } catch {
    throw new CalendarFeedError('NOT_CALENDAR');
  }
  // Counts only — never titles, times or the link (SECURITY.md §7)
  console.info(
    `[calendar-sync] feed bytes=${text.length} vevents=${parsed.stats.vevents} repeating=${parsed.stats.repeating} overrides=${parsed.stats.overrides} inWindowDays=${parsed.events.length}`
  );
  return parsed;
}

const inFlight = new Map<string, Promise<GoogleCalendarStatus>>();

/**
 * Re-downloads the connected feed and replaces the stored events. Concurrent calls for the same
 * user share one download. Failures keep the previous events and record the error.
 */
export async function syncGoogleCalendar(
  store: LifeStore,
  userId: string,
  fetcher: CalendarFeedFetcher
): Promise<GoogleCalendarStatus> {
  const running = inFlight.get(userId);
  if (running) return running;
  const job = (async () => {
    const feed = await store.getCalendarFeed(userId);
    if (!feed) return toStatus(null);
    try {
      const parsed = fetchAndParseFeed(await fetcher(feed.url));
      const saved = await store.saveCalendarFeed(userId, {
        url: feed.url,
        calendarName: parsed.calendarName,
        events: parsed.events,
        lastSyncedAt: new Date().toISOString(),
        lastAttemptAt: new Date().toISOString(),
        lastError: null,
      });
      return toStatus(saved);
    } catch (err) {
      const code = err instanceof CalendarFeedError ? err.code : 'FETCH_FAILED';
      const saved = await store.saveCalendarFeed(userId, {
        ...feed,
        lastSyncedAt: feed.lastSyncedAt,
        lastError: CALENDAR_ERROR_MESSAGES[code],
        lastAttemptAt: new Date().toISOString(),
      });
      return toStatus(saved);
    }
  })();
  inFlight.set(userId, job);
  try {
    return await job;
  } finally {
    inFlight.delete(userId);
  }
}

export interface StoredCalendarFeed {
  url: string;
  calendarName: string | null;
  events: ExternalCalendarEvent[];
  lastSyncedAt: string | null;
  lastError: string | null;
  /** Last download attempt (successful or not); used for the refresh cooldown. */
  lastAttemptAt?: string | null;
}

export function toStatus(feed: StoredCalendarFeed | null): GoogleCalendarStatus {
  return {
    connected: Boolean(feed),
    calendarName: feed?.calendarName ?? null,
    lastSyncedAt: feed?.lastSyncedAt ?? null,
    lastError: feed?.lastError ?? null,
    eventCount: feed?.events.length ?? 0,
  };
}

export function isCalendarFeedStale(feed: StoredCalendarFeed, nowMs = Date.now()): boolean {
  const last = feed.lastAttemptAt ?? feed.lastSyncedAt;
  return !last || nowMs - new Date(last).getTime() >= CALENDAR_REFRESH_AFTER_MS;
}
