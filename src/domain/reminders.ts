/**
 * Reminders (ADR-039): which notifications are due right now. Pure rules, zero I/O.
 * The server runs them every ~5 minutes; each reminder has a key so it is sent once.
 */

export interface ReminderSettings {
  checkins: boolean;
  /** HH:MM, Manila time */
  morningTime: string;
  nightTime: string;
  water: boolean;
  waterEveryHours: number;
  waterFrom: string;
  waterTo: string;
  bills: boolean;
  /** Days before a debt's due date; 0 = on the due date. */
  billDaysBefore: number[];
  sunday: boolean;
  sundayTime: string;
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  checkins: true,
  morningTime: '08:00',
  nightTime: '21:00',
  water: true,
  waterEveryHours: 2,
  waterFrom: '09:00',
  waterTo: '19:00',
  bills: true,
  billDaysBefore: [3],
  sunday: true,
  sundayTime: '19:00',
};

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function minutesOf(time: string): number | null {
  const m = TIME_RE.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Fills gaps and drops invalid values, so older or partial saves always work. */
export function normalizeReminderSettings(raw: unknown): ReminderSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<string, unknown>>;
  const d = DEFAULT_REMINDER_SETTINGS;
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const time = (v: unknown, fallback: string) =>
    typeof v === 'string' && TIME_RE.test(v) ? v : fallback;
  const every = Number(r.waterEveryHours);
  const days = Array.isArray(r.billDaysBefore)
    ? [
        ...new Set(
          r.billDaysBefore.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 14)
        ),
      ]
    : d.billDaysBefore;
  return {
    checkins: bool(r.checkins, d.checkins),
    morningTime: time(r.morningTime, d.morningTime),
    nightTime: time(r.nightTime, d.nightTime),
    water: bool(r.water, d.water),
    waterEveryHours: [1, 2, 3, 4].includes(every) ? every : d.waterEveryHours,
    waterFrom: time(r.waterFrom, d.waterFrom),
    waterTo: time(r.waterTo, d.waterTo),
    bills: bool(r.bills, d.bills),
    billDaysBefore: days.sort((a, b) => b - a),
    sunday: bool(r.sunday, d.sunday),
    sundayTime: time(r.sundayTime, d.sundayTime),
  };
}

export interface ReminderDebt {
  id: string;
  title: string;
  remainingCentavos: number;
  /** YYYY-MM-DD */
  dueDate: string;
}

export interface ReminderContext {
  /** Manila date YYYY-MM-DD and minutes since midnight. */
  date: string;
  minutesNow: number;
  /** 0 = Sunday */
  weekday: number;
  morningDone: boolean;
  nightDone: boolean;
  waterCups: number;
  waterGoal: number;
  debts: ReminderDebt[];
  week: {
    spentCentavos: number;
    budgetCentavos: number | null;
    checkinStreak: number;
    steps: number | null;
  };
}

export interface DueReminder {
  /** Unique per send: a reminder with a key already sent is never sent again. */
  key: string;
  title: string;
  body: string;
  /** Where tapping the notification opens Chestlist. */
  url: string;
  /** Replaces an older notification of the same kind on the phone. */
  tag: string;
}

/** A reminder may still go out this long after its time (the server can be asleep). */
const LATE_WINDOW_MIN = 120;
const WATER_WINDOW_MIN = 60;
const BILLS_FROM_MIN = 9 * 60;
const BILLS_UNTIL_MIN = 21 * 60;

function inWindow(now: number, at: number | null, window: number): boolean {
  return at !== null && now >= at && now < at + window;
}

