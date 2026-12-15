/**
 * Pure Habits, 5-Stage Growing Habit Tree, Daily Forest, Goal-Based Streaks,
 * Weekly/Monthly/Yearly Progress, and Yearly Dashboard calculators (R-40 to R-42).
 * Zero network, zero storage, zero browser APIs.
 */

import { addCalendarDays, getManilaWeekBounds } from './dates';
import type { LifeArea } from './planner';

export type HabitCadence = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type HabitTreeStage = 1 | 2 | 3 | 4 | 5;

export interface HabitTreeInfo {
  stage: HabitTreeStage;
  name: 'Seed' | 'Sprout' | 'Sapling' | 'Budding' | 'Full Bloom';
  caption: string;
  percentage: number;
}

export interface DomainHabit {
  id: string;
  title: string;
  cadence: HabitCadence;
  weeklyGoalCount: number; // 1..7 for daily habits
  /** Days a daily habit is due, 0 = Sunday … 6 = Saturday; null = every day (ADR-041). */
  daysOfWeek?: readonly number[] | null;
  lifeArea: LifeArea;
  icon: string;
  color: string;
  isArchived: boolean;
  sortOrder: number;
}

export interface DomainHabitLog {
  id: string;
  habitId: string;
  logDate: string; // YYYY-MM-DD (daily: exact day; weekly: weekStart; monthly: YYYY-MM-01; yearly: YYYY-01-01)
  completed: boolean;
  durationMinutes?: number | null;
  note?: string;
}

export interface HabitRowStats {
  habitId: string;
  title: string;
  color: string;
  lifeArea: LifeArea;
  weeklyGoalCount: number;
  goalDays: number;
  doneDays: number;
  misses: number;
  percentage: number;
  currentStreak: number;
  bestStreak: number;
  totalMinutes: number;
  todayMinutes: number;
}

export interface DailyForestPoint {
  date: string;
  dayNum: number;
  weekIndex: number; // 1..5
  doneCount: number;
  totalHabits: number;
  percentage: number;
  treeStage: HabitTreeStage;
}

export interface WeeklyProgressBar {
  weekIndex: number; // 1..5
  label: string;
  startDay: number;
  endDay: number;
  doneCount: number;
  possibleCount: number;
  percentage: number;
  isBestWeek: boolean;
}

export interface MonthlyHabitAnalytics {
  year: number;
  month: number;
  daysInMonth: number;
  todayTree: HabitTreeInfo;
  monthTree: HabitTreeInfo;
  momentumRings: {
    todayPct: number;
    last7DaysPct: number;
    monthPct: number;
    momentumPct: number;
    totalDone: number;
    totalRemaining: number;
  };
  perHabit: HabitRowStats[];
  topHabits: HabitRowStats[];
  dailyForest: DailyForestPoint[];
  weeklyBars: WeeklyProgressBar[];
  bestWeekIndex: number | null;
  summary: {
    daysTracked: number;
    bestDayDate: string | null;
    bestDayPct: number;
    bestHabitTitle: string | null;
    consistencyPct: number;
  };
}

export interface YearlyMonthBreakdown {
  month: number; // 1..12
  label: string;
  doneCount: number;
  leftCount: number;
  percentage: number;
  treeStage: HabitTreeStage;
  topMood: string | null;
  avgSleepMinutes: number | null;
}

export interface YearlyHabitDashboard {
  year: number;
  months: YearlyMonthBreakdown[];
  yearInNumbers: {
    habitsTicked: number;
    perfectDaysCount: number;
    bestMonthLabel: string | null;
    bestMonthPct: number;
    bestStreak: number;
    avgSleepMinutes: number | null;
    daysTracked: number;
  };
}

export const MONTH_LABELS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const MAX_ACTIVE_DAILY_HABITS = 15;
export const MAX_ACTIVE_MONTHLY_HABITS = 16;
export const MAX_ACTIVE_YEARLY_HABITS = 15;

/**
 * R-40 — 5-Stage Growing Habit Tree:
 * 0% -> Stage 1 (Seed)
 * 1–39% -> Stage 2 (Sprout)
 * 40–69% -> Stage 3 (Sapling)
 * 70–99% -> Stage 4 (Budding)
 * 100% -> Stage 5 (Full Bloom)
 */
