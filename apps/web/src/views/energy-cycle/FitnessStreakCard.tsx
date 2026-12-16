import React, { useState } from 'react';
import { Flame, Footprints, Loader2, Pencil, Star } from 'lucide-react';

import type { FitnessActivity, FitnessActivityKind, FitnessDashboard } from '@chestlist/domain/types';

import { MAX_DAILY_STEP_GOAL, MIN_DAILY_STEP_GOAL } from '@chestlist/domain/fitness';
import { formatSleepDuration } from '@chestlist/domain/energy';
import { updateFitnessStepGoal } from '../../services/energyCycle';
import {
  StitchButton,
  StitchCard,
  StitchMedallion,
  StitchProgressTrack,
} from '../../components/ui';
import { cn } from '../../lib/cn';

interface FitnessStreakCardProps {
  fitness: FitnessDashboard | null;
  onChanged: () => Promise<void>;
  showToast?: (message: string) => void;
}

const KIND_LABEL: Record<FitnessActivityKind, string> = {
  walk: 'Walk',
  run: 'Run',
  hike: 'Hike',
  cycle: 'Ride',
  other: 'Workout',
};

const shortDate = (isoDate: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });

const formatSteps = (steps: number | null) => (steps == null ? '—' : steps.toLocaleString('en-US'));

function activityLine(a: FitnessActivity): string {
  const parts = [shortDate(a.activityDate, { month: 'short', day: 'numeric' })];
  if (a.distanceMeters != null) parts.push(`${(a.distanceMeters / 1000).toFixed(1)} km`);
  parts.push(formatSleepDuration(a.durationMinutes));
  return parts.join(' · ');
}

/**
 * Energy & Cycle → Dashboard walking streak (ADR-027): current/best 🔥 streak, today's steps
 * against the personal goal, the last 7 days, and recent recorded walks.
 */
