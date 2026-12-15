/**
 * Pure reader for a live iCalendar feed (e.g. Google Calendar's "Secret address in iCal format").
 * Unlike the timetable importer in `ics.ts` (one-off uploads, weekly repeats only), this handles
 * what real calendars contain: time zones, all-day and multi-day events, daily/weekly/monthly/
 * yearly repeats with INTERVAL, COUNT and UNTIL, deleted occurrences (EXDATE), edited single
 * occurrences (RECURRENCE-ID) and cancellations. Only events inside [fromDate, toDate] (Asia/Manila
 * dates) are returned. Zero I/O.
 */

import type { ExternalCalendarEvent } from './types.ts';

import { addCalendarDays } from './dates';

export const MAX_FEED_BYTES = 10 * 1024 * 1024;
export const MAX_FEED_EVENTS = 2000;
/** Safety cap on dates walked per repeating event (a daily event from 1990 is ~13,000). */
const MAX_ITERATIONS_PER_SERIES = 40000;
/** Multi-day events are shown on at most this many days. */
const MAX_SPAN_DAYS = 31;
const MANILA_TZ = 'Asia/Manila';
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

interface IcsTime {
  /** UTC instant in ms (for all-day values: the Manila midnight of that date). */
  ms: number;
  allDay: boolean;
  /** Wall-clock fields in the event's own zone, used to repeat "same local time". */
  local: { y: number; m: number; d: number; hh: number; mm: number; ss: number };
  tzid: string | null;
  isUtc: boolean;
}

interface RawEvent {
  uid: string;
  summary: string;
  location: string;
  status: string;
  start: IcsTime | null;
  end: IcsTime | null;
  durationMs: number | null;
  rrule: string | null;
  exdates: number[];
  recurrenceId: IcsTime | null;
}

// --- Time zones --------------------------------------------------------------------------------

const offsetFormatterCache = new Map<string, Intl.DateTimeFormat | null>();

function zoneFormatter(tz: string): Intl.DateTimeFormat | null {
  if (!offsetFormatterCache.has(tz)) {
    try {
      offsetFormatterCache.set(
        tz,
        new Intl.DateTimeFormat('en-US', {
          timeZone: tz,
          hourCycle: 'h23',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    } catch {
      offsetFormatterCache.set(tz, null);
    }
  }
  return offsetFormatterCache.get(tz) ?? null;
}

/** Offset (ms) of `tz` from UTC at the given instant; unknown zones fall back to Manila. */
function zoneOffsetMs(tz: string, atMs: number): number {
  const fmt = zoneFormatter(tz);
  if (!fmt) return MANILA_OFFSET_MS;
  const parts: Record<string, number> = {};
  for (const p of fmt.formatToParts(new Date(atMs))) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  return asUtc - Math.floor(atMs / 1000) * 1000;
}

/** Converts a wall-clock time in `tz` to a UTC instant (handles DST by re-checking the offset). */
function wallTimeToUtc(
  local: { y: number; m: number; d: number; hh: number; mm: number; ss: number },
  tz: string
): number {
  const naive = Date.UTC(local.y, local.m - 1, local.d, local.hh, local.mm, local.ss);
  const first = naive - zoneOffsetMs(tz, naive);
  const second = naive - zoneOffsetMs(tz, first);
  return second;
}

function toManilaParts(ms: number): { date: string; minute: number } {
  const d = new Date(ms + MANILA_OFFSET_MS);
  return {
    date: d.toISOString().slice(0, 10),
    minute: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

// --- Parsing helpers ---------------------------------------------------------------------------

function unfold(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
    } else if (line.trim()) {
      out.push(line);
    }
  }
  return out;
}

function unescapeText(value: string): string {
  let out = value
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
  let cleaned = '';
  for (let i = 0; i < out.length; i += 1) {
    const code = out.charCodeAt(i);
    cleaned += code < 32 || code === 127 ? ' ' : out[i];
  }
  out = cleaned.replace(/\s+/g, ' ').trim();
  return out;
}

function parseParams(header: string): { name: string; params: Record<string, string> } {
  const [name, ...rest] = header.split(';');
  const params: Record<string, string> = {};
  for (const p of rest) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params };
}

function parseIcsTime(value: string, params: Record<string, string>): IcsTime | null {
  const v = value.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (dateOnly || params.VALUE === 'DATE') {
    const m = dateOnly ?? /^(\d{4})(\d{2})(\d{2})/.exec(v);
    if (!m) return null;
    const local = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]), hh: 0, mm: 0, ss: 0 };
    return {
      ms: Date.UTC(local.y, local.m - 1, local.d) - MANILA_OFFSET_MS,
      allDay: true,
      local,
      tzid: null,
      isUtc: false,
    };
  }
  const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(v);
  if (!dt) return null;
  const local = {
    y: Number(dt[1]),
    m: Number(dt[2]),
    d: Number(dt[3]),
    hh: Number(dt[4]),
    mm: Number(dt[5]),
    ss: Number(dt[6] ?? 0),
  };
  if (
    local.m < 1 ||
    local.m > 12 ||
    local.d < 1 ||
    local.d > 31 ||
    local.hh > 23 ||
    local.mm > 59
  ) {
    return null;
  }
  const isUtc = Boolean(dt[7]);
  const tzid = isUtc ? null : (params.TZID ?? null);
  const ms = isUtc
    ? Date.UTC(local.y, local.m - 1, local.d, local.hh, local.mm, local.ss)
    : wallTimeToUtc(local, tzid ?? MANILA_TZ);
  return { ms, allDay: false, local, tzid, isUtc };
}