export function formatPeso(centavos: number): string {
  const pesos = centavos / 100;
  return `₱${pesos.toLocaleString('en-PH', {
    minimumFractionDigits: Number.isInteger(pesos) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function daysBetween(from: string, to: string): number {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

function shortDate(date: string): string {
  const d = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)));
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** Water reminder times between waterFrom and waterTo, every waterEveryHours. */
export function waterSlots(s: ReminderSettings): number[] {
  const from = minutesOf(s.waterFrom);
  const to = minutesOf(s.waterTo);
  if (from === null || to === null || to < from) return [];
  const slots: number[] = [];
  for (let t = from; t <= to; t += s.waterEveryHours * 60) slots.push(t);
  return slots;
}

export function dueReminders(
  settings: ReminderSettings,
  ctx: ReminderContext,
  alreadySent: ReadonlySet<string>
): DueReminder[] {
  const out: DueReminder[] = [];
  const add = (r: DueReminder) => {
    if (!alreadySent.has(r.key)) out.push(r);
  };
  const now = ctx.minutesNow;

  if (settings.checkins) {
    if (!ctx.morningDone && inWindow(now, minutesOf(settings.morningTime), LATE_WINDOW_MIN)) {
      add({
        key: `checkin-morning:${ctx.date}`,
        title: 'Good morning ☀️',
        body: "Your morning check-in takes a minute: sleep, energy and today's Top 3.",
        url: '/?open=checkin',
        tag: 'checkin',
      });
    }
    const night = minutesOf(settings.nightTime);
    // Night reminders stop at midnight: tomorrow is a new day.
    if (!ctx.nightDone && inWindow(now, night, Math.min(LATE_WINDOW_MIN, 1440 - (night ?? 0)))) {
      add({
        key: `checkin-night:${ctx.date}`,
        title: 'Time for your night check-in',
        body: 'How did today feel? Log your moods and one good thing for +5 ★.',
        url: '/?open=checkin',
        tag: 'checkin',
      });
    }
  }

  if (settings.water && ctx.waterGoal > 0) {
    const slots = waterSlots(settings);
    slots.forEach((slot, i) => {
      if (!inWindow(now, slot, WATER_WINDOW_MIN)) return;
      // On track = at least the share of the goal due by this reminder.
      const expected = Math.floor((ctx.waterGoal * (i + 1)) / slots.length);
      if (ctx.waterCups >= expected) return;
      const hh = String(Math.floor(slot / 60)).padStart(2, '0');
      add({
        key: `water:${ctx.date}:${hh}`,
        title: 'Water break 💧',
        body: `You're at ${ctx.waterCups} of ${ctx.waterGoal} glasses. One now keeps you on track.`,
        url: '/?open=water',
        tag: 'water',
      });
    });
  }

  if (settings.bills && now >= BILLS_FROM_MIN && now < BILLS_UNTIL_MIN) {
    for (const debt of ctx.debts) {
      if (debt.remainingCentavos <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(debt.dueDate)) continue;
      const left = daysBetween(ctx.date, debt.dueDate);
      if (!settings.billDaysBefore.includes(left)) continue;
      add({
        key: `bill:${debt.id}:${debt.dueDate}:${left}`,
        title:
          left === 0
            ? `${debt.title} is due today`
            : `${debt.title} is due in ${left} day${left === 1 ? '' : 's'}`,
        body: `${formatPeso(debt.remainingCentavos)} left to pay · due ${shortDate(debt.dueDate)}.`,
        url: '/?open=debts',
        tag: `bill-${debt.id}`,
      });
    }
  }

  if (
    settings.sunday &&
    ctx.weekday === 0 &&
    inWindow(now, minutesOf(settings.sundayTime), LATE_WINDOW_MIN)
  ) {
    const w = ctx.week;
    const parts = [
      w.budgetCentavos
        ? `Spent ${formatPeso(w.spentCentavos)} of ${formatPeso(w.budgetCentavos)}`
        : `Spent ${formatPeso(w.spentCentavos)}`,
      `${w.checkinStreak}-day check-in streak`,
      ...(w.steps !== null ? [`${w.steps.toLocaleString('en-US')} steps`] : []),
    ];
    add({
      key: `sunday:${ctx.date}`,
      title: 'Your week in Chestlist',
      body: `${parts.join(' · ')}. Ready for Sunday Reset?`,
      url: '/?open=sunday-reset',
      tag: 'sunday',
    });
  }

  return out;
}

/** Monday of the Manila week that holds `date` (weekly budget resets on Monday). */
export function weekStart(date: string): string {
  const d = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)));
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}