export function getHabitTreeStage(percentage: number): HabitTreeInfo {
  const pct = Math.max(0, Math.min(100, Math.round(Number.isFinite(percentage) ? percentage : 0)));
  if (pct <= 0) {
    return {
      stage: 1,
      name: 'Seed',
      caption: 'A quiet seed waiting for your first tiny tick today.',
      percentage: 0,
    };
  }
  if (pct <= 39) {
    return {
      stage: 2,
      name: 'Sprout',
      caption: 'Fresh green shoots — you started showing up.',
      percentage: pct,
    };
  }
  if (pct <= 69) {
    return {
      stage: 3,
      name: 'Sapling',
      caption: 'Growing tall and steady — halfway to bloom!',
      percentage: pct,
    };
  }
  if (pct <= 99) {
    return {
      stage: 4,
      name: 'Budding',
      caption: 'Buds are opening — almost a full bloom day.',
      percentage: pct,
    };
  }
  return {
    stage: 5,
    name: 'Full Bloom',
    caption: '100% full bloom — every habit ticked today!',
    percentage: 100,
  };
}

/**
 * R-41 — Computes consecutive day streak AND goal-based weekly streak for a daily habit.
 * Returns both current and best streak counts (using consecutive days when weeklyGoalCount === 7,
 * or consecutive streak weeks meeting `weeklyGoalCount` when weeklyGoalCount < 7, converted cleanly
 * as completed-day streak or goal-met days so progress always feels rewarding!).
 */
export function computeHabitStreaks(
  completedDates: readonly string[],
  weeklyGoalCount: number,
  referenceDate: string
): { currentStreak: number; bestStreak: number; goalWeeksStreak: number } {
  const uniqueSorted = [...new Set(completedDates)].sort();
  if (uniqueSorted.length === 0) {
    return { currentStreak: 0, bestStreak: 0, goalWeeksStreak: 0 };
  }

  const dateSet = new Set(uniqueSorted);

  // Best consecutive day streak across all history
  let bestStreak = 1;
  let run = 1;
  for (let i = 1; i < uniqueSorted.length; i++) {
    if (addCalendarDays(uniqueSorted[i - 1], 1) === uniqueSorted[i]) {
      run += 1;
      if (run > bestStreak) bestStreak = run;
    } else {
      run = 1;
    }
  }

  // Current consecutive day streak ending at referenceDate or yesterday
  let cursor = dateSet.has(referenceDate) ? referenceDate : addCalendarDays(referenceDate, -1);
  let currentStreak = 0;
  while (dateSet.has(cursor)) {
    currentStreak += 1;
    cursor = addCalendarDays(cursor, -1);
  }

  // Goal-based weekly streak (how many consecutive Mon–Sun weeks met `weeklyGoalCount`)
  const safeGoal = Math.max(1, Math.min(7, Math.round(weeklyGoalCount || 5)));
  const weekCounts = new Map<string, number>();
  for (const d of uniqueSorted) {
    const { weekStart } = getManilaWeekBounds(d);
    weekCounts.set(weekStart, (weekCounts.get(weekStart) || 0) + 1);
  }

  let { weekStart: checkWeek } = getManilaWeekBounds(referenceDate);
  let goalWeeksStreak = 0;
  // If current week hasn't reached the goal yet, check starting from previous week
  if ((weekCounts.get(checkWeek) || 0) < safeGoal) {
    checkWeek = addCalendarDays(checkWeek, -7);
  }
  while ((weekCounts.get(checkWeek) || 0) >= safeGoal) {
    goalWeeksStreak += 1;
    checkWeek = addCalendarDays(checkWeek, -7);
  }

  return { currentStreak, bestStreak, goalWeeksStreak };
}

// ─── Pick days (ADR-041) ───────────────────────────────────────────────────

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Day of the week for a calendar date: 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Unique sorted days 0–6; null when none or all seven are picked (= every day). */
export function normalizeDaysOfWeek(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const days = [
    ...new Set(value.filter((v) => Number.isInteger(v) && v >= 0 && v <= 6) as number[]),
  ].sort((a, b) => a - b);
  return days.length === 0 || days.length === 7 ? null : days;
}

export function isHabitDueOn(
  habit: { daysOfWeek?: readonly number[] | null },
  date: string
): boolean {
  const days = habit.daysOfWeek;
  return !days || days.length === 0 || days.includes(weekdayOf(date));
}

