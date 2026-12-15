import { describe, expect, it } from 'vitest';
import {
  buildGoogleCalendarAuthUrl,
  GOOGLE_CALENDAR_SCOPES,
  mapGoogleEvents,
  mergeCalendarEvents,
  pickVisibleCalendars,
} from '../../../src/domain/googleCalendar';

const window = { fromDate: '2026-12-01', toDate: '2027-12-31' };
const primary = { id: 'ches@gmail.com', name: 'Ches', color: '#9fe1e7', primary: true };
const holidays = {
  id: 'en.philippines#holiday@group.v.calendar.google.com',
  name: 'Holidays in the Philippines',
  color: '#16a765',
  primary: false,
};

describe('googleCalendar domain (ADR-029)', () => {
  it('asks Google for read-only scopes and offline access', () => {
    const url = new URL(
      buildGoogleCalendarAuthUrl({ clientId: 'cid', redirectUri: 'https://x.y/cb', state: 's1' })
    );
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('scope')).toBe(GOOGLE_CALENDAR_SCOPES.join(' '));
    expect(GOOGLE_CALENDAR_SCOPES.every((s) => s.endsWith('.readonly'))).toBe(true);
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('state')).toBe('s1');
  });

  it('keeps only calendars ticked in Google Calendar, primary first', () => {
    const picked = pickVisibleCalendars({
      items: [
        { id: 'hidden', summary: 'Old', selected: false },
        { id: holidays.id, summary: holidays.name, backgroundColor: '#16a765', selected: true },
        {
          id: primary.id,
          summary: 'ches@gmail.com',
          summaryOverride: 'Ches',
          primary: true,
          selected: true,
        },
        { id: 'school', summary: 'School', hidden: true },
      ],
    });
    expect(picked.map((c) => c.name)).toEqual(['Ches', 'Holidays in the Philippines']);
    expect(picked[1].color).toBe('#16a765');
  });

  it('maps timed, all-day, birthday and cancelled events', () => {
    const events = mapGoogleEvents(
      primary,
      {
        items: [
          {
            id: 'a',
            summary: 'Capstone defense',
            start: { dateTime: '2026-12-15T10:00:00+08:00' },
            end: { dateTime: '2026-12-15T11:30:00+08:00' },
            eventType: 'default',
          },
          {
            id: 'b',
            summary: "Mama's birthday",
            start: { date: '2027-05-10' },
            end: { date: '2027-05-11' },
            eventType: 'birthday',
          },
          {
            id: 'c',
            status: 'cancelled',
            start: { date: '2026-12-20' },
            end: { date: '2026-12-21' },
          },
          {
            id: 'd',
            summary: 'Office',
            eventType: 'workingLocation',
            start: { date: '2026-12-16' },
            end: { date: '2026-12-17' },
          },
        ],
      },
      window
    );
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      title: 'Capstone defense',
      date: '2026-12-15',
      allDay: false,
      startMinute: 600,
      endMinute: 690,
      calendarName: 'Ches',
      kind: 'event',
    });
    expect(events[1]).toMatchObject({ date: '2027-05-10', allDay: true, kind: 'birthday' });
  });

  it('splits multi-day all-day events per day and drops days outside the window', () => {
    const events = mapGoogleEvents(
      holidays,
      {
        items: [
          {
            id: 'h',
            summary: 'Christmas Break',
            start: { date: '2026-11-30' },
            end: { date: '2026-12-03' },
          },
        ],
      },
      window
    );
    expect(events.map((e) => e.date)).toEqual(['2026-12-01', '2026-12-02']);
    expect(events[0].color).toBe('#16a765');
  });

  it('removes duplicates that appear in two calendars', () => {
    const a = mapGoogleEvents(
      primary,
      {
        items: [
          {
            id: '1',
            summary: 'Rizal Day',
            start: { date: '2026-12-30' },
            end: { date: '2026-12-31' },
          },
        ],
      },
      window
    );
    const b = mapGoogleEvents(
      holidays,
      {
        items: [
          {
            id: '2',
            summary: 'Rizal Day',
            start: { date: '2026-12-30' },
            end: { date: '2026-12-31' },
          },
        ],
      },
      window
    );
    expect(mergeCalendarEvents([a, b])).toHaveLength(1);
  });

  it('ignores malformed payloads', () => {
    expect(mapGoogleEvents(primary, null, window)).toEqual([]);
    expect(mapGoogleEvents(primary, { items: [{ id: 'x' }] }, window)).toEqual([]);
    expect(pickVisibleCalendars('nope')).toEqual([]);
  });
});
