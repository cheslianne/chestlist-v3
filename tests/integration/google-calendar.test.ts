import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import { normalizeGoogleIcalUrl } from '../../apps/api/src/services/calendarFeed';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';

const LINK =
  'https://calendar.google.com/calendar/ical/ches%40gmail.com/private-0123456789abcdef/basic.ics';
const today = getManilaDateString();
const compact = (date: string) => date.replace(/-/g, '');

const feedFor = (title: string, date = today) =>
  [
    'BEGIN:VCALENDAR',
    'X-WR-CALNAME:Ches Miranda',
    'BEGIN:VEVENT',
    `DTSTART;TZID=Asia/Manila:${compact(date)}T100000`,
    `DTEND;TZID=Asia/Manila:${compact(date)}T113000`,
    `UID:${title}@google.com`,
    `SUMMARY:${title}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

function setup(fetcher = vi.fn(async (_url: string) => feedFor('Capstone defense'))) {
  const key = crypto.randomBytes(32).toString('hex');
  const lifeStore = new InMemoryLifeStore(key);
  const { app } = createApp({
    config: loadServerConfig({ NODE_ENV: 'test', DIARY_ENCRYPTION_KEY: key }),
    lifeStore,
    enableRateLimits: false,
    calendarFeedFetcher: fetcher,
    verifyToken: async (t) =>
      t === 'b' ? { id: 'user-b', email: 'b@x.y' } : { id: 'user-a', email: 'a@x.y' },
  });
  return { app, lifeStore, fetcher };
}

const as = (token = 'a') => ({ Authorization: `Bearer ${token}` });

describe('Integration: Google Calendar read-only feed (ADR-028)', () => {
  it('only accepts Google Calendar iCal links (no other hosts, no tricks)', () => {
    expect(normalizeGoogleIcalUrl(LINK)).toBe(LINK);
    expect(normalizeGoogleIcalUrl(LINK.replace('https://', 'webcal://'))).toBe(LINK);
    for (const bad of [
      'http://calendar.google.com/calendar/ical/x/private-abc/basic.ics',
      'https://evil.com/calendar/ical/x/private-abc/basic.ics',
      'https://calendar.google.com.evil.com/calendar/ical/x/private-abc/basic.ics',
      'https://user:pw@calendar.google.com/calendar/ical/x/private-abc/basic.ics',
      'https://calendar.google.com:8443/calendar/ical/x/private-abc/basic.ics',
      'https://calendar.google.com/calendar/u/0/r',
      'http://169.254.169.254/latest/meta-data',
      'not a url',
    ]) {
      expect(normalizeGoogleIcalUrl(bad)).toBeNull();
    }
  });

  it('connects, shows events in the Planner, and keeps them private per user', async () => {
    const { app, lifeStore } = setup();

    const bad = await request(app)
      .put('/api/v1/planner/google-calendar')
      .set(as())
      .send({ url: 'https://evil.com/calendar/ical/x/private-abc/basic.ics' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_URL');

    const ok = await request(app)
      .put('/api/v1/planner/google-calendar')
      .set(as())
      .send({ url: LINK });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({
      connected: true,
      calendarName: 'Ches Miranda',
      eventCount: 1,
    });

    const dash = await request(app).get(`/api/v1/planner/dashboard?date=${today}`).set(as());
    expect(dash.body.data.googleCalendar.connected).toBe(true);
    expect(dash.body.data.googleEvents).toEqual([
      expect.objectContaining({
        title: 'Capstone defense',
        date: today,
        startMinute: 600,
        endMinute: 690,
      }),
    ]);

    // The secret link is never returned by the API
    expect(JSON.stringify(ok.body)).not.toContain('private-0123456789abcdef');
    expect(JSON.stringify(dash.body)).not.toContain('private-0123456789abcdef');
    expect((await lifeStore.getCalendarFeed('user-a'))?.url).toBe(LINK);

    const other = await request(app).get(`/api/v1/planner/dashboard?date=${today}`).set(as('b'));
    expect(other.body.data.googleEvents).toEqual([]);
    expect(other.body.data.googleCalendar.connected).toBe(false);
  });

  it('refreshes stale events on Planner load and keeps saved events when Google fails', async () => {
    const fetcher = vi.fn(async (_url: string) => feedFor('Old title'));
    const { app, lifeStore } = setup(fetcher);
    await request(app).put('/api/v1/planner/google-calendar').set(as()).send({ url: LINK });

    // Fresh: no refresh
    await request(app).get(`/api/v1/planner/dashboard?date=${today}`).set(as());
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Make it stale; Google now has a renamed event
    const feed = (await lifeStore.getCalendarFeed('user-a'))!;
    const old = new Date(Date.now() - 31 * 60 * 1000).toISOString();
    await lifeStore.saveCalendarFeed('user-a', { ...feed, lastSyncedAt: old, lastAttemptAt: old });
    fetcher.mockResolvedValueOnce(feedFor('New title'));
    const refreshed = await request(app).get(`/api/v1/planner/dashboard?date=${today}`).set(as());
    expect(refreshed.body.data.googleEvents.map((e: { title: string }) => e.title)).toEqual([
      'New title',
    ]);

    // Google fails: saved events stay, with a friendly error
    fetcher.mockRejectedValueOnce(new Error('network down'));
    const status = await request(app).post('/api/v1/planner/google-calendar/sync').set(as());
    expect(status.body.data).toMatchObject({ connected: true, eventCount: 1 });
    expect(status.body.data.lastError).toMatch(/Could not reach Google Calendar/);
    const dash = await request(app).get(`/api/v1/planner/dashboard?date=${today}`).set(as());
    expect(dash.body.data.googleEvents).toHaveLength(1);
  });

  it('only returns events around the month being viewed, and disconnects cleanly', async () => {
    const farFuture = addCalendarDays(today, 120);
    const { app } = setup(vi.fn(async () => feedFor('Far away', farFuture)));
    await request(app).put('/api/v1/planner/google-calendar').set(as()).send({ url: LINK });

    const now = await request(app).get(`/api/v1/planner/dashboard?date=${today}`).set(as());
    expect(now.body.data.googleEvents).toEqual([]);
    const later = await request(app).get(`/api/v1/planner/dashboard?date=${farFuture}`).set(as());
    expect(later.body.data.googleEvents).toHaveLength(1);

    const off = await request(app).delete('/api/v1/planner/google-calendar').set(as());
    expect(off.body.data.connected).toBe(false);
    const after = await request(app).get(`/api/v1/planner/dashboard?date=${farFuture}`).set(as());
    expect(after.body.data.googleEvents).toEqual([]);
  });
});