function parseDuration(value: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    value.trim()
  );
  if (!m) return null;
  const ms =
    (Number(m[2] ?? 0) * 7 + Number(m[3] ?? 0)) * DAY_MS +
    Number(m[4] ?? 0) * 3600_000 +
    Number(m[5] ?? 0) * 60_000 +
    Number(m[6] ?? 0) * 1000;
  return m[1] === '-' ? -ms : ms;
}

// --- Repeats -----------------------------------------------------------------------------------

interface Rule {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count: number | null;
  untilMs: number | null;
  byDay: Array<{ ord: number; wd: number }>;
  byMonthDay: number[];
  byMonth: number[];
}

function parseRule(raw: string): Rule | null {
  const parts: Record<string, string> = {};
  for (const piece of raw.split(';')) {
    const eq = piece.indexOf('=');
    if (eq > 0) parts[piece.slice(0, eq).toUpperCase()] = piece.slice(eq + 1).toUpperCase();
  }
  const freq = parts.FREQ;
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') return null;
  let untilMs: number | null = null;
  if (parts.UNTIL) {
    const t = parseIcsTime(parts.UNTIL, /^\d{8}$/.test(parts.UNTIL) ? { VALUE: 'DATE' } : {});
    // A date-only UNTIL includes that whole day.
    if (t) untilMs = t.allDay ? t.ms + DAY_MS - 1 : t.ms;
  }
  const byDay = (parts.BYDAY ?? '')
    .split(',')
    .map((s) => /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(s.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ ord: m[1] ? Number(m[1]) : 0, wd: WEEKDAYS.indexOf(m[2]) }));
  const nums = (s?: string) =>
    (s ?? '')
      .split(',')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n !== 0);
  return {
    freq,
    interval: Math.max(1, Number(parts.INTERVAL) || 1),
    count: parts.COUNT ? Math.max(1, Number(parts.COUNT)) : null,
    untilMs,
    byDay,
    byMonthDay: nums(parts.BYMONTHDAY),
    byMonth: nums(parts.BYMONTH),
  };
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const weekdayOf = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** Days in month (y, m) matching a BYDAY entry like `2MO` or `-1FR` (ord 0 = every such day). */
function monthDaysForByDay(y: number, m: number, ord: number, wd: number): number[] {
  const total = daysInMonth(y, m);
  const matches: number[] = [];
  for (let d = 1; d <= total; d += 1) if (weekdayOf(y, m, d) === wd) matches.push(d);
  if (ord === 0) return matches;
  const pick = ord > 0 ? matches[ord - 1] : matches[matches.length + ord];
  return pick ? [pick] : [];
}

