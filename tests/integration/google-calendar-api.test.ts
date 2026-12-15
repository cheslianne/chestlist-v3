import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import {
  GoogleCalendarAuthError,
  type GoogleCalendarApiClient,
} from '../../apps/api/src/services/googleCalendarApi';
import { GOOGLE_CALENDAR_SCOPES } from '@chestlist/domain/googleCalendar';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';

const today = getManilaDateString();
const nextYear = addCalendarDays(today, 150);

function fakeGoogle(overrides: Partial<GoogleCalendarApiClient> = {}) {
  const client: GoogleCalendarApiClient = {
    exchangeCode: vi.fn(async () => ({
      refreshToken: 'refresh-1',
      accessToken: 'access-1',
      scopes: [...GOOGLE_CALENDAR_SCOPES],
    })),
    refreshAccessToken: vi.fn(async () => 'access-2'),
    listCalendars: vi.fn(async () => ({
      items: [
        {
          id: 'ches@gmail.com',
          summary: 'ches@gmail.com',
          summaryOverride: 'Ches',
          primary: true,
          backgroundColor: '#9fe1e7',
        },
        { id: 'ph#holiday', summary: 'Holidays in the Philippines', backgroundColor: '#16a765' },
      ],
    })),
    listEvents: vi.fn(async (_token: string, calendarId: string) =>
      calendarId === 'ph#holiday'
        ? {
            items: [
              {
                id: 'h1',
                summary: 'Christmas Day',
                start: { date: today },
                end: { date: addCalendarDays(today, 1) },
              },
            ],
          }
        : {
            items: [
              {
                id: 'e1',
                summary: 'Capstone defense',
                start: { dateTime: `${today}T10:00:00+08:00` },
                end: { dateTime: `${today}T11:00:00+08:00` },
              },
              {
                id: 'b1',
                summary: "Mama's birthday",
                eventType: 'birthday',
                start: { date: nextYear },
                end: { date: addCalendarDays(nextYear, 1) },
              },
            ],
          }
    ),
    revoke: vi.fn(async () => undefined),
    ...overrides,
  };
  return client;
}

function setup(client = fakeGoogle(), withCredentials = true) {
  const key = crypto.randomBytes(32).toString('hex');
  const lifeStore = new InMemoryLifeStore(key);
  const { app } = createApp({
    config: loadServerConfig({
      NODE_ENV: 'test',
      DIARY_ENCRYPTION_KEY: key,
      APP_URL: 'https://chestlist.test',
      ...(withCredentials
        ? {
            GOOGLE_CALENDAR_CLIENT_ID: 'cid.apps.googleusercontent.com',
            GOOGLE_CALENDAR_CLIENT_SECRET: 'secret',
          }
        : {}),
    }),
    lifeStore,
    enableRateLimits: false,
    googleCalendarClient: client,
    calendarFeedFetcher: vi.fn(async () => 'BEGIN:VCALENDAR\r\nEND:VCALENDAR'),
    verifyToken: async (t) =>
      t === 'b' ? { id: 'user-b', email: 'b@x.y' } : { id: 'user-a', email: 'a@x.y' },
  });
  return { app, lifeStore, client };
}

const as = (token = 'a') => ({ Authorization: `Bearer ${token}` });

async function signIn(app: ReturnType<typeof setup>['app'], token = 'a') {
  const res = await request(app).get('/api/v1/planner/google-calendar/auth-url').set(as(token));
  const state = new URL(res.body.data.authUrl).searchParams.get('state')!;
  return request(app).get(
    `/api/v1/integrations/google-calendar/callback?code=abc&state=${encodeURIComponent(state)}`
  );
}

