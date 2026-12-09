import { describe, expect, it } from 'vitest';
import {
  MAX_ICS_BYTES,
  parseIcsCalendar,
  parseIcsDateTime,
  unfoldIcsLines,
} from '../../../src/domain/ics';

describe('RFC 5545 .ics calendar parser (Phase D)', () => {
  it('unfolds continuation lines and shifts UTC Z times into Asia/Manila (+08:00)', () => {
    const lines = unfoldIcsLines('SUMMARY:Software\r\n  Engineering Lecture\r\nUID:abc-1\r\n');
    expect(lines).toEqual(['SUMMARY:Software Engineering Lecture', 'UID:abc-1']);

    // 01:30 UTC -> 09:30 Manila (570 minutes)
    const manila = parseIcsDateTime('20261210T013000Z');
    expect(manila).toEqual({
      date: '2026-12-10',
      minuteOfDay: 9 * 60 + 30,
      isAllDay: false,
    });

    // Late UTC 20:00 rolls forward to next Manila calendar day 04:00
    const nextDay = parseIcsDateTime('20261210T200000Z');
    expect(nextDay).toEqual({
      date: '2026-12-11',
      minuteOfDay: 4 * 60,
      isAllDay: false,
    });
  });

  it('parses standard VEVENTs, escaped commas, all-day markers, and weekly RRULEs', () => {
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:cs-101@school.edu',
      'SUMMARY:CS 101\\, Algorithms',
      'DTSTART;TZID=Asia/Manila:20261207T090000',
      'DTEND;TZID=Asia/Manila:20261207T103000',
      'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:exam-day@school.edu',
      'SUMMARY:Midterm Submission Day',
      'DTSTART;VALUE=DATE:20261212',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const result = parseIcsCalendar(sampleIcs, '2026-12-09');
    expect(result.skippedCount).toBe(0);
    expect(result.events.length).toBe(5); // 4 weekly CS 101 + 1 all-day exam
    const firstClass = result.events.find((e) => e.title === 'CS 101, Algorithms');
    expect(firstClass).toBeDefined();
    expect(firstClass?.startMinute).toBe(540);
    expect(firstClass?.endMinute).toBe(630);
    expect(firstClass?.isRecurring).toBe(true);

    const exam = result.events.find((e) => e.externalIcsUid === 'exam-day@school.edu');
    expect(exam?.planDate).toBe('2026-12-12');
    expect(exam?.startMinute).toBe(540);
    expect(exam?.endMinute).toBe(600);
  });

  it('rejects .ics files exceeding the strict 1 MB cap', () => {
    const oversized = 'A'.repeat(MAX_ICS_BYTES + 10);
    expect(() => parseIcsCalendar(oversized, '2026-12-09')).toThrow(/1 MB/i);
  });
});
