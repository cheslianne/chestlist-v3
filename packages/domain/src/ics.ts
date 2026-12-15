/**
 * Pure RFC 5545 .ics Calendar Import parser (ADR-022, SECURITY.md §5).
 * Strictly parses VEVENT blocks (UID, SUMMARY, DTSTART, DTEND, optional weekly RRULE).
 * - Never executes scripts, never follows URLs, never imports external calendars.
 * - Strict 1 MB size cap & 150-event preview cap.
 * - Normalizes UTC timestamps (`Z`) into Asia/Manila (UTC+08:00).
 */

import { addCalendarDays } from './dates';
import type { IcsPreviewEvent } from './types.ts';

export const MAX_ICS_BYTES = 1 * 1024 * 1024; // 1 MB strict cap
export const MAX_ICS_PREVIEW_EVENTS = 150;
const MANILA_OFFSET_MINUTES = 8 * 60;

const ICS_DAY_TO_JS_WEEKDAY: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

export interface IcsParseResult {
  events: IcsPreviewEvent[];
  skippedCount: number;
  truncated: boolean;
  warnings: string[];
}

interface ParsedDateTime {
  date: string; // YYYY-MM-DD
  minuteOfDay: number; // 0..1440
  isAllDay: boolean;
}

/**
 * Unfolds RFC 5545 folded lines (CRLF/LF followed by a single space or horizontal tab).
 */
export function unfoldIcsLines(rawText: string): string[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const unfolded: string[] = [];

  for (const line of rawLines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else if (line.trim().length > 0) {
      unfolded.push(line);
    }
  }
  return unfolded;
}

/**
 * Unescapes standard RFC 5545 text escapes (\n, \, \; \\) and strips control characters.
 */
function unescapeIcsText(value: string): string {
  const unescaped = value
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');

  let cleaned = '';
  for (let i = 0; i < unescaped.length; i++) {
    const code = unescaped.charCodeAt(i);
    cleaned += code < 32 || code === 127 ? ' ' : unescaped[i];
  }
  return cleaned.replace(/\s+/g, ' ').trim();
}

/**
 * Parses an RFC 5545 date/datetime value into Asia/Manila YYYY-MM-DD and minuteOfDay.
 * Supports:
 *   - All-day: YYYYMMDD
 *   - Floating/Local/TZID: YYYYMMDDTHHMMSS
 *   - UTC: YYYYMMDDTHHMMSSZ (shifted +8h to Manila)
 */
export function parseIcsDateTime(rawValue: string): ParsedDateTime | null {
  const value = rawValue.trim();

  // All-day date: YYYYMMDD
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    return {
      date: `${y}-${m}-${d}`,
      minuteOfDay: 9 * 60, // Gentle default 09:00 for all-day school/event markers
      isAllDay: true,
    };
  }

  // Date-time: YYYYMMDDTHHMMSS[Z]
  const dtMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(value);
  if (!dtMatch) return null;

  const year = Number(dtMatch[1]);
  const month = Number(dtMatch[2]);
  const day = Number(dtMatch[3]);
  const hour = Number(dtMatch[4]);
  const minute = Number(dtMatch[5]);
  const isUtc = Boolean(dtMatch[7]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return null;
  }

  if (isUtc) {
    const utcMs = Date.UTC(year, month - 1, day, hour, minute);
    const manilaDate = new Date(utcMs + MANILA_OFFSET_MINUTES * 60 * 1000);
    const y = manilaDate.getUTCFullYear();
    const mo = String(manilaDate.getUTCMonth() + 1).padStart(2, '0');
    const da = String(manilaDate.getUTCDate()).padStart(2, '0');
    return {
      date: `${y}-${mo}-${da}`,
      minuteOfDay: manilaDate.getUTCHours() * 60 + manilaDate.getUTCMinutes(),
      isAllDay: false,
    };
  }

  const mo = String(month).padStart(2, '0');
  const da = String(day).padStart(2, '0');
  return {
    date: `${year}-${mo}-${da}`,
    minuteOfDay: hour * 60 + minute,
    isAllDay: false,
  };
}