/**
 * Generates occurrence wall-clock dates (y, m, d) of a series, in order, starting at DTSTART.
 * The time of day is kept from DTSTART (in the event's zone), as calendars do.
 */
function* occurrenceDates(
  start: IcsTime,
  rule: Rule
): Generator<{ y: number; m: number; d: number }> {
  const s = start.local;
  const startKey = Date.UTC(s.y, s.m - 1, s.d);
  const emit = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) >= startKey;

  if (rule.freq === 'DAILY') {
    for (let i = 0; ; i += rule.interval) {
      const t = new Date(startKey + i * DAY_MS);
      yield { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
    }
  }

  if (rule.freq === 'WEEKLY') {
    const days = rule.byDay.length > 0 ? rule.byDay.map((b) => b.wd) : [weekdayOf(s.y, s.m, s.d)];
    // Weeks start on Monday (WKST default); walk week by week.
    const startWd = (weekdayOf(s.y, s.m, s.d) + 6) % 7;
    const weekStart = startKey - startWd * DAY_MS;
    const order = [...new Set(days)].map((wd) => (wd + 6) % 7).sort((a, b) => a - b);
    for (let w = 0; ; w += rule.interval) {
      for (const offset of order) {
        const t = new Date(weekStart + (w * 7 + offset) * DAY_MS);
        const y = t.getUTCFullYear();
        const m = t.getUTCMonth() + 1;
        const d = t.getUTCDate();
        if (emit(y, m, d)) yield { y, m, d };
      }
    }
  }

  if (rule.freq === 'MONTHLY') {
    for (let i = 0; ; i += rule.interval) {
      const mIndex = s.m - 1 + i;
      const y = s.y + Math.floor(mIndex / 12);
      const m = (mIndex % 12) + 1;
      let days: number[];
      if (rule.byDay.length > 0) {
        days = rule.byDay.flatMap((b) => monthDaysForByDay(y, m, b.ord, b.wd));
      } else {
        const wanted = rule.byMonthDay.length > 0 ? rule.byMonthDay : [s.d];
        const total = daysInMonth(y, m);
        days = wanted.map((n) => (n > 0 ? n : total + n + 1)).filter((n) => n >= 1 && n <= total);
      }
      for (const d of [...new Set(days)].sort((a, b) => a - b))
        if (emit(y, m, d)) yield { y, m, d };
    }
  }

  // YEARLY
  for (let i = 0; ; i += rule.interval) {
    const y = s.y + i;
    const months = rule.byMonth.length > 0 ? rule.byMonth : [s.m];
    for (const m of [...months].sort((a, b) => a - b)) {
      const days =
        rule.byDay.length > 0
          ? rule.byDay.flatMap((b) => monthDaysForByDay(y, m, b.ord, b.wd))
          : [rule.byMonthDay[0] ?? s.d].filter((d) => d <= daysInMonth(y, m));
      for (const d of [...new Set(days)].sort((a, b) => a - b))
        if (emit(y, m, d)) yield { y, m, d };
    }
  }
}

// --- Main --------------------------------------------------------------------------------------

function instantFor(start: IcsTime, date: { y: number; m: number; d: number }): number {
  const local = { ...start.local, y: date.y, m: date.m, d: date.d };
  if (start.allDay) return Date.UTC(date.y, date.m - 1, date.d) - MANILA_OFFSET_MS;
  if (start.isUtc) return Date.UTC(date.y, date.m - 1, date.d, local.hh, local.mm, local.ss);
  return wallTimeToUtc(local, start.tzid ?? MANILA_TZ);
}

/** Splits one occurrence into per-day Chestlist events (Asia/Manila), clipped to the window. */
function toDayEvents(
  ev: RawEvent,
  startMs: number,
  durationMs: number,
  allDay: boolean,
  fromDate: string,
  toDate: string
): ExternalCalendarEvent[] {
  return splitEventIntoDays({
    key: ev.uid,
    title: unescapeText(ev.summary),
    location: unescapeText(ev.location),
    startMs,
    endMs: startMs + Math.max(0, durationMs),
    allDay,
    fromDate,
    toDate,
  });
}

/**
 * Splits one event occurrence into per-day Chestlist events (Asia/Manila), clipped to
 * [fromDate, toDate]. All-day end times are exclusive (an all-day event on Dec 25 ends Dec 26 00:00).
 */