export const FitnessStreakCard: React.FC<FitnessStreakCardProps> = ({
  fitness,
  onChanged,
  showToast,
}) => {
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);

  if (!fitness) {
    return (
      <StitchCard className="space-y-2">
        <h2 className="text-lg font-extrabold text-[var(--c-tertiary)]">Walking Streak</h2>
        <p className="text-xs font-semibold text-[var(--c-muted)]">
          Your walking streak could not load right now. Your other Energy &amp; Cycle data is safe.
        </p>
      </StitchCard>
    );
  }

  const { streak, settings, recentActivities, nextMilestone } = fitness;
  const goal = settings.dailyStepGoal;
  const todayPct = streak.todaySteps != null ? (streak.todaySteps / goal) * 100 : 0;
  const hasAnyData = streak.lastActiveDate != null || streak.last7Days.some((d) => d.steps != null);

  const startEditingGoal = () => {
    setGoalDraft(String(goal));
    setEditingGoal(true);
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = Number(goalDraft);
    if (!Number.isFinite(next) || next < MIN_DAILY_STEP_GOAL || next > MAX_DAILY_STEP_GOAL) {
      showToast?.(
        `Choose a goal between ${MIN_DAILY_STEP_GOAL.toLocaleString('en-US')} and ${MAX_DAILY_STEP_GOAL.toLocaleString('en-US')} steps.`
      );
      return;
    }
    setSavingGoal(true);
    try {
      const saved = await updateFitnessStepGoal(next);
      await onChanged();
      setEditingGoal(false);
      showToast?.(
        `Daily goal set to ${saved.settings.dailyStepGoal.toLocaleString('en-US')} steps.`
      );
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save your step goal.');
    } finally {
      setSavingGoal(false);
    }
  };

  return (
    <StitchCard className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <StitchMedallion tone="primary" size="sm">
            <Flame className="w-4 h-4" />
          </StitchMedallion>
          <div>
            <h2 className="text-lg font-extrabold text-[var(--c-tertiary)]">Walking Streak</h2>
            <p className="text-[12px] font-semibold text-[var(--c-muted)]">
              A day counts at {goal.toLocaleString('en-US')} steps or any recorded walk
            </p>
          </div>
        </div>

        {editingGoal ? (
          <form onSubmit={(e) => void handleSaveGoal(e)} className="flex items-center gap-2">
            <label className="sr-only" htmlFor="daily-step-goal">
              Daily step goal
            </label>
            <input
              id="daily-step-goal"
              type="number"
              inputMode="numeric"
              min={MIN_DAILY_STEP_GOAL}
              max={MAX_DAILY_STEP_GOAL}
              step={500}
              value={goalDraft}
              onChange={(e) => setGoalDraft(e.target.value)}
              className="h-9 w-28 rounded-[11px] border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] px-3 text-sm font-bold tabular-numbers text-[var(--c-tertiary)]"
              autoFocus
            />
            <StitchButton type="submit" size="sm" disabled={savingGoal}>
              {savingGoal ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save'}
            </StitchButton>
            <StitchButton
              variant="ghost"
              size="sm"
              onClick={() => setEditingGoal(false)}
              disabled={savingGoal}
            >
              Cancel
            </StitchButton>
          </form>
        ) : (
          <StitchButton variant="outlined" size="sm" onClick={startEditingGoal}>
            <Pencil className="w-3.5 h-3.5" />
            <span>Daily goal</span>
          </StitchButton>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-[14px] bg-[var(--c-primary-soft)] border border-[var(--c-primary-btn)]/25 p-3">
          <span className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-primary-ink)]">
            Current
          </span>
          <p className="text-2xl font-extrabold tabular-numbers text-[var(--c-tertiary)] mt-0.5 flex items-center gap-1">
            <Flame
              className={cn(
                'w-5 h-5 text-[var(--c-primary-ink)]',
                streak.todayDone && 'fill-current'
              )}
            />
            {streak.currentStreak}
          </p>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            {streak.currentStreak === 1 ? 'day' : 'days'}
          </p>
        </div>
        <div className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3">
          <span className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
            Best
          </span>
          <p className="text-2xl font-extrabold tabular-numbers text-[var(--c-tertiary)] mt-0.5">
            {streak.bestStreak}
          </p>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">days, past year</p>
        </div>
        <div className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3">
          <span className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
            Today
          </span>
          <p className="text-2xl font-extrabold tabular-numbers text-[var(--c-tertiary)] mt-0.5">
            {formatSteps(streak.todaySteps)}
          </p>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">steps</p>
        </div>
      </div>

      <div className="space-y-1.5">
        <StitchProgressTrack
          value={todayPct}
          tone={streak.todayDone ? 'secondary' : 'primary'}
          label="Today's steps toward your daily goal"
        />
        <p className="text-[12px] font-semibold text-[var(--c-muted)]">
          {streak.todayDone
            ? 'Today counts toward your streak.'
            : streak.streakAtRisk
              ? `${Math.max(0, goal - (streak.todaySteps ?? 0)).toLocaleString('en-US')} more steps (or one walk) keeps your streak going.`
              : 'Reach your goal or log a walk today to start a new streak.'}
        </p>
      </div>

      {nextMilestone && (
        <p className="text-[12px] font-bold text-[var(--c-muted)] flex items-center gap-1.5">
          <Star className="w-3.5 h-3.5 text-[var(--c-primary-ink)] fill-current shrink-0" />
          <span>
            {nextMilestone.days - streak.currentStreak} more{' '}
            {nextMilestone.days - streak.currentStreak === 1 ? 'day' : 'days'} to a{' '}
            {nextMilestone.days}-day streak: Chesty earns {nextMilestone.stars} ★
          </span>
        </p>
      )}

      <div className="grid grid-cols-7 gap-1.5" aria-label="Last 7 days">
        {streak.last7Days.map((day) => (
          <div
            key={day.date}
            className={cn(
              'rounded-[12px] border py-2 flex flex-col items-center gap-1',
              day.done
                ? 'bg-[var(--c-primary-soft)] border-[var(--c-primary-btn)]/30'
                : 'bg-[var(--c-card-pure)] border-[var(--c-border)]'
            )}
            title={`${day.date}: ${formatSteps(day.steps)} steps${day.activityCount > 0 ? `, ${day.activityCount} workout` : ''}`}
          >
            <span className="text-[12px] font-extrabold uppercase text-[var(--c-muted)]">
              {shortDate(day.date, { weekday: 'narrow' })}
            </span>
            <Flame
              className={cn(
                'w-4 h-4',
                day.done
                  ? 'text-[var(--c-primary-ink)] fill-current'
                  : 'text-[var(--c-border-strong)]'
              )}
              aria-label={day.done ? 'Counted' : 'Not counted'}
            />
          </div>
        ))}
      </div>

      {!hasAnyData && (
        <p className="text-xs font-semibold text-[var(--c-muted)]">
          No step data yet. Import your Huawei export below or connect Huawei Health to sync daily.
        </p>
      )}

      {recentActivities.length > 0 && (
        <div className="space-y-2">
          <p className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
            Recent workouts
          </p>
          <ul className="space-y-1.5">
            {recentActivities.map((a) => (
              <li
                key={a.id}
                className="flex items-center justify-between gap-2 rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3 py-2"
              >
                <span className="flex items-center gap-2 text-xs font-extrabold text-[var(--c-tertiary)]">
                  <Footprints className="w-3.5 h-3.5 text-[var(--c-secondary-ink)]" />
                  {KIND_LABEL[a.kind]}
                </span>
                <span className="text-[12px] font-semibold tabular-numbers text-[var(--c-muted)]">
                  {activityLine(a)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </StitchCard>
  );
};