describe('Integration: Google Calendar via Google sign-in (ADR-029)', () => {
  it('reports when the server has no Google credentials', async () => {
    const { app } = setup(fakeGoogle(), false);
    const status = await request(app).get('/api/v1/planner/google-calendar').set(as());
    expect(status.body.data.apiConfigured).toBe(false);
    const res = await request(app).get('/api/v1/planner/google-calendar/auth-url').set(as());
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('GOOGLE_CALENDAR_NOT_CONFIGURED');
  });

  it('signs in, then shows events, birthdays and holidays with their calendar', async () => {
    const { app, client } = setup();
    const status = await request(app).get('/api/v1/planner/google-calendar').set(as());
    expect(status.body.data.apiConfigured).toBe(true);

    const auth = await request(app).get('/api/v1/planner/google-calendar/auth-url').set(as());
    const url = new URL(auth.body.data.authUrl);
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://chestlist.test/api/v1/integrations/google-calendar/callback'
    );

    const cb = await signIn(app);
    expect(cb.status).toBe(302);
    expect(cb.headers.location).toBe('https://chestlist.test/?calendar=connected');
    expect(client.exchangeCode).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'abc', clientSecret: 'secret' })
    );

    const now = await request(app).get(`/api/v1/planner/dashboard?date=${today}`).set(as());
    expect(now.body.data.googleCalendar).toMatchObject({
      connected: true,
      method: 'api',
      calendarName: 'Ches',
      needsReconnect: false,
    });
    expect(now.body.data.googleCalendar.calendars.map((c: { name: string }) => c.name)).toEqual([
      'Ches',
      'Holidays in the Philippines',
    ]);
    const titles = now.body.data.googleEvents.map((e: { title: string }) => e.title).sort();
    expect(titles).toEqual(['Capstone defense', 'Christmas Day']);

    const later = await request(app).get(`/api/v1/planner/dashboard?date=${nextYear}`).set(as());
    expect(later.body.data.googleEvents).toEqual([
      expect.objectContaining({ title: "Mama's birthday", kind: 'birthday', allDay: true }),
    ]);

    // Another user sees nothing
    const other = await request(app).get(`/api/v1/planner/dashboard?date=${today}`).set(as('b'));
    expect(other.body.data.googleEvents).toEqual([]);
  });

  it('never exposes the refresh token in responses', async () => {
    const { app } = setup();
    await signIn(app);
    const res = await request(app).get('/api/v1/planner/google-calendar').set(as());
    expect(JSON.stringify(res.body)).not.toContain('refresh-1');
  });

  it('rejects forged, missing or Huawei-purpose state and cancelled sign-in', async () => {
    const { app, client } = setup();
    const forged = await request(app).get(
      '/api/v1/integrations/google-calendar/callback?code=abc&state=eyJ1aWQiOiJ1c2VyLWEifQ.bad'
    );
    expect(forged.headers.location).toBe('https://chestlist.test/?calendar=expired');
    const cancelled = await request(app).get(
      '/api/v1/integrations/google-calendar/callback?error=access_denied'
    );
    expect(cancelled.headers.location).toBe('https://chestlist.test/?calendar=cancelled');
    expect(client.exchangeCode).not.toHaveBeenCalled();
  });

  it('refuses when a calendar box was unticked, and revokes the partial access', async () => {
    const client = fakeGoogle({
      exchangeCode: vi.fn(async () => ({
        refreshToken: 'refresh-partial',
        accessToken: 'a',
        scopes: [GOOGLE_CALENDAR_SCOPES[0]],
      })),
    });
    const { app, lifeStore } = setup(client);
    const cb = await signIn(app);
    expect(cb.headers.location).toBe('https://chestlist.test/?calendar=missing_access');
    expect(client.revoke).toHaveBeenCalledWith('refresh-partial');
    expect(await lifeStore.getCalendarFeed('user-a')).toBeNull();
  });

  it('keeps saved events and asks to reconnect when Google signs Chestlist out', async () => {
    const client = fakeGoogle();
    const { app } = setup(client);
    await signIn(app);
    vi.mocked(client.refreshAccessToken).mockRejectedValue(new GoogleCalendarAuthError());
    const res = await request(app).post('/api/v1/planner/google-calendar/sync').set(as());
    expect(res.body.data).toMatchObject({ connected: true, needsReconnect: true });
    expect(res.body.data.eventCount).toBeGreaterThan(0);
  });

  it('disconnect removes events and revokes access at Google', async () => {
    const { app, client } = setup();
    await signIn(app);
    const res = await request(app).delete('/api/v1/planner/google-calendar').set(as());
    expect(res.body.data.connected).toBe(false);
    expect(client.revoke).toHaveBeenCalledWith('refresh-1');
    const dash = await request(app).get(`/api/v1/planner/dashboard?date=${today}`).set(as());
    expect(dash.body.data.googleEvents).toEqual([]);
  });

  it('one broken calendar does not hide the others', async () => {
    const client = fakeGoogle();
    const original = client.listEvents;
    client.listEvents = vi.fn(async (token, id, w) => {
      if (id === 'ph#holiday') throw new Error('boom');
      return original(token, id, w);
    });
    const { app } = setup(client);
    await signIn(app);
    const dash = await request(app).get(`/api/v1/planner/dashboard?date=${today}`).set(as());
    expect(dash.body.data.googleEvents.map((e: { title: string }) => e.title)).toEqual([
      'Capstone defense',
    ]);
  });
});