export function splitEventIntoDays(input: {
  key: string;
  title: string;
  location: string;
  startMs: number;
  endMs: number;
  allDay: boolean;
  fromDate: string;
  toDate: string;
  extra?: Pick<ExternalCalendarEvent, 'calendarName' | 'color' | 'kind'>;
}): ExternalCalendarEvent[] {
  const ev = { uid: input.key };
  const { startMs, allDay, fromDate, toDate } = input;
  const out: ExternalCalendarEvent[] = [];
  const title = input.title.trim().slice(0, 140) || 'Busy';
  const location = input.location.trim().slice(0, 140) || null;
  const endMs = Math.max(startMs, input.endMs);
  const first = toManilaParts(startMs);
  // All-day DTEND is exclusive; timed events ending exactly at midnight end the previous day.
  const last = toManilaParts(Math.max(startMs, endMs - 1));
  let date = first.date;
  for (let i = 0; i < MAX_SPAN_DAYS && date <= last.date; i += 1) {
    if (date >= fromDate && date <= toDate) {
      const isFirst = date === first.date;
      const isLast = date === last.date;
      out.push({
        id: `${ev.uid}|${startMs}|${date}`.slice(0, 200),
        title,
        location,
        date,
        allDay: allDay || (!isFirst && !isLast),
        startMinute: allDay || !isFirst ? null : first.minute,
        endMinute: allDay || !isLast ? null : endMs === startMs ? first.minute : last.minute + 1,
        ...input.extra,
      });
    }
    date = addCalendarDays(date, 1);
  }
  return out;
}

export interface IcsFeedResult {
  events: ExternalCalendarEvent[];
  calendarName: string | null;
  truncated: boolean;
  /** Diagnostics (counts only): events in the whole feed, repeating ones, edited occurrences. */
  stats: { vevents: number; repeating: number; overrides: number };
}

