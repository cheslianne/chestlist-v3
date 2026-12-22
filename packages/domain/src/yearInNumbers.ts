/**
 * Overview › "2026 in numbers" (ADR-054). Pure: turns the year's check-in days and tasks
 * into tiles, weekly series and a day-by-day heat grid. No I/O, no diary text.
 */
import type { CheckinGridDay, LifeGoal, PlannerTask } from './types';

const dayNum = (d: string) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
const fromDayNum = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

export interface YearNumbers {
  daysCheckedIn: number;
  tasksDone: number;
  habitTicks: number;
  waterGlasses: number;
  steps: number;
  bestStepDay: number;
}

export interface WeekTaskDay {
  date: string;
  done: number;
  open: number;
}

export interface HeatDay {
  date: string;
  /** 0 = nothing logged … 4 = a full day (check-in, habits, priorities). */
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
}

/** Manila date part of an ISO timestamp, e.g. "2026-12-18T01:00:00Z" → "2026-12-18". */
function manilaDate(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso.slice(0, 10);
  return new Date(t + 8 * 3_600_000).toISOString().slice(0, 10);
}

function dayHasData(d: CheckinGridDay): boolean {
  return (
    d.sleepQuality !== null ||
    d.energy !== null ||
    d.emotions.length > 0 ||
    (d.waterGlasses ?? 0) > 0 ||
    d.habitsDone.length > 0 ||
    d.prioritiesTotal > 0
  );
}

export function yearNumbers(
  year: number,
  days: readonly CheckinGridDay[],
  tasks: readonly Pick<PlannerTask, 'status' | 'completedAt'>[]
): YearNumbers {
  const prefix = `${year}-`;
  const inYear = days.filter((d) => d.logDate.startsWith(prefix));
  return {
    daysCheckedIn: inYear.filter(dayHasData).length,
    tasksDone: tasks.filter(
      (t) => t.status === 'done' && t.completedAt && manilaDate(t.completedAt).startsWith(prefix)
    ).length,
    habitTicks: inYear.reduce((s, d) => s + d.habitsDone.length, 0),
    waterGlasses: inYear.reduce((s, d) => s + (d.waterGlasses ?? 0), 0),
    steps: inYear.reduce((s, d) => s + (d.steps ?? 0), 0),
    bestStepDay: inYear.reduce((m, d) => Math.max(m, d.steps ?? 0), 0),
  };
}

/** Mon–Sun of the week containing `today`: tasks done that day and still open for that day. */
export function tasksThisWeek(
  today: string,
  tasks: readonly Pick<PlannerTask, 'status' | 'completedAt' | 'scheduledDate'>[]
): WeekTaskDay[] {
  const t = dayNum(today);
  const weekday = (new Date(t * 86_400_000).getUTCDay() + 6) % 7; // Mon = 0
  const monday = t - weekday;
  return Array.from({ length: 7 }, (_, i) => {
    const date = fromDayNum(monday + i);
    return {
      date,
      done: tasks.filter(
        (x) => x.status === 'done' && x.completedAt && manilaDate(x.completedAt) === date
      ).length,
      open: tasks.filter((x) => x.status !== 'done' && x.scheduledDate === date).length,
    };
  });
}

/** Habit ticks per week for the last `weeks` weeks ending today (for the line chart). */
export function habitTicksByWeek(
  today: string,
  days: readonly CheckinGridDay[],
  weeks = 16
): { weekEnd: string; ticks: number }[] {
  const end = dayNum(today);
  const byDay = new Map(days.map((d) => [d.logDate, d.habitsDone.length]));
  return Array.from({ length: weeks }, (_, k) => {
    const last = end - (weeks - 1 - k) * 7;
    let ticks = 0;
    for (let i = 0; i < 7; i++) ticks += byDay.get(fromDayNum(last - i)) ?? 0;
    return { weekEnd: fromDayNum(last), ticks };
  });
}

/** Average energy (1–5) per month; null for months with no energy logged. */
export function energyByMonth(year: number, days: readonly CheckinGridDay[]): (number | null)[] {
  return Array.from({ length: 12 }, (_, m) => {
    const mm = `${year}-${String(m + 1).padStart(2, '0')}-`;
    const vals = days
      .filter((d) => d.logDate.startsWith(mm) && d.energy !== null)
      .map((d) => d.energy as number);
    return vals.length
      ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10
      : null;
  });
}

/** Every day of the year with a 0–4 level, for the day-by-day grid. */
export function yearHeat(year: number, today: string, days: readonly CheckinGridDay[]): HeatDay[] {
  const byDate = new Map(days.map((d) => [d.logDate, d]));
  const start = dayNum(`${year}-01-01`);
  const end = dayNum(`${year}-12-31`);
  const t = dayNum(today);
  const out: HeatDay[] = [];
  for (let n = start; n <= end; n++) {
    const date = fromDayNum(n);
    const d = byDate.get(date);
    let score = 0;
    if (d) {
      if (d.sleepQuality !== null || d.energy !== null || d.emotions.length > 0) score += 1;
      if (d.habitsDone.length > 0) score += 1;
      if (d.habitsDone.length >= 3) score += 1;
      if (d.prioritiesTotal > 0 && d.prioritiesDone >= d.prioritiesTotal) score += 1;
      if ((d.waterGlasses ?? 0) >= 6) score += 1;
    }
    out.push({ date, level: Math.min(4, score) as HeatDay['level'], future: n > t });
  }
  return out;
}

export interface MonthGoalBox {
  month: number; // 1-12
  done: number;
  total: number;
  /** 0 = no goals, 1 = under 30%, 2 = under 60%, 3 = under 100%, 4 = all done. */
  level: 0 | 1 | 2 | 3 | 4;
}

/** Your year (Dec 22 redesign): each month shaded by how many of that month's goals are achieved. */
export function monthGoalBoxes(year: number, goals: readonly LifeGoal[]): MonthGoalBox[] {
  return Array.from({ length: 12 }, (_, i) => {
    const mine = goals.filter((g) => g.year === year && g.month === i + 1);
    const done = mine.filter((g) => g.status === 'achieved').length;
    const total = mine.length;
    const r = total ? done / total : 0;
    const level: MonthGoalBox['level'] =
      total === 0 ? 0 : r === 1 ? 4 : r >= 0.6 ? 3 : r >= 0.3 ? 2 : 1;
    return { month: i + 1, done, total, level };
  });
}
