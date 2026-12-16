import React, { useEffect, useRef, useState } from 'react';
import { Bell, Check, Droplets, Minus, Plus, Send, Sparkles, Target, Wallet } from 'lucide-react';

import { StitchButton } from './ui';
import { cn } from '../lib/cn';
import * as api from '../api';
import { getManilaDateString } from '@chestlist/domain/dates';
import { LIFE_AREAS_ORDER } from '@chestlist/domain/goals';
import { LIFE_AREA_META } from '@chestlist/domain/planner';
import {
  HABIT_SUGGESTIONS,
  planningYear,
  sameTitle,
  FIRST_USE_STEPS,
  MAX_WATER_GOAL,
  MIN_WATER_GOAL,
  cleanDisplayName,
  describeReminderSettings,
  parsePesoInput,
  type FirstUseStep,
} from '@chestlist/domain/firstUse';
import { formatPeso } from '@chestlist/domain/reminders';
import { saveDailyPlan } from '../services/planner';
import { createLifeGoal, fetchCompassAndGoals, saveVisionYear } from '../services/compass';
import { createHabit, deleteHabit, fetchMonthlyHabits } from '../services/habits';
import { FutureLetterCard } from '../views/planner/FutureLetterCard';
import type { LifeArea, LifeGoal } from '@chestlist/domain/types';
import {
  fetchReminders,
  isThisDeviceOn,
  pushSupport,
  sendTestReminder,
  turnOnThisDevice,
  type RemindersInfo,
} from '../services/reminders';

interface FirstUseSetupProps {
  isOpen: boolean;
  userName: string;
  onNameSaved: (name: string) => void;
  /** Called after setup is finished or skipped. */
  onFinished: () => void;
  showToast?: (message: string) => void;
}

function stepTitle(step: FirstUseStep, year: number): string {
  switch (step) {
    case 'name':
      return 'Welcome to Chestlist';
    case 'budget':
      return 'Your weekly budget';
    case 'water':
      return 'Your water goal';
    case 'word':
      return `Your word for ${year}`;
    case 'goals':
      return `Goals for ${year}`;
    case 'habits':
      return 'Daily habits';
    case 'letter':
      return 'A letter to future you';
    case 'reminders':
      return 'Reminders on this phone';
    case 'done':
      return "You're all set";
  }
}

interface SetupHabit {
  id: string;
  title: string;
  /** Added during this setup, so it can be taken back here. */
  fromSetup: boolean;
}

function habitSummary(habits: SetupHabit[]): string {
  const added = habits.filter((h) => h.fromSetup).map((h) => h.title);
  const before = habits.length - added.length;
  const parts: string[] = [];
  if (before > 0) parts.push(`You already track ${before} ${before === 1 ? 'habit' : 'habits'}.`);
  if (added.length > 0) parts.push(`Added now: ${added.join(', ')}.`);
  return parts.join(' ');
}

/** First-use setup (ADR-040): name, weekly budget, water goal and reminders, in a minute. */
export const FirstUseSetup: React.FC<FirstUseSetupProps> = ({ isOpen, ...rest }) => {
  if (!isOpen) return null;
  return <SetupDialog {...rest} />;
};