function getWeekdayOfDate(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Safely expands simple weekly RRULEs (e.g., FREQ=WEEKLY;BYDAY=MO,WE,FR)
 * within a clean 28-day window starting from referenceDate (or the event's own start date).
 */
function expandWeeklyDates(
  baseDate: string,
  rruleRaw: string | null,
  referenceDate: string
): string[] {
  if (!rruleRaw) return [baseDate];

  const parts: Record<string, string> = Object.fromEntries(
    rruleRaw
      .toUpperCase()
      .split(';')
      .map((kv) => kv.split('='))
      .filter((pair): pair is [string, string] => pair.length === 2)
  );

  if (parts.FREQ !== 'WEEKLY') {
    return [baseDate];
  }

  const byDays = (parts.BYDAY || '')
    .split(',')
    .map((code: string) => ICS_DAY_TO_JS_WEEKDAY[code.replace(/[^A-Z]/g, '')])
    .filter((d): d is number => typeof d === 'number');

  const targetWeekdays = byDays.length > 0 ? byDays : [getWeekdayOfDate(baseDate)];
  const maxCount = Math.min(20, Math.max(1, Number(parts.COUNT) || 12));

  let untilDate: string | null = null;
  if (parts.UNTIL) {
    const parsedUntil = parseIcsDateTime(parts.UNTIL);
    if (parsedUntil) untilDate = parsedUntil.date;
  }

  // Expand from max(baseDate, referenceDate - 3d) through +28 days
  const windowStart = baseDate > referenceDate ? baseDate : addCalendarDays(referenceDate, -3);
  const windowEnd = addCalendarDays(windowStart, 28);
  const results: string[] = [];

  for (let offset = 0; offset <= 28 && results.length < maxCount; offset++) {
    const candidate = addCalendarDays(windowStart, offset);
    if (candidate < baseDate) continue;
    if (candidate > windowEnd) break;
    if (untilDate && candidate > untilDate) break;
    if (targetWeekdays.includes(getWeekdayOfDate(candidate))) {
      results.push(candidate);
    }
  }

  return results.length > 0 ? results : [baseDate];
}

/**
 * Parses an RFC 5545 `.ics` string into sanitized Chestlist TimeBlock previews.
 */
export function parseIcsCalendar(
  icsText: string,
  referenceDate: string
): IcsParseResult {
  const warnings: string[] = [];
  const byteSize = new TextEncoder().encode(icsText).byteLength;

  if (byteSize === 0) {
    return {
      events: [],
      skippedCount: 0,
      truncated: false,
      warnings: ['The uploaded .ics file is empty.'],
    };
  }

  if (byteSize > MAX_ICS_BYTES) {
    throw new Error('Calendar file is larger than 1 MB. Export a single term or month instead.');
  }

  const lines = unfoldIcsLines(icsText);
  if (!lines.some((line) => line.toUpperCase().startsWith('BEGIN:VCALENDAR'))) {
    warnings.push('No standard VCALENDAR header found — checking for calendar events anyway.');
  }

  const events: IcsPreviewEvent[] = [];
  const seenKeys = new Set<string>();
  let skippedCount = 0;
  let truncated = false;

  let inEvent = false;
  let currentUid = '';
  let currentSummary = '';
  let currentStartRaw = '';
  let currentEndRaw = '';
  let currentRrule: string | null = null;
  let eventIndex = 0;

  const flushEvent = () => {
    eventIndex += 1;
    const startParsed = parseIcsDateTime(currentStartRaw);
    if (!startParsed) {
      skippedCount += 1;
      return;
    }

    const title = unescapeIcsText(currentSummary).slice(0, 140) || 'Imported class / event';
    const endParsed = currentEndRaw ? parseIcsDateTime(currentEndRaw) : null;

    let startMinute = startParsed.minuteOfDay;
    let endMinute = startMinute + 60; // Default 1-hour duration

    if (startParsed.isAllDay) {
      startMinute = 9 * 60;
      endMinute = 10 * 60;
    } else if (endParsed && endParsed.date === startParsed.date && endParsed.minuteOfDay > startMinute) {
      endMinute = endParsed.minuteOfDay;
    } else if (endParsed && endParsed.date > startParsed.date) {
      endMinute = Math.min(1440, startMinute + 90);
    }

    startMinute = Math.max(0, Math.min(1430, startMinute));
    endMinute = Math.max(startMinute + 10, Math.min(1440, endMinute));

    const baseUid =
      unescapeIcsText(currentUid).slice(0, 120) ||
      `ics-${startParsed.date}-${startMinute}-${eventIndex}`;

    const occurrenceDates = expandWeeklyDates(startParsed.date, currentRrule, referenceDate);

    for (const planDate of occurrenceDates) {
      if (events.length >= MAX_ICS_PREVIEW_EVENTS) {
        truncated = true;
        return;
      }

      const externalIcsUid = occurrenceDates.length > 1 ? `${baseUid}::${planDate}` : baseUid;
      const dedupeKey = `${planDate}::${externalIcsUid}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      events.push({
        externalIcsUid,
        planDate,
        title,
        startMinute,
        endMinute,
        isRecurring: occurrenceDates.length > 1,
      });
    }
  };

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      inEvent = true;
      currentUid = '';
      currentSummary = '';
      currentStartRaw = '';
      currentEndRaw = '';
      currentRrule = null;
      continue;
    }

    if (upper === 'END:VEVENT') {
      if (inEvent) {
        flushEvent();
      }
      inEvent = false;
      continue;
    }

    if (!inEvent) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;

    const propHeader = line.slice(0, colonIdx).toUpperCase();
    const propName = propHeader.split(';')[0];
    const propValue = line.slice(colonIdx + 1);

    if (propName === 'UID') currentUid = propValue;
    else if (propName === 'SUMMARY') currentSummary = propValue;
    else if (propName === 'DTSTART') currentStartRaw = propValue;
    else if (propName === 'DTEND') currentEndRaw = propValue;
    else if (propName === 'RRULE') currentRrule = propValue;
  }

  events.sort((a, b) =>
    a.planDate !== b.planDate
      ? a.planDate.localeCompare(b.planDate)
      : a.startMinute - b.startMinute
  );

  if (truncated) {
    warnings.push(`Showing the first ${MAX_ICS_PREVIEW_EVENTS} timetable events so your calendar stays clean.`);
  }

  return {
    events,
    skippedCount,
    truncated,
    warnings,
  };
}