export function parseIcsFeed(
  text: string,
  window: { fromDate: string; toDate: string }
): IcsFeedResult {
  if (new TextEncoder().encode(text).byteLength > MAX_FEED_BYTES) {
    throw new Error('Calendar feed is larger than 10 MB.');
  }
  const lines = unfold(text);
  if (!lines.some((l) => l.toUpperCase().startsWith('BEGIN:VCALENDAR'))) {
    throw new Error('That link did not return a calendar.');
  }

  const windowStartMs = Date.UTC(...splitDate(window.fromDate)) - MANILA_OFFSET_MS - DAY_MS;
  const windowEndMs = Date.UTC(...splitDate(window.toDate)) - MANILA_OFFSET_MS + 2 * DAY_MS;

  let calendarName: string | null = null;
  const masters: RawEvent[] = [];
  const overrides = new Map<string, RawEvent[]>();
  let current: RawEvent | null = null;
  let depth = 0; // skip nested components like VALARM

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      current = {
        uid: '',
        summary: '',
        location: '',
        status: '',
        start: null,
        end: null,
        durationMs: null,
        rrule: null,
        exdates: [],
        recurrenceId: null,
      };
      depth = 0;
      continue;
    }
    if (upper === 'END:VEVENT') {
      if (current?.start) {
        if (current.recurrenceId) {
          const list = overrides.get(current.uid) ?? [];
          list.push(current);
          overrides.set(current.uid, list);
        } else {
          masters.push(current);
        }
      }
      current = null;
      continue;
    }
    if (upper.startsWith('BEGIN:')) {
      if (current) depth += 1;
      continue;
    }
    if (upper.startsWith('END:')) {
      if (current && depth > 0) depth -= 1;
      continue;
    }

    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const { name, params } = parseParams(line.slice(0, colon));
    const value = line.slice(colon + 1);

    if (!current) {
      if (name === 'X-WR-CALNAME') calendarName = unescapeText(value).slice(0, 80) || null;
      continue;
    }
    if (depth > 0) continue;

    if (name === 'UID') current.uid = value.trim();
    else if (name === 'SUMMARY') current.summary = value;
    else if (name === 'LOCATION') current.location = value;
    else if (name === 'STATUS') current.status = value.trim().toUpperCase();
    else if (name === 'DTSTART') current.start = parseIcsTime(value, params);
    else if (name === 'DTEND') current.end = parseIcsTime(value, params);
    else if (name === 'DURATION') current.durationMs = parseDuration(value);
    else if (name === 'RRULE') current.rrule = value;
    else if (name === 'RECURRENCE-ID') current.recurrenceId = parseIcsTime(value, params);
    else if (name === 'EXDATE') {
      for (const part of value.split(',')) {
        const t = parseIcsTime(part, params);
        if (t) current.exdates.push(t.ms);
      }
    }
  }

  const events: ExternalCalendarEvent[] = [];
  let truncated = false;
  const durationOf = (ev: RawEvent): number => {
    if (!ev.start) return 0;
    if (ev.end && ev.end.ms > ev.start.ms) return ev.end.ms - ev.start.ms;
    if (ev.durationMs != null && ev.durationMs > 0) return ev.durationMs;
    return ev.start.allDay ? DAY_MS : 0;
  };
  const push = (ev: RawEvent, startMs: number) => {
    if (ev.status === 'CANCELLED' || !ev.start) return;
    const dur = durationOf(ev);
    if (startMs + dur < windowStartMs || startMs > windowEndMs) return;
    for (const e of toDayEvents(
      ev,
      startMs,
      dur,
      ev.start.allDay,
      window.fromDate,
      window.toDate
    )) {
      if (events.length >= MAX_FEED_EVENTS) {
        truncated = true;
        return;
      }
      events.push(e);
    }
  };

  for (const master of masters) {
    const start = master.start!;
    const replaced = new Map<number, RawEvent>();
    for (const o of overrides.get(master.uid) ?? []) replaced.set(o.recurrenceId!.ms, o);

    const rule = master.rrule ? parseRule(master.rrule) : null;
    if (!rule) {
      push(replaced.get(start.ms) ?? master, start.ms);
      continue;
    }

    const excluded = new Set(master.exdates);
    const dur = durationOf(master);
    let produced = 0;
    let iterations = 0;
    for (const date of occurrenceDates(start, rule)) {
      iterations += 1;
      if (iterations > MAX_ITERATIONS_PER_SERIES) break;
      // Cheap approximate instant (within ±1 day) to skip far-away dates without zone math.
      const approxMs = Date.UTC(date.y, date.m - 1, date.d) - MANILA_OFFSET_MS;
      if (rule.untilMs != null && approxMs - 2 * DAY_MS > rule.untilMs) break;
      if (rule.count != null && produced >= rule.count) break;
      produced += 1; // COUNT includes occurrences later removed by EXDATE (RFC 5545)
      if (approxMs - 2 * DAY_MS > windowEndMs) break;
      if (approxMs + dur + 2 * DAY_MS < windowStartMs) continue;

      const occMs = instantFor(start, date);
      if (rule.untilMs != null && occMs > rule.untilMs) break;
      if (excluded.has(occMs)) continue;
      const override = replaced.get(occMs);
      if (override) {
        replaced.delete(occMs);
        push(override, override.start!.ms);
      } else {
        push(master, occMs);
      }
    }
    // Overrides that moved an occurrence outside the generated set still count.
    for (const o of replaced.values()) push(o, o.start!.ms);
  }

  // Edited occurrences whose series is not in the feed.
  const masterUids = new Set(masters.map((m) => m.uid));
  for (const [uid, list] of overrides) {
    if (!masterUids.has(uid)) for (const o of list) push(o, o.start!.ms);
  }

  events.sort((a, b) =>
    a.date !== b.date
      ? a.date.localeCompare(b.date)
      : (a.startMinute ?? -1) - (b.startMinute ?? -1) || a.title.localeCompare(b.title)
  );
  const overrideCount = [...overrides.values()].reduce((n, list) => n + list.length, 0);
  return {
    events,
    calendarName,
    truncated,
    stats: {
      vevents: masters.length + overrideCount,
      repeating: masters.filter((m) => m.rrule).length,
      overrides: overrideCount,
    },
  };
}

function splitDate(date: string): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y, m - 1, d];
}
