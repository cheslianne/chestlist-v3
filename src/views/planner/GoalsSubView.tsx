import { FutureLetterCard } from './FutureLetterCard';
import React, { useMemo, useState } from 'react';
import {
  Compass,
  Target,
  Plus,
  CheckCircle2,
  Circle,
  Trash2,
  Sparkles,
  LayoutGrid,
  Table as TableIcon,
} from 'lucide-react';
import {
  StitchButton,
  StitchCard,
  StitchMedallion,
  StitchProgressTrack,
} from '../../components/ui';
import {
  COMPASS_DIMENSIONS,
  computeGoalProgress,
  LIFE_AREAS_ORDER,
} from '../../domain/goals';
import { MONTH_LABELS_SHORT } from '../../domain/habits';
import { LIFE_AREA_META } from '../../domain/planner';
import {
  createCompassItem,
  createLifeGoal,
  createLifeSubgoal,
  deleteCompassItem,
  deleteLifeGoal,
  deleteLifeSubgoal,
  saveVisionYear,
  toggleLifeSubgoal,
  updateLifeGoal,
  type CompassGoalsPayload,
} from '../../services/compass';
import type { CompassDimension, GoalStatus, LifeArea } from '../../types';
import { cn } from '../../lib/cn';

interface GoalsSubViewProps {
  year: number;
  onChangeYear: (year: number) => void;
  data: CompassGoalsPayload | null;
  onRefresh: () => Promise<void>;
  showToast?: (message: string) => void;
}

