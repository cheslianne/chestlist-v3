/**
 * Google Calendar API (v3) read-only sync (ADR-029). Signs in with Google once (OAuth 2.0,
 * read-only scopes), then reads every calendar shown in Google Calendar, including subscribed
 * holiday calendars and birthday events, which the secret iCal link leaves out.
 *
 * The refresh token is the credential: stored AES-256-GCM encrypted in calendar_feeds
 * (url_ciphertext column) and only ever sent to oauth2.googleapis.com. Logs carry counts only.
 */

import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import {
  GOOGLE_CALENDAR_API,
  GOOGLE_TOKEN_URL,
  mapGoogleEvents,
  mergeCalendarEvents,
  pickVisibleCalendars,
  toCalendarSources,
} from '@chestlist/domain/googleCalendar';
import type { ExternalCalendarEvent, GoogleCalendarSource } from '@chestlist/domain/types';

const REQUEST_TIMEOUT_MS = 12_000;
const SYNC_PAST_DAYS = 60;
const SYNC_FUTURE_DAYS = 400; // birthdays and holidays a year ahead
const MAX_CALENDARS = 25;
const MAX_PAGES_PER_CALENDAR = 10;
const MAX_EVENTS_TOTAL = 5000;
/** Calendars read at the same time. One by one, 25 calendars took 6–12 s and held up Planner. */
const CALENDAR_FETCH_CONCURRENCY = 6;

/** Runs `work` over `items` with at most `limit` running at once; results keep the input order. */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export class GoogleCalendarAuthError extends Error {
  constructor() {
    super('Google signed Chestlist out of your calendar. Connect again to keep syncing.');
    this.name = 'GoogleCalendarAuthError';
  }
}

export class GoogleCalendarApiError extends Error {
  constructor(
    message = 'Could not reach Google Calendar right now. Your saved events are still shown.'
  ) {
    super(message);
    this.name = 'GoogleCalendarApiError';
  }
}

export const GOOGLE_RECONNECT_MESSAGE = new GoogleCalendarAuthError().message;

export interface GoogleOAuthCredentials {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Everything that talks to Google; injected in tests. */
export interface GoogleCalendarApiClient {
  exchangeCode(input: GoogleOAuthCredentials & { code: string }): Promise<{
    refreshToken: string;
    accessToken: string;
    /** Scopes the user actually granted (they can untick boxes on Google's screen). */
    scopes: string[];
  }>;
  refreshAccessToken(
    input: Omit<GoogleOAuthCredentials, 'redirectUri'> & { refreshToken: string }
  ): Promise<string>;
  listCalendars(accessToken: string): Promise<unknown>;
  listEvents(
    accessToken: string,
    calendarId: string,
    window: { timeMin: string; timeMax: string; pageToken?: string }
  ): Promise<unknown>;
  revoke?(refreshToken: string): Promise<void>;
}

async function googleFetch(url: string, init: RequestInit = {}): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, { ...init, redirect: 'error', signal: controller.signal });
  } catch {
    throw new GoogleCalendarApiError();
  } finally {
    clearTimeout(timer);
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 || (res.status === 400 && body.error === 'invalid_grant')) {
    throw new GoogleCalendarAuthError();
  }
  if (res.status === 403) {
    // Usually: Calendar API not enabled, or a scope was unticked on the consent screen.
    throw new GoogleCalendarApiError(
      'Google did not allow Chestlist to read your calendar. Connect again and tick both calendar boxes.'
    );
  }
  if (!res.ok) throw new GoogleCalendarApiError();
  return body;
}

