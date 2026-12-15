import { describe, expect, it } from 'vitest';
import { parseIcsFeed } from '../../../src/domain/icsFeed';

// Shaped like Google Calendar's "Secret address in iCal format" output (CRLF, VTIMEZONE, VALARM).
const feed = (events: string) =>
  [
    'BEGIN:VCALENDAR',
    'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
    'VERSION:2.0',
    'X-WR-CALNAME:Ches Miranda',
    'X-WR-TIMEZONE:Asia/Manila',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Manila',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0800',
    'TZOFFSETTO:+0800',
    'TZNAME:PST',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
    events.trim(),
    'END:VCALENDAR',
  ].join('\r\n');

const WINDOW = { fromDate: '2026-12-01', toDate: '2026-12-31' };

describe('Domain: live iCal feed reader (Google Calendar)', () => {
  it('reads timed UTC events, calendar name, location, and skips alarm sub-components', () => {
    const { events, calendarName } = parseIcsFeed(
      feed(`
BEGIN:VEVENT
DTSTART:20261215T060000Z
DTEND:20261215T073000Z
UID:abc123@google.com
SUMMARY:Capstone consultation
LOCATION:PUP Main\\, Room 304
BEGIN:VALARM
ACTION:EMAIL
SUMMARY:Alarm notification
TRIGGER:-P0DT0H30M0S
END:VALARM
END:VEVENT`),
      WINDOW
    );
    expect(calendarName).toBe('Ches Miranda');
    expect(events).toEqual([
      {
        id: expect.any(String),
        title: 'Capstone consultation',
        location: 'PUP Main, Room 304',
        date: '2026-12-15',
        allDay: false,
        startMinute: 14 * 60, // 06:00Z = 2:00 PM Manila
        endMinute: 15 * 60 + 30,
      },
    ]);
  });

  it('converts other time zones (with daylight saving) into Manila time', () => {
    const { events } = parseIcsFeed(
      feed(`
BEGIN:VEVENT
DTSTART;TZID=America/New_York:20261215T090000
DTEND;TZID=America/New_York:20261215T100000
UID:ny@google.com
SUMMARY:Call with NY
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=America/New_York:20260715T090000
DTEND;TZID=America/New_York:20260715T100000
UID:ny-summer@google.com
SUMMARY:Summer call
END:VEVENT`),
      { fromDate: '2026-07-01', toDate: '2026-12-31' }
    );
    // EST (UTC-5) in December → 10:00 PM Manila; EDT (UTC-4) in July → 9:00 PM Manila
    expect(events.find((e) => e.title === 'Call with NY')).toMatchObject({
      date: '2026-12-15',
      startMinute: 22 * 60,
    });
    expect(events.find((e) => e.title === 'Summer call')).toMatchObject({
      date: '2026-07-15',
      startMinute: 21 * 60,
    });
  });

  it('handles all-day and multi-day events (DTEND is exclusive)', () => {
    const { events } = parseIcsFeed(
      feed(`
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261225
DTEND;VALUE=DATE:20261226
UID:xmas@google.com
SUMMARY:Christmas
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261228
DTEND;VALUE=DATE:20261231
UID:trip@google.com
SUMMARY:Baguio trip
END:VEVENT`),
      WINDOW
    );
    expect(events.filter((e) => e.title === 'Christmas').map((e) => e.date)).toEqual([
      '2026-12-25',
    ]);
    expect(events.filter((e) => e.title === 'Baguio trip').map((e) => [e.date, e.allDay])).toEqual([
      ['2026-12-28', true],
      ['2026-12-29', true],
      ['2026-12-30', true],
    ]);
  });

  it('splits a timed event that crosses midnight', () => {
    const { events } = parseIcsFeed(
      feed(`
BEGIN:VEVENT
DTSTART;TZID=Asia/Manila:20261219T220000
DTEND;TZID=Asia/Manila:20261220T020000
UID:night@google.com
SUMMARY:Night shift
END:VEVENT`),
      WINDOW
    );
    expect(events.map((e) => [e.date, e.startMinute, e.endMinute])).toEqual([
      ['2026-12-19', 22 * 60, null],
      ['2026-12-20', null, 2 * 60],
    ]);
  });

  it('expands weekly repeats with deleted and edited occurrences', () => {
    const { events } = parseIcsFeed(
      feed(`
BEGIN:VEVENT
DTSTART;TZID=Asia/Manila:20261130T080000
DTEND;TZID=Asia/Manila:20261130T100000
RRULE:FREQ=WEEKLY;UNTIL=20261216T155959Z;BYDAY=MO,WE
EXDATE;TZID=Asia/Manila:20261207T080000
UID:class@google.com
SUMMARY:IT Elective
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Asia/Manila:20261210T130000
DTEND;TZID=Asia/Manila:20261210T150000
RECURRENCE-ID;TZID=Asia/Manila:20261209T080000
UID:class@google.com
SUMMARY:IT Elective (moved)
END:VEVENT`),
      WINDOW
    );
    expect(events.map((e) => [e.date, e.title, e.startMinute])).toEqual([
      ['2026-12-02', 'IT Elective', 480],
      // Dec 7 deleted (EXDATE); Dec 9 moved to Dec 10 afternoon
      ['2026-12-10', 'IT Elective (moved)', 780],
      ['2026-12-14', 'IT Elective', 480],
      ['2026-12-16', 'IT Elective', 480],
    ]);
  });

  it('expands monthly "2nd Monday", daily COUNT, and skips cancelled events', () => {
    const { events } = parseIcsFeed(
      feed(`
BEGIN:VEVENT
DTSTART;TZID=Asia/Manila:20261012T190000
DTEND;TZID=Asia/Manila:20261012T200000
RRULE:FREQ=MONTHLY;BYDAY=2MO
UID:org@google.com
SUMMARY:Org meeting
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Asia/Manila:20261221T070000
DTEND;TZID=Asia/Manila:20261221T073000
RRULE:FREQ=DAILY;COUNT=3
UID:med@google.com
SUMMARY:Morning walk
END:VEVENT
BEGIN:VEVENT
DTSTART:20261222T010000Z
DTEND:20261222T020000Z
STATUS:CANCELLED
UID:cancelled@google.com
SUMMARY:Cancelled thing
END:VEVENT`),
      WINDOW
    );
    expect(events.filter((e) => e.title === 'Org meeting').map((e) => e.date)).toEqual([
      '2026-12-14',
    ]);
    expect(events.filter((e) => e.title === 'Morning walk').map((e) => e.date)).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
    ]);
    expect(events.some((e) => e.title === 'Cancelled thing')).toBe(false);
  });

  it('still shows a years-old repeating event inside the window', () => {
    const { events } = parseIcsFeed(
      feed(`
BEGIN:VEVENT
DTSTART;TZID=Asia/Manila:20120101T060000
DTEND;TZID=Asia/Manila:20120101T061500
RRULE:FREQ=DAILY
UID:old@google.com
SUMMARY:Daily devotion
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20040318
DTEND;VALUE=DATE:20040319
RRULE:FREQ=YEARLY
UID:bday@google.com
SUMMARY:Mama's birthday
END:VEVENT`),
      { fromDate: '2026-03-01', toDate: '2026-03-31' }
    );
    expect(events.filter((e) => e.title === 'Daily devotion')).toHaveLength(31);
    expect(events.filter((e) => e.title === "Mama's birthday").map((e) => e.date)).toEqual([
      '2026-03-18',
    ]);
  });

  it('rejects things that are not calendars', () => {
    expect(() => parseIcsFeed('<html>Sign in</html>', WINDOW)).toThrow('did not return a calendar');
  });
});