const SetupDialog: React.FC<Omit<FirstUseSetupProps, 'isOpen'>> = ({
  userName,
  onNameSaved,
  onFinished,
  showToast,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const step = FIRST_USE_STEPS[stepIndex];
  const [name, setName] = useState(userName);
  const [budgetText, setBudgetText] = useState('');
  const [savedBudget, setSavedBudget] = useState(0);
  const [waterGoal, setWaterGoal] = useState(8);
  const [reminders, setReminders] = useState<RemindersInfo | null>(null);
  const [deviceOn, setDeviceOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const support = pushSupport();
  const [planYear] = useState(() => planningYear(getManilaDateString()));
  const [word, setWord] = useState('');
  const [focus, setFocus] = useState('');
  const [savedVision, setSavedVision] = useState({ word: '', focus: '' });
  const [goals, setGoals] = useState<LifeGoal[]>([]);
  const [goalDraft, setGoalDraft] = useState('');
  const [goalArea, setGoalArea] = useState<LifeArea>('growth');
  const [habits, setHabits] = useState<SetupHabit[]>([]);
  const [habitDraft, setHabitDraft] = useState('');
  const [yearDataError, setYearDataError] = useState(false);

  useEffect(() => {
    let ignore = false;
    api
      .getFirstUseInfo()
      .then((info) => {
        if (ignore) return;
        setWaterGoal(info.waterGoalCups);
        setSavedBudget(info.weeklyBudgetCentavos);
        if (info.weeklyBudgetCentavos > 0) {
          setBudgetText(String(info.weeklyBudgetCentavos / 100));
        }
      })
      .catch(() => {
        // Keep the defaults; every step still works.
      });
    fetchCompassAndGoals(planYear)
      .then((data) => {
        if (ignore) return;
        setGoals(data.goals);
        setWord(data.visionYear.wordOfYear);
        setFocus(data.visionYear.yearlyFocus);
        setSavedVision({ word: data.visionYear.wordOfYear, focus: data.visionYear.yearlyFocus });
      })
      .catch(() => !ignore && setYearDataError(true));
    const today = getManilaDateString();
    fetchMonthlyHabits(Number(today.slice(0, 4)), Number(today.slice(5, 7)))
      .then((data) => {
        if (ignore) return;
        setHabits(
          data.habits
            .filter((h) => !h.isArchived)
            .map((h) => ({ id: h.id, title: h.title, fromSetup: false }))
        );
      })
      .catch(() => !ignore && setYearDataError(true));
    Promise.all([fetchReminders(), isThisDeviceOn().catch(() => false)])
      .then(([r, on]) => {
        if (ignore) return;
        setReminders(r);
        setDeviceOn(on);
      })
      .catch(() => {
        // The reminders step shows its own message when this is missing.
      });
    return () => {
      ignore = true;
    };
  }, [planYear]);

  const addGoal = async (): Promise<boolean> => {
    const title = goalDraft.replace(/\s+/g, ' ').trim();
    if (!title) return true;
    if (goals.some((g) => sameTitle(g.title, title))) {
      setGoalDraft('');
      return true;
    }
    const goal = await createLifeGoal({
      title,
      lifeArea: goalArea,
      year: planYear,
      month: null,
      targetDate: null,
    });
    setGoals((list) => [...list, goal]);
    setGoalDraft('');
    return true;
  };

  const addHabit = async (title: string, lifeArea: LifeArea) => {
    const clean = title.replace(/\s+/g, ' ').trim();
    if (!clean || habits.some((h) => sameTitle(h.title, clean))) return;
    const habit = await createHabit({ title: clean, cadence: 'daily', lifeArea });
    setHabits((list) => [...list, { id: habit.id, title: habit.title, fromSetup: true }]);
  };

  const runAction = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not save. Please try again.',
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleSuggestion = (title: string, lifeArea: LifeArea) => {
    const existing = habits.find((h) => sameTitle(h.title, title));
    if (existing && !existing.fromSetup) return;
    void runAction(async () => {
      if (existing) {
        await deleteHabit(existing.id);
        setHabits((list) => list.filter((h) => h.id !== existing.id));
      } else {
        await addHabit(title, lifeArea);
      }
    });
  };

  useEffect(() => {
    headingRef.current?.focus();
  }, [stepIndex]);

  const goTo = (index: number) => {
    setMessage(null);
    setStepIndex(Math.max(0, Math.min(FIRST_USE_STEPS.length - 1, index)));
  };

  const finish = async (skipped: boolean) => {
    setBusy(true);
    try {
      await api.completeFirstUseSetup();
      if (skipped) showToast?.('Setup skipped. You can open it again from the menu.');
      onFinished();
    } catch {
      setMessage({ kind: 'error', text: 'Could not save. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  const saveStep = async (): Promise<boolean> => {
    if (step === 'name') {
      const cleaned = cleanDisplayName(name);
      if (!cleaned) {
        setMessage({ kind: 'error', text: 'Please type the name Chestlist should call you.' });
        return false;
      }
      if (cleaned !== userName) {
        const saved = await api.saveDisplayName(cleaned);
        onNameSaved(saved);
      }
      setName(cleaned);
      return true;
    }
    if (step === 'budget') {
      if (budgetText.trim() === '') return true;
      const centavos = parsePesoInput(budgetText);
      if (centavos === null) {
        setMessage({ kind: 'error', text: 'Type an amount in pesos, like 1500.' });
        return false;
      }
      if (centavos !== savedBudget) {
        const saved = await api.setWeeklyBudget(centavos);
        setSavedBudget(saved);
      }
      return true;
    }
    if (step === 'word') {
      const nextWord = word.trim();
      const nextFocus = focus.trim();
      if (nextWord !== savedVision.word || nextFocus !== savedVision.focus) {
        await saveVisionYear(planYear, { wordOfYear: nextWord, yearlyFocus: nextFocus });
        setSavedVision({ word: nextWord, focus: nextFocus });
      }
      return true;
    }
    if (step === 'goals') return addGoal();
    if (step === 'habits') {
      if (habitDraft.trim()) {
        await addHabit(habitDraft, 'growth');
        setHabitDraft('');
      }
      return true;
    }
    if (step === 'water') {
      const goal = await api.setWaterGoal(waterGoal);
      await saveDailyPlan(getManilaDateString(), { hydrationTarget: goal });
      return true;
    }
    return true;
  };

  const next = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (step === 'done') {
      await finish(false);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      if (await saveStep()) goTo(stepIndex + 1);
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not save. Please try again.',
      });
    } finally {
      setBusy(false);
    }
  };

  const turnOn = async () => {
    if (!reminders?.publicKey) {
      setMessage({ kind: 'error', text: 'Reminders are not ready yet. Try again later.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await turnOnThisDevice(reminders.publicKey);
      setDeviceOn(true);
      setMessage({ kind: 'ok', text: 'Reminders are on for this phone.' });
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not turn reminders on.',
      });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await sendTestReminder();
      setMessage(
        r.delivered > 0
          ? { kind: 'ok', text: 'Test sent. It should appear in a few seconds.' }
          : { kind: 'error', text: 'No phone received it. Check that notifications are allowed.' }
      );
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not send a test.',
      });
    } finally {
      setBusy(false);
    }
  };

  const reminderLines = reminders ? describeReminderSettings(reminders.settings) : [];
  const budgetCentavos = parsePesoInput(budgetText);
  const isLast = step === 'done';

  return (
    <div className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-title"
        aria-describedby="setup-progress"
        className="w-full sm:max-w-md max-h-[94vh] bg-[var(--c-card-pure)] rounded-t-[24px] sm:rounded-[24px] border border-[var(--c-border-strong)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-5 pt-4 flex items-center justify-between gap-3">
          <p id="setup-progress" className="text-[12px] font-bold text-[var(--c-muted)]">
            Step {stepIndex + 1} of {FIRST_USE_STEPS.length}
          </p>
          {!isLast && (
            <button
              type="button"
              onClick={() => void finish(true)}
              disabled={busy}
              className="min-h-10 px-2 text-xs font-bold text-[var(--c-muted)] hover:text-[var(--c-tertiary)] underline-offset-2 hover:underline cursor-pointer disabled:opacity-50"
            >
              Skip setup
            </button>
          )}
        </div>
        <div className="px-5 pt-1 flex gap-1.5" aria-hidden="true">
          {FIRST_USE_STEPS.map((s, i) => (
            <span
              key={s}
              className={cn(
                'h-1.5 flex-1 rounded-full',
                i <= stepIndex ? 'bg-[var(--c-primary-btn)]' : 'bg-[var(--c-border)]'
              )}
            />
          ))}
        </div>

        <form onSubmit={next} className="flex flex-col min-h-0">
          <div className="p-5 overflow-y-auto space-y-4">
            <h2
              id="setup-title"
              ref={headingRef}
              tabIndex={-1}
              className="text-xl font-extrabold text-[var(--c-tertiary)] outline-none"
            >
              {stepTitle(step, planYear)}
            </h2>

            {step === 'name' && (
              <>
                <p className="text-sm font-medium text-[var(--c-muted)]">
                  Let&apos;s set up the basics. It takes about a minute, and you can change
                  everything later.
                </p>
                <label htmlFor="setup-name" className="block space-y-1.5">
                  <span className="text-sm font-bold text-[var(--c-tertiary)]">
                    What should Chestlist call you?
                  </span>
                  <input
                    id="setup-name"
                    name="nickname"
                    type="text"
                    autoComplete="nickname"
                    maxLength={40}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setMessage(null);
                    }}
                    className="chest-input w-full px-3 py-2.5 text-base"
                  />
                </label>
              </>
            )}

            {step === 'budget' && (
              <>
                <p className="text-sm font-medium text-[var(--c-muted)]">
                  How much can you spend in a week on food, transport and other daily things?
                  Chestlist shows how much is left as you log expenses.
                </p>
                <label htmlFor="setup-budget" className="block space-y-1.5">
                  <span className="text-sm font-bold text-[var(--c-tertiary)] flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-[var(--c-primary-ink)]" aria-hidden="true" />
                    Weekly budget
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold text-[var(--c-muted)]" aria-hidden="true">
                      ₱
                    </span>
                    <input
                      id="setup-budget"
                      name="weekly-budget"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="1500"
                      value={budgetText}
                      onChange={(e) => {
                        setBudgetText(e.target.value);
                        setMessage(null);
                      }}
                      aria-describedby="setup-budget-hint"
                      className="chest-input w-full px-3 py-2.5 text-base"
                    />
                  </div>
                </label>
                <p id="setup-budget-hint" className="text-xs font-semibold text-[var(--c-muted)]">
                  {budgetCentavos
                    ? `About ${formatPeso(Math.round(budgetCentavos / 7))} a day.`
                    : 'Leave it empty to set it later in Finances.'}
                </p>
              </>
            )}

            {step === 'water' && (
              <>
                <p className="text-sm font-medium text-[var(--c-muted)]">
                  How many glasses of water do you want to drink each day? Water reminders use this
                  to know if you are on track.
                </p>
                <div
                  role="group"
                  aria-labelledby="setup-water-label"
                  className="flex items-center justify-center gap-4 py-2"
                >
                  <span id="setup-water-label" className="sr-only">
                    Glasses of water a day
                  </span>
                  <button
                    type="button"
                    onClick={() => setWaterGoal((g) => Math.max(MIN_WATER_GOAL, g - 1))}
                    disabled={waterGoal <= MIN_WATER_GOAL}
                    aria-label="One glass less"
                    className="w-12 h-12 rounded-full grid place-items-center border border-[var(--c-border-strong)] text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer disabled:opacity-40"
                  >
                    <Minus className="w-5 h-5" aria-hidden="true" />
                  </button>
                  <p className="text-center min-w-24" aria-live="polite">
                    <span className="flex items-center justify-center gap-1.5 text-3xl font-extrabold text-[var(--c-tertiary)]">
                      <Droplets className="w-6 h-6 text-[var(--c-primary-ink)]" aria-hidden="true" />
                      {waterGoal}
                    </span>
                    <span className="text-xs font-bold text-[var(--c-muted)]">
                      {waterGoal === 1 ? 'glass a day' : 'glasses a day'}
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={() => setWaterGoal((g) => Math.min(MAX_WATER_GOAL, g + 1))}
                    disabled={waterGoal >= MAX_WATER_GOAL}
                    aria-label="One glass more"
                    className="w-12 h-12 rounded-full grid place-items-center border border-[var(--c-border-strong)] text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
              </>
            )}

            {yearDataError && ['word', 'goals', 'habits'].includes(step) && (
              <p role="alert" className="text-xs font-bold text-[var(--c-alert)]">
                Some of what you already have could not load. You can still add new ones.
              </p>
            )}

            {step === 'word' && (
              <>
                <p className="text-sm font-medium text-[var(--c-muted)]">
                  One word to come back to all year, like Steadiness, Brave or Bloom.
                </p>
                <label htmlFor="setup-word" className="block space-y-1.5">
                  <span className="text-sm font-bold text-[var(--c-tertiary)]">
                    Word of {planYear}
                  </span>
                  <input
                    id="setup-word"
                    name="word-of-year"
                    type="text"
                    autoComplete="off"
                    maxLength={80}
                    value={word}
                    onChange={(e) => setWord(e.target.value)}
                    className="chest-input w-full px-3 py-2.5 text-base"
                  />
                </label>
                <label htmlFor="setup-focus" className="block space-y-1.5">
                  <span className="text-sm font-bold text-[var(--c-tertiary)]">
                    In one sentence, what is {planYear} about? (optional)
                  </span>
                  <textarea
                    id="setup-focus"
                    name="yearly-focus"
                    rows={2}
                    maxLength={260}
                    value={focus}
                    onChange={(e) => setFocus(e.target.value)}
                    className="chest-input w-full px-3 py-2.5 text-base resize-none"
                  />
                </label>
              </>
            )}

            {step === 'goals' && (
              <>
                <p className="text-sm font-medium text-[var(--c-muted)]">
                  Add a few big goals for {planYear}. You can break them into smaller steps later in
                  Planner → Goals.
                </p>
                {goals.length > 0 && (
                  <ul className="rounded-[16px] bg-[var(--c-soft)] p-4 space-y-1.5">
                    {goals.map((g) => (
                      <li
                        key={g.id}
                        className="text-sm font-semibold text-[var(--c-tertiary)] flex gap-2 min-w-0"
                      >
                        <Target
                          className="w-4 h-4 mt-0.5 shrink-0 text-[var(--c-primary-ink)]"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{g.title}</span>
                        <span className="ml-auto shrink-0 text-[12px] font-bold text-[var(--c-muted)]">
                          {LIFE_AREA_META[g.lifeArea].label}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <label htmlFor="setup-goal" className="block space-y-1.5">
                  <span className="text-sm font-bold text-[var(--c-tertiary)]">New goal</span>
                  <input
                    id="setup-goal"
                    name="goal"
                    type="text"
                    autoComplete="off"
                    maxLength={140}
                    placeholder="Save ₱20,000 for an emergency fund"
                    value={goalDraft}
                    onChange={(e) => setGoalDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void runAction(addGoal);
                      }
                    }}
                    className="chest-input w-full px-3 py-2.5 text-base"
                  />
                </label>
                <div className="flex items-end gap-2">
                  <label htmlFor="setup-goal-area" className="block space-y-1.5 flex-1 min-w-0">
                    <span className="text-sm font-bold text-[var(--c-tertiary)]">Part of life</span>
                    <select
                      id="setup-goal-area"
                      value={goalArea}
                      onChange={(e) => setGoalArea(e.target.value as LifeArea)}
                      className="chest-input w-full px-3 py-2.5 text-base"
                    >
                      {LIFE_AREAS_ORDER.map((area) => (
                        <option key={area} value={area}>
                          {LIFE_AREA_META[area].label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <StitchButton
                    type="button"
                    variant="secondary"
                    onClick={() => void runAction(addGoal)}
                    disabled={busy || !goalDraft.trim()}
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Add goal</span>
                  </StitchButton>
                </div>
              </>
            )}

            {step === 'habits' && (
              <>
                <p className="text-sm font-medium text-[var(--c-muted)]">
                  Pick a few small things to do every day. Tap again to remove one you just added.
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested habits">
                  {HABIT_SUGGESTIONS.map((sug) => {
                    const existing = habits.find((h) => sameTitle(h.title, sug.title));
                    const tracking = Boolean(existing && !existing.fromSetup);
                    return (
                      <button
                        key={sug.title}
                        type="button"
                        aria-pressed={Boolean(existing)}
                        disabled={busy || tracking}
                        onClick={() => toggleSuggestion(sug.title, sug.lifeArea)}
                        className={cn(
                          'min-h-10 px-3 rounded-full text-xs font-bold border cursor-pointer flex items-center gap-1.5 disabled:cursor-default',
                          existing
                            ? 'bg-[var(--c-primary-btn)] text-white border-transparent'
                            : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border-strong)]',
                          tracking && 'opacity-70'
                        )}
                      >
                        {existing ? (
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{sug.title}</span>
                        {tracking && <span className="sr-only">(already tracking)</span>}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-end gap-2">
                  <label htmlFor="setup-habit" className="block space-y-1.5 flex-1 min-w-0">
                    <span className="text-sm font-bold text-[var(--c-tertiary)]">
                      Or type your own
                    </span>
                    <input
                      id="setup-habit"
                      name="habit"
                      type="text"
                      autoComplete="off"
                      maxLength={140}
                      placeholder="Pray before bed"
                      value={habitDraft}
                      onChange={(e) => setHabitDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void runAction(async () => {
                            await addHabit(habitDraft, 'growth');
                            setHabitDraft('');
                          });
                        }
                      }}
                      className="chest-input w-full px-3 py-2.5 text-base"
                    />
                  </label>
                  <StitchButton
                    type="button"
                    variant="secondary"
                    disabled={busy || !habitDraft.trim()}
                    onClick={() =>
                      void runAction(async () => {
                        await addHabit(habitDraft, 'growth');
                        setHabitDraft('');
                      })
                    }
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Add</span>
                  </StitchButton>
                </div>
                {habits.length > 0 && (
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    {habitSummary(habits)}
                  </p>
                )}
              </>
            )}

            {step === 'letter' && (
              <>
                <p className="text-sm font-medium text-[var(--c-muted)]">
                  Optional. You can also write it later in Planner → Goals.
                </p>
                <FutureLetterCard year={planYear} showToast={showToast} />
              </>
            )}

            {step === 'reminders' && (
              <>
                <p className="text-sm font-medium text-[var(--c-muted)]">
                  Get gentle nudges on your phone, even when Chestlist is closed.
                </p>
                {reminderLines.length > 0 && (
                  <ul className="rounded-[16px] bg-[var(--c-soft)] p-4 space-y-1.5">
                    {reminderLines.map((line) => (
                      <li
                        key={line}
                        className="text-sm font-semibold text-[var(--c-tertiary)] flex gap-2"
                      >
                        <Check
                          className="w-4 h-4 mt-0.5 shrink-0 text-[var(--c-secondary-ink)]"
                          aria-hidden="true"
                        />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {reminders?.demo ? (
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    The demo account can&apos;t receive notifications.
                  </p>
                ) : support === 'unsupported' ? (
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    This browser can&apos;t receive notifications. Install Chestlist from Chrome on
                    your phone to get them.
                  </p>
                ) : support === 'denied' && !deviceOn ? (
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    Notifications are blocked for Chestlist. Allow them in your phone settings, then
                    turn reminders on from the menu.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {deviceOn ? (
                      <StitchButton
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={test}
                        disabled={busy}
                      >
                        <Send className="w-4 h-4" aria-hidden="true" />
                        <span>Send a test</span>
                      </StitchButton>
                    ) : (
                      <StitchButton type="button" size="sm" onClick={turnOn} disabled={busy}>
                        <Bell className="w-4 h-4" aria-hidden="true" />
                        <span>{busy ? 'Please wait…' : 'Turn on for this phone'}</span>
                      </StitchButton>
                    )}
                  </div>
                )}
                <p className="text-xs font-semibold text-[var(--c-muted)]">
                  Change the times anytime in Menu → Reminders.
                </p>
              </>
            )}

            {step === 'done' && (
              <>
                <p className="text-sm font-medium text-[var(--c-muted)]">
                  Nice to meet you, {cleanDisplayName(name) ?? userName}. Here&apos;s what is ready:
                </p>
                <ul className="rounded-[16px] bg-[var(--c-soft)] p-4 space-y-1.5">
                  {[
                    savedBudget > 0
                      ? `Weekly budget: ${formatPeso(savedBudget)}`
                      : 'Weekly budget: set it later in Finances',
                    `Water goal: ${waterGoal} ${waterGoal === 1 ? 'glass' : 'glasses'} a day`,
                    savedVision.word
                      ? `Word of ${planYear}: ${savedVision.word}`
                      : `Word of ${planYear}: pick one later in Planner → Goals`,
                    `Goals for ${planYear}: ${goals.length}`,
                    `Habits you track: ${habits.length}`,
                    deviceOn
                      ? 'Reminders: on for this phone'
                      : 'Reminders: turn them on later in Menu → Reminders',
                  ].map((line) => (
                    <li
                      key={line}
                      className="text-sm font-semibold text-[var(--c-tertiary)] flex gap-2"
                    >
                      <Check
                        className="w-4 h-4 mt-0.5 shrink-0 text-[var(--c-secondary-ink)]"
                        aria-hidden="true"
                      />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs font-semibold text-[var(--c-muted)] flex gap-1.5">
                  <Sparkles
                    className="w-4 h-4 shrink-0 text-[var(--c-primary-ink)]"
                    aria-hidden="true"
                  />
                  <span>Start with your morning check-in, or tap + to log an expense.</span>
                </p>
              </>
            )}

            <div aria-live="polite">
              {message && (
                <p
                  role={message.kind === 'error' ? 'alert' : undefined}
                  className={cn(
                    'text-xs font-bold',
                    message.kind === 'error' ? 'text-[var(--c-alert)]' : 'text-[var(--c-secondary-ink)]'
                  )}
                >
                  {message.text}
                </p>
              )}
            </div>
          </div>

          <div className="px-5 py-3 border-t border-[var(--c-border)] flex justify-between gap-2 bg-[var(--c-card)]">
            {stepIndex > 0 && !isLast ? (
              <StitchButton
                type="button"
                variant="ghost"
                onClick={() => goTo(stepIndex - 1)}
                disabled={busy}
              >
                Back
              </StitchButton>
            ) : (
              <span />
            )}
            <StitchButton type="submit" disabled={busy}>
              {busy
                ? 'Saving…'
                : isLast
                  ? 'Start using Chestlist'
                  : (step === 'budget' && budgetText.trim() === '') ||
                      (step === 'word' && !word.trim() && !savedVision.word) ||
                      (step === 'goals' && goals.length === 0 && !goalDraft.trim()) ||
                      (step === 'habits' && habits.length === 0 && !habitDraft.trim())
                    ? 'Skip for now'
                    : step === 'reminders' && !deviceOn
                      ? 'Not now'
                      : 'Next'}
            </StitchButton>
          </div>
        </form>
      </div>
    </div>
  );
};