export const GoalsSubView: React.FC<GoalsSubViewProps> = ({
  year,
  onChangeYear,
  data,
  onRefresh,
  showToast,
}) => {
  // Word of the Year & Yearly Focus (render-synced by year revision)
  const visionSyncKey = data?.visionYear
    ? `${data.visionYear.year}:${data.visionYear.updatedAt}`
    : '';
  const [lastVisionKey, setLastVisionKey] = useState('');
  const [wordOfYear, setWordOfYear] = useState('');
  const [yearlyFocus, setYearlyFocus] = useState('');
  const [bigVision, setBigVision] = useState<string[]>([]);
  const [nonNegotiables, setNonNegotiables] = useState<string[]>([]);
  const [newVisionLine, setNewVisionLine] = useState('');
  const [savingVision, setSavingVision] = useState(false);

  if (data?.visionYear && visionSyncKey !== lastVisionKey) {
    setLastVisionKey(visionSyncKey);
    setWordOfYear(data.visionYear.wordOfYear);
    setYearlyFocus(data.visionYear.yearlyFocus);
    setBigVision(data.visionYear.bigVision);
    setNonNegotiables(data.visionYear.nonNegotiables);
  }

  // Goal creation & filter
  const [goalAreaFilter, setGoalAreaFilter] = useState<'all' | LifeArea>('all');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalArea, setGoalArea] = useState<LifeArea>('growth');
  const [goalMonth, setGoalMonth] = useState<string>(''); // '' = annual
  const [goalTargetDate, setGoalTargetDate] = useState('');
  const [addingGoal, setAddingGoal] = useState(false);
  const [subgoalDrafts, setSubgoalDrafts] = useState<Record<string, string>>({});

  // Life Compass state (Board vs Table view)
  const [compassLayout, setCompassLayout] = useState<'board' | 'table'>('board');
  const [compassArea, setCompassArea] = useState<LifeArea>('finances');
  const [compassDim, setCompassDim] = useState<CompassDimension>('ideal_vision');
  const [compassTitle, setCompassTitle] = useState('');
  const [compassDesc, setCompassDesc] = useState('');
  const [addingCompass, setAddingCompass] = useState(false);

  const filteredGoals = useMemo(() => {
    const list = data?.goals ?? [];
    if (goalAreaFilter === 'all') return list;
    return list.filter((g) => g.lifeArea === goalAreaFilter);
  }, [data?.goals, goalAreaFilter]);

  const handleSaveVision = async () => {
    setSavingVision(true);
    try {
      await saveVisionYear(year, {
        wordOfYear: wordOfYear.trim(),
        yearlyFocus: yearlyFocus.trim(),
        bigVision,
        nonNegotiables,
      });
      await onRefresh();
      showToast?.(`Word of ${year} saved!`);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save yearly focus.');
    } finally {
      setSavingVision(false);
    }
  };

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = goalTitle.trim();
    if (!t || addingGoal) return;
    setAddingGoal(true);
    try {
      await createLifeGoal({
        title: t,
        lifeArea: goalArea,
        year,
        month: goalMonth ? Number(goalMonth) : null,
        targetDate: goalTargetDate || null,
      });
      setGoalTitle('');
      setGoalTargetDate('');
      await onRefresh();
      showToast?.('Goal added!');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not add goal.');
    } finally {
      setAddingGoal(false);
    }
  };

  const handleAddSubgoal = async (goalId: string) => {
    const text = (subgoalDrafts[goalId] || '').trim();
    if (!text) return;
    try {
      await createLifeSubgoal(goalId, text);
      setSubgoalDrafts((prev) => ({ ...prev, [goalId]: '' }));
      await onRefresh();
    } catch {
      showToast?.('Could not add sub-goal.');
    }
  };

  const handleAddCompass = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = compassTitle.trim();
    if (!t || addingCompass) return;
    setAddingCompass(true);
    try {
      await createCompassItem({
        lifeArea: compassArea,
        dimension: compassDim,
        title: t,
        description: compassDesc.trim(),
      });
      setCompassTitle('');
      setCompassDesc('');
      await onRefresh();
      showToast?.('Added to your Life Compass.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not add compass item.');
    } finally {
      setAddingCompass(false);
    }
  };

  const donut = data?.yearDonut ?? {
    total: 0,
    achieved: 0,
    inProgress: 0,
    notStarted: 0,
    achievedPct: 0,
    inProgressPct: 0,
    notStartedPct: 0,
  };

  // Multi-segment SVG donut calculations
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const achievedLen = (donut.achievedPct / 100) * circumference;
  const inProgressLen = (donut.inProgressPct / 100) * circumference;

  return (
    <div className="space-y-6">
      <FutureLetterCard year={year} showToast={showToast} />

      {/* Year Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-[var(--c-tertiary)]">
            {year} Goals, Word of the Year &amp; Life Compass
          </h2>
          <p className="text-xs font-semibold text-[var(--c-muted)]">
            Align your 6 Areas of Life with calm, actionable milestones.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeYear(year - 1)}
            className="px-2.5 py-1.5 rounded-[10px] bg-[var(--c-card)] border border-[var(--c-border)] text-xs font-extrabold cursor-pointer hover:bg-[var(--c-soft)]"
          >
            ←
          </button>
          <span className="text-sm font-extrabold tabular-numbers text-[var(--c-tertiary)] px-1">
            {year}
          </span>
          <button
            type="button"
            onClick={() => onChangeYear(year + 1)}
            className="px-2.5 py-1.5 rounded-[10px] bg-[var(--c-card)] border border-[var(--c-border)] text-xs font-extrabold cursor-pointer hover:bg-[var(--c-soft)]"
          >
            →
          </button>
        </div>
      </div>

      {/* Row 1: Word of the Year & Yearly Focus + Year-at-a-Glance Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <StitchCard tone="primarySoft" className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <StitchMedallion tone="primary" size="sm">
                <Sparkles className="w-4 h-4" />
              </StitchMedallion>
              <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
                Word of {year} &amp; Yearly Focus
              </h3>
            </div>
            <StitchButton size="sm" disabled={savingVision} onClick={() => void handleSaveVision()}>
              {savingVision ? 'Saving...' : 'Save Focus'}
            </StitchButton>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <label className="sm:col-span-4 space-y-1">
              <span className="text-[11px] font-extrabold text-[var(--c-muted)]">
                Word of the Year
              </span>
              <input
                type="text"
                value={wordOfYear}
                onChange={(e) => setWordOfYear(e.target.value)}
                placeholder="e.g., Steadiness"
                maxLength={80}
                className="w-full chest-input px-3 py-2 text-sm font-extrabold"
              />
            </label>
            <label className="sm:col-span-8 space-y-1">
              <span className="text-[11px] font-extrabold text-[var(--c-muted)]">
                Guiding Yearly Focus
              </span>
              <textarea
                rows={2}
                value={yearlyFocus}
                onChange={(e) => setYearlyFocus(e.target.value)}
                placeholder="One calm sentence to guide your decisions this year"
                maxLength={260}
                className="w-full chest-input px-3 py-2 text-xs leading-relaxed resize-none"
              />
            </label>
          </div>

          {/* Quick Big Vision bullets */}
          <div className="space-y-2">
            <div className="flex gap-2 min-w-0">
              <input
                type="text"
                value={newVisionLine}
                onChange={(e) => setNewVisionLine(e.target.value)}
                placeholder="Add a big vision intention..."
                className="flex-1 min-w-0 chest-input px-3 py-1.5 text-xs"
              />
              <StitchButton
                size="sm"
                variant="secondary"
                onClick={() => {
                  const t = newVisionLine.trim();
                  if (!t) return;
                  setBigVision((prev) => [...prev, t]);
                  setNewVisionLine('');
                }}
                className="shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </StitchButton>
            </div>
            {bigVision.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {bigVision.map((v, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--c-card-pure)] border border-[var(--c-border)] text-xs font-bold text-[var(--c-tertiary)]"
                  >
                    <span>✦ {v}</span>
                    <button
                      type="button"
                      onClick={() => setBigVision((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove vision item"
                      className="text-[var(--c-muted)] hover:text-[var(--c-alert)] cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </StitchCard>

        {/* Year-at-a-Glance Goal Donut */}
        <StitchCard className="lg:col-span-5 flex flex-col justify-center gap-5">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-[var(--c-secondary)]" />
            <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
              Year at a Glance ({donut.total} goals)
            </h3>
          </div>

          <div className="flex items-center gap-5">
            <div className="relative w-28 h-28 shrink-0">
              <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-hidden="true">
                <circle cx="50" cy="50" r={radius} fill="none" stroke="var(--c-soft)" strokeWidth="11" />
                {achievedLen > 0 && (
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    stroke="var(--c-secondary)"
                    strokeWidth="11"
                    strokeDasharray={`${achievedLen} ${circumference}`}
                    strokeDashoffset={0}
                  />
                )}
                {inProgressLen > 0 && (
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    stroke="var(--c-primary)"
                    strokeWidth="11"
                    strokeDasharray={`${inProgressLen} ${circumference}`}
                    strokeDashoffset={-achievedLen}
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-lg font-extrabold tabular-numbers text-[var(--c-tertiary)]">
                  {donut.achievedPct}%
                </span>
                <span className="text-[9px] font-bold uppercase text-[var(--c-muted)]">
                  Achieved
                </span>
              </div>
            </div>

            <div className="space-y-2 flex-1 text-xs">
              <div className="flex items-center justify-between font-bold">
                <span className="flex items-center gap-1.5 text-[var(--c-tertiary)]">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--c-secondary)]" />
                  Achieved
                </span>
                <span className="tabular-numbers">{donut.achieved}</span>
              </div>
              <div className="flex items-center justify-between font-bold">
                <span className="flex items-center gap-1.5 text-[var(--c-tertiary)]">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--c-primary)]" />
                  In Progress
                </span>
                <span className="tabular-numbers">{donut.inProgress}</span>
              </div>
              <div className="flex items-center justify-between font-bold">
                <span className="flex items-center gap-1.5 text-[var(--c-tertiary)]">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--c-soft)] border border-[var(--c-border-strong)]" />
                  Not Started
                </span>
                <span className="tabular-numbers">{donut.notStarted}</span>
              </div>
            </div>
          </div>
        </StitchCard>
      </div>

      {/* Row 2: 6 Areas of Life Progress Bars */}
      <StitchCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
            6 Areas of Life Progress
          </h3>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setGoalAreaFilter('all')}
              className={cn(
                'px-2.5 py-1 rounded-full text-[11px] font-extrabold border cursor-pointer',
                goalAreaFilter === 'all'
                  ? 'bg-[var(--c-primary-btn)] text-white border-transparent'
                  : 'bg-[var(--c-card-pure)] text-[var(--c-muted)] border-[var(--c-border)]'
              )}
            >
              All Areas
            </button>
            {LIFE_AREAS_ORDER.map((area) => (
              <button
                key={area}
                type="button"
                onClick={() => setGoalAreaFilter(area)}
                className={cn(
                  'px-2.5 py-1 rounded-full text-[11px] font-extrabold border cursor-pointer',
                  goalAreaFilter === area
                    ? 'bg-[var(--c-primary-btn)] text-white border-transparent'
                    : 'bg-[var(--c-card-pure)] text-[var(--c-muted)] border-[var(--c-border)]'
                )}
              >
                {LIFE_AREA_META[area].label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {(data?.sixAreaSummary ?? []).map((area) => (
            <div
              key={area.lifeArea}
              className="rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between text-xs font-extrabold">
                <span className="flex items-center gap-2 text-[var(--c-tertiary)]">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: area.color }}
                  />
                  {area.label}
                </span>
                <span className="tabular-numbers text-[var(--c-secondary)]">
                  {area.progressPct}%
                </span>
              </div>
              <StitchProgressTrack
                value={area.progressPct}
                tone="secondary"
                label={`${area.label} goal progress`}
              />
              <p className="text-[11px] font-semibold text-[var(--c-muted)] tabular-numbers">
                {area.achievedGoals}/{area.totalGoals} goals achieved
              </p>
            </div>
          ))}
        </div>
      </StitchCard>

      {/* Row 3: Goal & Sub-Goal Tracker */}
      <StitchCard className="space-y-4">
        <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
          Goals &amp; Sub-Goals
        </h3>

        <form onSubmit={handleAddGoal} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            value={goalTitle}
            onChange={(e) => setGoalTitle(e.target.value)}
            placeholder="Add a monthly or yearly goal..."
            aria-label="New goal title"
            className="sm:col-span-5 chest-input px-3.5 py-2 text-xs"
          />
          <select
            value={goalArea}
            onChange={(e) => setGoalArea(e.target.value as LifeArea)}
            aria-label="Goal life area"
            className="sm:col-span-2 chest-input px-2.5 py-2 text-xs"
          >
            {LIFE_AREAS_ORDER.map((area) => (
              <option key={area} value={area}>
                {LIFE_AREA_META[area].label}
              </option>
            ))}
          </select>
          <select
            value={goalMonth}
            onChange={(e) => setGoalMonth(e.target.value)}
            aria-label="Goal timeframe"
            className="sm:col-span-2 chest-input px-2.5 py-2 text-xs"
          >
            <option value="">Yearly ({year})</option>
            {MONTH_LABELS_SHORT.map((m, idx) => (
              <option key={m} value={idx + 1}>
                {m} {year}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={goalTargetDate}
            onChange={(e) => setGoalTargetDate(e.target.value)}
            aria-label="Goal target date"
            className="sm:col-span-2 chest-input px-2 py-2 text-xs"
          />
          <StitchButton type="submit" size="sm" disabled={addingGoal || !goalTitle.trim()} className="sm:col-span-1 px-2" aria-label="Add goal">
            <Plus className="w-4 h-4" />
          </StitchButton>
        </form>

        {filteredGoals.length === 0 ? (
          <p className="text-xs font-semibold text-[var(--c-muted)] py-4 text-center">
            No goals in this view yet — add your first goal above and break it into calm sub-goals.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredGoals.map((goal) => {
              const prog = computeGoalProgress(goal, goal.subgoals);
              const areaMeta = LIFE_AREA_META[goal.lifeArea];
              return (
                <div
                  key={goal.id}
                  className="rounded-[18px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full text-white"
                          style={{ backgroundColor: areaMeta.color }}
                        >
                          {areaMeta.label}
                        </span>
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[var(--c-soft)] text-[var(--c-muted)]">
                          {goal.month ? `${MONTH_LABELS_SHORT[goal.month - 1]} ${goal.year}` : `Annual ${goal.year}`}
                        </span>
                      </div>
                      <h4 className="text-sm font-extrabold text-[var(--c-tertiary)]">
                        {goal.title}
                      </h4>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <select
                        value={goal.status}
                        aria-label={`Status for ${goal.title}`}
                        onChange={(e) =>
                          void updateLifeGoal(goal.id, {
                            status: e.target.value as GoalStatus,
                          }).then(onRefresh)
                        }
                        className="chest-input px-2 py-1 text-[10px] font-extrabold"
                      >
                        <option value="not_started">Not Started</option>
                        <option value="in_progress">In Progress</option>
                        <option value="achieved">Achieved</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void deleteLifeGoal(goal.id).then(onRefresh)}
                        aria-label={`Delete ${goal.title}`}
                        className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-alert)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-extrabold tabular-numbers">
                      <span className="text-[var(--c-muted)]">
                        {goal.subgoals.length > 0
                          ? `${prog.doneCount}/${prog.totalCount} sub-goals`
                          : 'Overall status'}
                      </span>
                      <span className="text-[var(--c-secondary)]">{prog.percentage}%</span>
                    </div>
                    <StitchProgressTrack
                      value={prog.percentage}
                      tone={prog.percentage === 100 ? 'secondary' : 'primary'}
                      label={`${goal.title} progress`}
                    />
                  </div>

                  {/* Sub-goals list */}
                  <ul className="space-y-1.5">
                    {goal.subgoals.map((sub) => (
                      <li
                        key={sub.id}
                        className="flex items-center justify-between gap-2 text-xs bg-[var(--c-card)] rounded-[10px] px-2.5 py-1.5 border border-[var(--c-border)]"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            void toggleLifeSubgoal(sub.id, !sub.completed).then(onRefresh)
                          }
                          className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                        >
                          {sub.completed ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--c-secondary)] shrink-0" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 text-[var(--c-muted)] shrink-0" />
                          )}
                          <span
                            className={cn(
                              'font-bold truncate',
                              sub.completed
                                ? 'line-through text-[var(--c-muted)]'
                                : 'text-[var(--c-tertiary)]'
                            )}
                          >
                            {sub.title}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteLifeSubgoal(sub.id).then(onRefresh)}
                          aria-label={`Remove sub-goal ${sub.title}`}
                          className="text-[var(--c-muted)] hover:text-[var(--c-alert)] cursor-pointer"
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>

                  {/* Add sub-goal inline */}
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={subgoalDrafts[goal.id] ?? ''}
                      onChange={(e) =>
                        setSubgoalDrafts((prev) => ({ ...prev, [goal.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleAddSubgoal(goal.id);
                        }
                      }}
                      placeholder="Add a sub-goal step..."
                      className="flex-1 chest-input px-2.5 py-1.5 text-xs"
                    />
                    <StitchButton
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleAddSubgoal(goal.id)}
                      aria-label={`Add sub-goal to ${goal.title}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </StitchButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </StitchCard>

      {/* Row 4: 6 Areas of Life Compass (Board & Table Views) */}
      <StitchCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <StitchMedallion tone="secondary" size="sm">
              <Compass className="w-4 h-4" />
            </StitchMedallion>
            <div>
              <h3 className="text-base font-extrabold text-[var(--c-tertiary)]">
                6 Areas of Life Compass
              </h3>
              <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                Map Current Reality, Ideal Vision, Non-Negotiables, Challenges &amp; Opportunities
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1 rounded-[11px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-1">
            <button
              type="button"
              onClick={() => setCompassLayout('board')}
              className={cn(
                'px-2.5 py-1 rounded-[8px] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer',
                compassLayout === 'board'
                  ? 'bg-[var(--c-primary-btn)] text-white'
                  : 'text-[var(--c-muted)]'
              )}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => setCompassLayout('table')}
              className={cn(
                'px-2.5 py-1 rounded-[8px] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer',
                compassLayout === 'table'
                  ? 'bg-[var(--c-primary-btn)] text-white'
                  : 'text-[var(--c-muted)]'
              )}
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span>Table</span>
            </button>
          </div>
        </div>

        {/* Add Compass Item Form */}
        <form onSubmit={handleAddCompass} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <select
            value={compassArea}
            onChange={(e) => setCompassArea(e.target.value as LifeArea)}
            aria-label="Compass life area"
            className="sm:col-span-2 chest-input px-2.5 py-2 text-xs"
          >
            {LIFE_AREAS_ORDER.map((area) => (
              <option key={area} value={area}>
                {LIFE_AREA_META[area].label}
              </option>
            ))}
          </select>
          <select
            value={compassDim}
            onChange={(e) => setCompassDim(e.target.value as CompassDimension)}
            aria-label="Compass dimension"
            className="sm:col-span-3 chest-input px-2.5 py-2 text-xs"
          >
            {COMPASS_DIMENSIONS.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={compassTitle}
            onChange={(e) => setCompassTitle(e.target.value)}
            placeholder="Compass reflection title..."
            aria-label="Compass item title"
            className="sm:col-span-3 chest-input px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={compassDesc}
            onChange={(e) => setCompassDesc(e.target.value)}
            placeholder="Short detail (optional)"
            aria-label="Compass item description"
            className="sm:col-span-3 chest-input px-3 py-2 text-xs"
          />
          <StitchButton
            type="submit"
            size="sm"
            disabled={addingCompass || !compassTitle.trim()}
            aria-label="Add to Life Compass"
            className="sm:col-span-1 px-2"
          >
            <Plus className="w-4 h-4" />
          </StitchButton>
        </form>

        {compassLayout === 'board' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {LIFE_AREAS_ORDER.map((area) => {
              const items = (data?.compassItems ?? []).filter((c) => c.lifeArea === area);
              const meta = LIFE_AREA_META[area];
              return (
                <div
                  key={area}
                  className="rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full text-white"
                      style={{ backgroundColor: meta.color }}
                    >
                      {meta.label}
                    </span>
                    <span className="text-[11px] font-bold text-[var(--c-muted)] tabular-numbers">
                      {items.length}
                    </span>
                  </div>
                  {items.length === 0 ? (
                    <p className="text-[11px] font-semibold text-[var(--c-muted)] italic">
                      Add a reflection card for {meta.label}.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {items.map((item) => {
                        const dimLabel =
                          COMPASS_DIMENSIONS.find((d) => d.key === item.dimension)?.label ??
                          item.dimension;
                        return (
                          <div
                            key={item.id}
                            className="rounded-[12px] bg-[var(--c-card)] border border-[var(--c-border)] p-2.5 space-y-1"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-[9px] font-extrabold uppercase tracking-wider text-[var(--c-primary)]">
                                {dimLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => void deleteCompassItem(item.id).then(onRefresh)}
                                aria-label={`Delete compass item ${item.title}`}
                                className="text-[var(--c-muted)] hover:text-[var(--c-alert)] cursor-pointer text-xs leading-none"
                              >
                                ×
                              </button>
                            </div>
                            <p className="text-xs font-extrabold text-[var(--c-tertiary)]">
                              {item.title}
                            </p>
                            {item.description && (
                              <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                                {item.description}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--c-border-strong)] text-[11px] font-extrabold text-[var(--c-muted)]">
                  <th className="py-2 pr-3">Area</th>
                  <th className="py-2 pr-3">Dimension</th>
                  <th className="py-2 pr-3">Reflection</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {(data?.compassItems ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-[var(--c-muted)] font-semibold">
                      No Life Compass entries yet.
                    </td>
                  </tr>
                ) : (
                  (data?.compassItems ?? []).map((item) => (
                    <tr key={item.id} className="border-b border-[var(--c-border)]">
                      <td className="py-2.5 pr-3 font-extrabold text-[var(--c-tertiary)]">
                        {LIFE_AREA_META[item.lifeArea].label}
                      </td>
                      <td className="py-2.5 pr-3 font-bold text-[var(--c-primary)]">
                        {COMPASS_DIMENSIONS.find((d) => d.key === item.dimension)?.label}
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-extrabold text-[var(--c-tertiary)]">{item.title}</p>
                        {item.description && (
                          <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                            {item.description}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void deleteCompassItem(item.id).then(onRefresh)}
                          aria-label={`Delete ${item.title}`}
                          className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-alert)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </StitchCard>
    </div>
  );
};
