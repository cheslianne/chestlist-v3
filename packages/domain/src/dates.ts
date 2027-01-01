/**
 * Pure Asia/Manila (UTC+8, no DST) calendar date & Sunday Reset helpers (ADR-014, R-38).
 * Never uses raw UTC `toISOString().slice(0, 10)` for user-local dates.
 */

export const MANILA_TIMEZONE = 'Asia/Manila';
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

/** Returns `YYYY-MM-DD` in Asia/Manila local calendar time. */
export function getManilaDateString(date: Date = new Date()): string {
  const manilaMs = date.getTime() + MANILA_OFFSET_MS;
  const shifted = new Date(manilaMs);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Parses `YYYY-MM-DD` to a UTC midnight Date for safe arithmetic without local-DST drift. */
export function parseCalendarDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD date: ${dateStr}`);
  }
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

export function formatCalendarDate(utcDate: Date): string {
  const year = utcDate.getUTCFullYear();
  const month = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(utcDate.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addCalendarDays(dateStr: string, days: number): string {
  const d = parseCalendarDate(dateStr);
  d.setUTCDate(d.getUTCDate() + Math.trunc(days));
  return formatCalendarDate(d);
}

/** Signed difference `toDate - fromDate` in whole calendar days. */
export function diffCalendarDays(fromDateStr: string, toDateStr: string): number {
  const from = parseCalendarDate(fromDateStr).getTime();
  const to = parseCalendarDate(toDateStr).getTime();
  return Math.round((to - from) / (24 * 60 * 60 * 1000));
}

/**
 * Returns the Monday–Sunday week bounds for a given Manila calendar date.
 * Sunday (UTC day 0) is the LAST day of the week and Chestlist's official Reset Day (ADR-014).
 */
export function getManilaWeekBounds(dateStr: string): {
  weekStart: string;
  weekEnd: string;
  isSunday: boolean;
} {
  const d = parseCalendarDate(dateStr);
  const dayOfWeek = d.getUTCDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const offsetFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const weekStart = addCalendarDays(dateStr, -offsetFromMonday);
  const weekEnd = addCalendarDays(weekStart, 6);
  return {
    weekStart,
    weekEnd,
    isSunday: dayOfWeek === 0,
  };
}

/** Hour of day (0–23) in Asia/Manila. */
export function getManilaHour(date: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(date)
  );
}

/**
 * A `YYYY-MM-DD` date the way people say it: "Wednesday, December 16".
 * `short` gives "Wed, Dec 16". The year shows only when it is not this year. Other text comes back unchanged.
 */
export function friendlyDate(
  dateStr: string,
  style: 'long' | 'short' = 'long',
  today: string = getManilaDateString()
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  return parseCalendarDate(dateStr).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: style,
    month: style,
    day: 'numeric',
    ...(dateStr.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' as const }),
  });
}