export const liveGoogleCalendarClient: GoogleCalendarApiClient = {
  async exchangeCode({ code, clientId, clientSecret, redirectUri }) {
    const body = (await googleFetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    })) as { refresh_token?: string; access_token?: string; scope?: string };
    if (!body.refresh_token || !body.access_token) throw new GoogleCalendarApiError();
    return {
      refreshToken: body.refresh_token,
      accessToken: body.access_token,
      scopes: (body.scope ?? '').split(' ').filter(Boolean),
    };
  },
  async refreshAccessToken({ refreshToken, clientId, clientSecret }) {
    const body = (await googleFetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
      }),
    })) as { access_token?: string };
    if (!body.access_token) throw new GoogleCalendarAuthError();
    return body.access_token;
  },
  listCalendars(accessToken) {
    return googleFetch(`${GOOGLE_CALENDAR_API}/users/me/calendarList?maxResults=250`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  },
  listEvents(accessToken, calendarId, { timeMin, timeMax, pageToken }) {
    const params = new URLSearchParams({
      timeMin,
      timeMax,
      singleEvents: 'true', // repeating events (birthdays included) come back as separate days
      orderBy: 'startTime',
      maxResults: '2500',
      fields: 'nextPageToken,items(id,status,summary,location,start,end,eventType)',
    });
    if (pageToken) params.set('pageToken', pageToken);
    return googleFetch(
      `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events?${params}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
  },
  async revoke(refreshToken) {
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken }),
    }).catch(() => undefined);
  },
};

export interface GoogleCalendarApiSnapshot {
  calendarName: string | null;
  calendars: GoogleCalendarSource[];
  events: ExternalCalendarEvent[];
}

/** Reads every visible calendar for the sync window. Throws GoogleCalendarAuthError on sign-out. */
export async function fetchGoogleCalendarSnapshot(input: {
  client: GoogleCalendarApiClient;
  credentials: Omit<GoogleOAuthCredentials, 'redirectUri'>;
  refreshToken: string;
  today?: string;
}): Promise<GoogleCalendarApiSnapshot> {
  const today = input.today ?? getManilaDateString();
  const fromDate = addCalendarDays(today, -SYNC_PAST_DAYS);
  const toDate = addCalendarDays(today, SYNC_FUTURE_DAYS);
  // Manila midnight boundaries, with a day of slack for all-day events.
  const timeMin = new Date(`${addCalendarDays(fromDate, -1)}T00:00:00+08:00`).toISOString();
  const timeMax = new Date(`${addCalendarDays(toDate, 1)}T00:00:00+08:00`).toISOString();

  const accessToken = await input.client.refreshAccessToken({
    ...input.credentials,
    refreshToken: input.refreshToken,
  });
  const calendars = pickVisibleCalendars(await input.client.listCalendars(accessToken)).slice(
    0,
    MAX_CALENDARS
  );

  // Calendars are read in parallel; pages within one calendar stay in order.
  const perCalendar = await mapWithConcurrency(
    calendars,
    CALENDAR_FETCH_CONCURRENCY,
    async (calendar) => {
      const pages: ExternalCalendarEvent[][] = [];
      let count = 0;
      let pageToken: string | undefined;
      try {
        for (let page = 0; page < MAX_PAGES_PER_CALENDAR; page += 1) {
          const payload = (await input.client.listEvents(accessToken, calendar.id, {
            timeMin,
            timeMax,
            pageToken,
          })) as { nextPageToken?: string };
          const mapped = mapGoogleEvents(calendar, payload, { fromDate, toDate });
          pages.push(mapped);
          count += mapped.length;
          pageToken =
            typeof payload?.nextPageToken === 'string' ? payload.nextPageToken : undefined;
          if (!pageToken || count >= MAX_EVENTS_TOTAL) break;
        }
        return pages;
      } catch (err) {
        if (err instanceof GoogleCalendarAuthError) throw err;
        return null; // one broken calendar shouldn't hide the others
      }
    }
  );

  // Merge in calendar order (primary first) so duplicates resolve as before.
  const lists: ExternalCalendarEvent[][] = [];
  let total = 0;
  let failedCalendars = 0;
  for (const pages of perCalendar) {
    if (!pages) {
      failedCalendars += 1;
      continue;
    }
    for (const mapped of pages) {
      lists.push(mapped);
      total += mapped.length;
    }
    if (total >= MAX_EVENTS_TOTAL) break;
  }
  if (calendars.length > 0 && failedCalendars === calendars.length) {
    throw new GoogleCalendarApiError();
  }

  const events = mergeCalendarEvents(lists).slice(0, MAX_EVENTS_TOTAL);
  // Counts only — never titles, times or tokens (SECURITY.md §7)
  console.info(
    `[calendar-sync] api calendars=${calendars.length} failed=${failedCalendars} birthdays=${
      events.filter((e) => e.kind === 'birthday').length
    } dayEvents=${events.length}`
  );
  const primary = calendars.find((c) => c.primary);
  return {
    calendarName: primary?.name ?? calendars[0]?.name ?? null,
    calendars: toCalendarSources(calendars),
    events,
  };
}