/** "Every day", "Sundays", "Mon, Wed and Fri", "Weekdays", "Weekends". */
export function describeHabitDays(daysOfWeek: readonly number[] | null | undefined): string {
  const days = normalizeDaysOfWeek(daysOfWeek ? [...daysOfWeek] : null);
  if (!days) return 'Every day';
  if (days.join() === '1,2,3,4,5') return 'Weekdays';
  if (days.join() === '0,6') return 'Weekends';
  if (days.length === 1) return `${WEEKDAY_LONG[days[0]]}s`;
  const names = days.map((d) => WEEKDAY_SHORT[d]);
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Streaks for a habit with picked days: a streak is a run of due days that were done;
 * days the habit is not due are skipped, not counted as misses.
 */
export function computeScheduledStreaks(
  completedDates: readonly string[],
  daysOfWeek: readonly number[],
  referenceDate: string
): { currentStreak: number; bestStreak: number } {
  const done = new Set(completedDates);
  const sorted = [...done].sort();
  if (sorted.length === 0) return { currentStreak: 0, bestStreak: 0 };
  const due = (d: string) => daysOfWeek.includes(weekdayOf(d));

  let best = 0;
  let run = 0;
  const last =
    referenceDate > sorted[sorted.length - 1] ? referenceDate : sorted[sorted.length - 1];
  for (let d = sorted[0]; d <= last; d = addCalendarDays(d, 1)) {
    if (!due(d)) continue;
    if (done.has(d)) {
      run += 1;
      if (run > best) best = run;
    } else if (d < referenceDate) {
      run = 0;
    }
  }

  // Current: walk back over due days; today (if due) may still be open.
  let current = 0;
  let cursor = referenceDate;
  let first = true;
  for (let i = 0; i < 4000; i++) {
    if (due(cursor)) {
      if (done.has(cursor)) current += 1;
      else if (!(first && cursor === referenceDate)) break;
      first = false;
    }
    cursor = addCalendarDays(cursor, -1);
    if (cursor < sorted[0]) break;
  }
  return { currentStreak: current, bestStreak: Math.max(best, current) };
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function computeMonthlyHabitAnalytics(input: {
  habits: readonly DomainHabit[];
  logs: readonly DomainHabitLog[];
  year: number;
  month: number;
  todayStr: string;
}): MonthlyHabitAnalytics {
  const { year, month, todayStr } = input;
  const daysInMonth = getDaysInMonth(year, month);
  const ymPrefix = `${year}-${String(month).padStart(2, '0')}`;

  const activeDaily = input.habits.filter((h) => h.cadence === 'daily' && !h.isArchived);
  const completedLogs = input.logs.filter((l) => l.completed);

  // Map logs by habitId -> Map<date, DomainHabitLog>
  const byHabit = new Map<string, Map<string, DomainHabitLog>>();
  for (const log of completedLogs) {
    let map = byHabit.get(log.habitId);
    if (!map) {
      map = new Map();
      byHabit.set(log.habitId, map);
    }
    map.set(log.logDate, log);
  }

  // Per-habit monthly stats
  const perHabit: HabitRowStats[] = activeDaily.map((habit) => {
    const habitMap = byHabit.get(habit.id) ?? new Map<string, DomainHabitLog>();
    const allDates = [...habitMap.keys()];
    let doneDays = 0;
    let totalMinutes = 0;

    const pickedDays = normalizeDaysOfWeek(habit.daysOfWeek ? [...habit.daysOfWeek] : null);
    let dueDays = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${ymPrefix}-${String(d).padStart(2, '0')}`;
      if (isHabitDueOn(habit, dateStr)) dueDays += 1;
      const entry = habitMap.get(dateStr);
      if (entry) {
        doneDays += 1;
        totalMinutes += entry.durationMinutes ?? 0;
      }
    }

    const goalDays = pickedDays
      ? Math.max(1, dueDays)
      : Math.min(daysInMonth, Math.max(1, Math.round((habit.weeklyGoalCount / 7) * daysInMonth)));
    const percentage = Math.min(100, Math.round((doneDays / Math.max(1, goalDays)) * 100));
    const streaks = pickedDays
      ? computeScheduledStreaks(allDates, pickedDays, todayStr)
      : computeHabitStreaks(allDates, habit.weeklyGoalCount, todayStr);
    const todayMinutes = habitMap.get(todayStr)?.durationMinutes ?? 0;

    return {
      habitId: habit.id,
      title: habit.title,
      color: habit.color,
      lifeArea: habit.lifeArea,
      weeklyGoalCount: habit.weeklyGoalCount,
      goalDays,
      doneDays,
      misses: Math.max(0, goalDays - doneDays),
      percentage,
      currentStreak: streaks.currentStreak,
      bestStreak: streaks.bestStreak,
      totalMinutes,
      todayMinutes,
    };
  });

  const topHabits = [...perHabit]
    .sort((a, b) =>
      b.doneDays !== a.doneDays ? b.doneDays - a.doneDays : b.percentage - a.percentage
    )
    .slice(0, 5);

  // Daily Progress Chart + Daily Forest (1..daysInMonth)
  const dailyForest: DailyForestPoint[] = [];
  let daysTracked = 0;
  let bestDayDate: string | null = null;
  let bestDayPct = 0;
  let totalDoneInMonth = 0;
  let monthPossible = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${ymPrefix}-${String(d).padStart(2, '0')}`;
    const dueToday = activeDaily.filter((habit) => isHabitDueOn(habit, dateStr));
    let doneCount = 0;
    for (const habit of dueToday) {
      if (byHabit.get(habit.id)?.has(dateStr)) {
        doneCount += 1;
      }
    }
    if (doneCount > 0) daysTracked += 1;
    totalDoneInMonth += doneCount;
    monthPossible += dueToday.length;

    const pct = dueToday.length === 0 ? 0 : Math.round((doneCount / dueToday.length) * 100);
    if (doneCount > 0 && pct >= bestDayPct) {
      bestDayPct = pct;
      bestDayDate = dateStr;
    }

    const weekIndex = Math.min(5, Math.floor((d - 1) / 7) + 1);
    dailyForest.push({
      date: dateStr,
      dayNum: d,
      weekIndex,
      doneCount,
      totalHabits: dueToday.length,
      percentage: pct,
      treeStage: getHabitTreeStage(pct).stage,
    });
  }

  // Weekly Progress Bars (Weeks 1..5) + Best Week
  const weeklyBars: WeeklyProgressBar[] = [];
  for (let w = 1; w <= 5; w++) {
    const startDay = (w - 1) * 7 + 1;
    if (startDay > daysInMonth) break;
    const endDay = Math.min(daysInMonth, w * 7);
    const slice = dailyForest.filter((pt) => pt.dayNum >= startDay && pt.dayNum <= endDay);
    const doneCount = slice.reduce((acc, pt) => acc + pt.doneCount, 0);
    const possibleCount = slice.reduce((acc, pt) => acc + pt.totalHabits, 0);
    const percentage = possibleCount === 0 ? 0 : Math.round((doneCount / possibleCount) * 100);
    weeklyBars.push({
      weekIndex: w,
      label: `Week ${w}`,
      startDay,
      endDay,
      doneCount,
      possibleCount,
      percentage,
      isBestWeek: false,
    });
  }

  let bestWeekIndex: number | null = null;
  let bestWeekPct = 0;
  for (const bar of weeklyBars) {
    if (bar.doneCount > 0 && bar.percentage >= bestWeekPct) {
      bestWeekPct = bar.percentage;
      bestWeekIndex = bar.weekIndex;
    }
  }
  for (const bar of weeklyBars) {
    bar.isBestWeek = bestWeekIndex !== null && bar.weekIndex === bestWeekIndex;
  }

  // Momentum Rings (Today, Last 7 Days, Month, Momentum)
  const dueOnToday = activeDaily.filter((habit) => isHabitDueOn(habit, todayStr));
  let todayDone = 0;
  for (const habit of dueOnToday) {
    if (byHabit.get(habit.id)?.has(todayStr)) todayDone += 1;
  }
  const todayPct = dueOnToday.length === 0 ? 0 : Math.round((todayDone / dueOnToday.length) * 100);

  let last7Done = 0;
  let last7Possible = 0;
  for (let offset = 0; offset < 7; offset++) {
    const dStr = addCalendarDays(todayStr, -offset);
    for (const habit of activeDaily) {
      if (!isHabitDueOn(habit, dStr)) continue;
      last7Possible += 1;
      if (byHabit.get(habit.id)?.has(dStr)) last7Done += 1;
    }
  }
  const last7DaysPct = last7Possible === 0 ? 0 : Math.round((last7Done / last7Possible) * 100);

  const monthPct = monthPossible === 0 ? 0 : Math.round((totalDoneInMonth / monthPossible) * 100);
  const momentumPct = Math.round(todayPct * 0.35 + last7DaysPct * 0.4 + monthPct * 0.25);

  return {
    year,
    month,
    daysInMonth,
    todayTree: getHabitTreeStage(todayPct),
    monthTree: getHabitTreeStage(monthPct),
    momentumRings: {
      todayPct,
      last7DaysPct,
      monthPct,
      momentumPct,
      totalDone: totalDoneInMonth,
      totalRemaining: Math.max(0, monthPossible - totalDoneInMonth),
    },
    perHabit,
    topHabits,
    dailyForest,
    weeklyBars,
    bestWeekIndex,
    summary: {
      daysTracked,
      bestDayDate,
      bestDayPct,
      bestHabitTitle: topHabits[0]?.doneDays ? topHabits[0].title : null,
      consistencyPct: daysInMonth === 0 ? 0 : Math.round((daysTracked / daysInMonth) * 100),
    },
  };
}

/** R-42 — Self-updating Yearly Dashboard combining 12 monthly trees with Sleep & Mood stats. */
export function computeYearlyHabitDashboard(input: {
  habits: readonly DomainHabit[];
  logs: readonly DomainHabitLog[];
  energyLogs: ReadonlyArray<{
    logDate: string;
    sleepMinutes?: number | null;
    mood?: string | null;
  }>;
  year: number;
  todayStr: string;
}): YearlyHabitDashboard {
  const { year, habits, logs, energyLogs, todayStr } = input;
  const activeDaily = habits.filter((h) => h.cadence === 'daily' && !h.isArchived);

  const months: YearlyMonthBreakdown[] = [];
  let totalTicked = 0;
  let perfectDaysCount = 0;
  let bestMonthLabel: string | null = null;
  let bestMonthPct = 0;
  let totalDaysTracked = 0;
  let bestStreak = 0;

  for (let m = 1; m <= 12; m++) {
    const monthly = computeMonthlyHabitAnalytics({
      habits,
      logs,
      year,
      month: m,
      todayStr,
    });

    totalTicked += monthly.momentumRings.totalDone;
    totalDaysTracked += monthly.summary.daysTracked;
    perfectDaysCount += monthly.dailyForest.filter(
      (d) => d.totalHabits > 0 && d.percentage === 100
    ).length;

    for (const h of monthly.perHabit) {
      if (h.bestStreak > bestStreak) bestStreak = h.bestStreak;
    }

    const ymPrefix = `${year}-${String(m).padStart(2, '0')}`;
    const monthEnergy = energyLogs.filter((e) => e.logDate.startsWith(ymPrefix));
    const sleepVals = monthEnergy
      .map((e) => e.sleepMinutes)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    const avgSleepMinutes =
      sleepVals.length > 0
        ? Math.round(sleepVals.reduce((a, b) => a + b, 0) / sleepVals.length)
        : null;

    const moodMap: Record<string, number> = {};
    for (const e of monthEnergy) {
      if (e.mood) moodMap[e.mood] = (moodMap[e.mood] || 0) + 1;
    }
    const topMood = Object.entries(moodMap).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    const pct = monthly.momentumRings.monthPct;
    const label = MONTH_LABELS_SHORT[m - 1];
    if (monthly.momentumRings.totalDone > 0 && pct >= bestMonthPct) {
      bestMonthPct = pct;
      bestMonthLabel = label;
    }

    months.push({
      month: m,
      label,
      doneCount: monthly.momentumRings.totalDone,
      leftCount: activeDaily.length === 0 ? 0 : monthly.momentumRings.totalRemaining,
      percentage: pct,
      treeStage: getHabitTreeStage(pct).stage,
      topMood,
      avgSleepMinutes,
    });
  }

  const yearSleepVals = energyLogs
    .filter((e) => e.logDate.startsWith(`${year}-`))
    .map((e) => e.sleepMinutes)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const avgSleepMinutes =
    yearSleepVals.length > 0
      ? Math.round(yearSleepVals.reduce((a, b) => a + b, 0) / yearSleepVals.length)
      : null;

  return {
    year,
    months,
    yearInNumbers: {
      habitsTicked: totalTicked,
      perfectDaysCount,
      bestMonthLabel,
      bestMonthPct,
      bestStreak,
      avgSleepMinutes,
      daysTracked: totalDaysTracked,
    },
  };
}
