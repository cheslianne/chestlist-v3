/**
 * Overview "Your day" capsule timeline (ADR-050). Pure: turns a day's time blocks into
 * ordered rows with their state relative to "now" and the free gaps between them.
 */

export interface TimelineBlockInput {
  id: string;
  startMinute: number;
  endMinute: number;
  isCompleted: boolean;
}

export type TimelineState = 'past' | 'now' | 'next' | 'later';

export type TimelineRow<B extends TimelineBlockInput> =
  | {
      kind: 'block';
      block: B;
      durationMinutes: number;
      state: TimelineState;
      /** 0..1 how much of the block has passed (1 for past, 0 for future). */
      progress: number;
      /** Minutes left when the block is happening now, else null. */
      minutesLeft: number | null;
    }
  | { kind: 'gap'; startMinute: number; endMinute: number; minutes: number; isNow: boolean };

/** Gaps shorter than this are not shown as a break. */
export const MIN_BREAK_MINUTES = 30;

/** Minutes since midnight in Asia/Manila for a moment. */
export function manilaMinuteOfDay(date: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}

/** "15 min", "1 hour", "1 hr 30 min", "2 hours". */
export function formatDurationShort(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (rest === 0) return h === 1 ? '1 hour' : `${h} hours`;
  return `${h} hr ${rest} min`;
}

/** "A 1 hour break." */
export function breakLabel(minutes: number): string {
  return `A ${formatDurationShort(minutes)} break.`;
}

/**
 * Orders blocks by start, marks past / now / next / later against `nowMinute`
 * (null when the day shown is not today: every block is "later", or "past" for earlier days),
 * and inserts break rows for free gaps of at least MIN_BREAK_MINUTES.
 */
export function buildDayTimeline<B extends TimelineBlockInput>(
  blocks: readonly B[],
  nowMinute: number | null,
  dayIsPast = false
): TimelineRow<B>[] {
  const sorted = [...blocks]
    .filter((b) => b.endMinute > b.startMinute)
    .sort((a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute);

  let nextAssigned = false;
  const rows: TimelineRow<B>[] = [];
  let coveredUntil: number | null = null;

  for (const block of sorted) {
    if (coveredUntil !== null && block.startMinute - coveredUntil >= MIN_BREAK_MINUTES) {
      rows.push({
        kind: 'gap',
        startMinute: coveredUntil,
        endMinute: block.startMinute,
        minutes: block.startMinute - coveredUntil,
        isNow: nowMinute !== null && nowMinute >= coveredUntil && nowMinute < block.startMinute,
      });
    }
    coveredUntil = Math.max(coveredUntil ?? 0, block.endMinute);

    const duration = block.endMinute - block.startMinute;
    let state: TimelineState;
    let progress = 0;
    let minutesLeft: number | null = null;

    if (nowMinute === null) {
      state = dayIsPast ? 'past' : 'later';
      progress = dayIsPast ? 1 : 0;
    } else if (nowMinute >= block.endMinute) {
      state = 'past';
      progress = 1;
    } else if (nowMinute >= block.startMinute) {
      state = 'now';
      progress = (nowMinute - block.startMinute) / duration;
      minutesLeft = block.endMinute - nowMinute;
    } else if (!nextAssigned) {
      state = 'next';
    } else {
      state = 'later';
    }
    if (state === 'next') nextAssigned = true;

    rows.push({ kind: 'block', block, durationMinutes: duration, state, progress, minutesLeft });
  }
  return rows;
}
