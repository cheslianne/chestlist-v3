import React, { useEffect, useState } from 'react';
import {
  CalendarCheck,
  Check,
  ChevronDown,
  Loader2,
  Minus,
  Moon,
  Plus,
  RefreshCw,
  Sun,
} from 'lucide-react';

import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { MoodSticker, StitchButton, StitchCard } from '../../components/ui';
import { cn } from '../../lib/cn';
import { getManilaDateString, getManilaHour } from '@chestlist/domain/dates';
import {
  EMOTIONS,
  MAX_BOOK_TITLE_LENGTH,
  MAX_EMOTIONS_PER_DAY,
  MAX_POSITIVE_LENGTH,
  MAX_PRIORITY_LENGTH,
  emotionInfo,
  emptyCheckin,
  suggestedCheckinPart,
} from '@chestlist/domain/checkins';
import { formatSleepDuration } from '@chestlist/domain/energy';
import {
  CHECKINS_SYNCED_EVENT,
  fetchCheckinDay,
  saveCheckin,
  takeNightCheckinRequest,
} from '../../services/checkins';
import type { CheckinDayPayload, DailyCheckin, EmotionKey } from '@chestlist/domain/types';

interface CheckinHabit {
  id: string;
  title: string;
  color: string;
  done: boolean;
}

interface DailyCheckinCardProps {
  date: string;
  /** Today's Planner daily habits (shared with the Habit Tree). */
  habits?: CheckinHabit[];
  onToggleHabit?: (habitId: string, currentlyDone: boolean) => Promise<void>;
  onAddHabit?: (title: string) => Promise<void>;
  showToast?: (message: string) => void;
  /** Called after Chesty Stars were awarded so the companion card can refresh. */
  onStarsAwarded?: () => void;
  onOpenTrackers?: () => void;
  /** Changes when shared answers change elsewhere (Overview energy, Planner Top 3); reloads. */
  syncKey?: string;
  /** Called after any save so Overview, Planner and Energy can show the shared answers. */
  onSaved?: () => void;
  /** Increments when Chesty's Say Hi is tapped in the evening: switch to the night part. */
  openNightSignal?: number;
  /** Increments when something asks to open the check-in (for example the "+" shortcut). */
  expandSignal?: number;
}

type Part = 'morning' | 'night';

const manilaHour = () => getManilaHour();

/* ---------- small building blocks (top-level, never nested) ---------- */

const ScalePicker: React.FC<{
  label: string;
  value: number | null;
  onChange: (v: number) => void;
  lowLabel: string;
  highLabel: string;
}> = ({ label, value, onChange, lowLabel, highLabel }) => (
  <fieldset className="space-y-1.5">
    <legend className="text-xs font-extrabold text-[var(--c-tertiary)]">{label}</legend>
    <div className="flex items-center gap-1.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={value === n}
          aria-label={`${label} ${n} of 5`}
          onClick={() => onChange(n)}
          className={cn(
            'h-9 w-9 rounded-[10px] text-sm font-extrabold border cursor-pointer transition-colors',
            value === n
              ? 'bg-[var(--c-primary-btn)] text-white border-transparent'
              : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border)] hover:bg-[var(--c-soft)]'
          )}
        >
          {n}
        </button>
      ))}
    </div>
    <p className="text-[12px] font-bold text-[var(--c-muted)]">
      1 = {lowLabel} · 5 = {highLabel}
    </p>
  </fieldset>
);

const Stepper: React.FC<{
  label: string;
  /** null = not answered yet (shows "–"). */
  value: number | null;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  unit?: string;
}> = ({ label, value, onChange, min = 0, max = 30, unit }) => (
  <div className="flex items-center justify-between gap-3">
    <span className="text-xs font-extrabold text-[var(--c-tertiary)]">{label}</span>
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        aria-label={`Less ${label.toLowerCase()}`}
        disabled={value == null || value <= min}
        onClick={() => onChange(Math.max(min, (value ?? min) - 1))}
        className="h-8 w-8 rounded-full border border-[var(--c-border)] bg-[var(--c-card-pure)] flex items-center justify-center disabled:opacity-40 cursor-pointer"
      >
        <Minus className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <span
        className="min-w-[3.5rem] text-center text-sm font-extrabold tabular-nums"
        aria-live="polite"
      >
        {value ?? '–'}
        {unit && value != null ? ` ${unit}` : ''}
      </span>
      <button
        type="button"
        aria-label={`More ${label.toLowerCase()}`}
        disabled={value != null && value >= max}
        onClick={() => onChange(value == null ? Math.max(min, 1) : Math.min(max, value + 1))}
        className="h-8 w-8 rounded-full border border-[var(--c-border)] bg-[var(--c-card-pure)] flex items-center justify-center disabled:opacity-40 cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  </div>
);

const ToggleChip: React.FC<{
  label: string;
  pressed: boolean;
  onToggle: () => void;
  disabled?: boolean;
  color?: string;
}> = ({ label, pressed, onToggle, disabled, color }) => (
  <button
    type="button"
    aria-pressed={pressed}
    disabled={disabled}
    onClick={onToggle}
    className={cn(
      'h-9 rounded-full px-3 text-xs font-extrabold border flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
      pressed
        ? 'bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)] border-transparent'
        : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border)] hover:bg-[var(--c-soft)]'
    )}
  >
    {color && (
      <span
        aria-hidden="true"
        className="w-3 h-3 rounded-full border border-black/10 shrink-0"
        style={{ backgroundColor: color }}
      />
    )}
    {pressed && !color && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
    {label}
  </button>
);

/** A colour tile you tick for a mood. */
const MoodTile: React.FC<{
  moodKey: string;
  label: string;
  color: string;
  ticked: boolean;
  disabled: boolean;
  onToggle: () => void;
}> = ({ moodKey, label, color, ticked, disabled, onToggle }) => {
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      aria-pressed={ticked}
      disabled={disabled}
      onClick={onToggle}
      whileTap={disabled ? undefined : { scale: 0.94 }}
      className={cn(
        'relative flex flex-col items-center gap-0.5 rounded-[14px] px-1 pt-1.5 pb-1.5 cursor-pointer transition-colors',
        'outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
        'disabled:opacity-40 disabled:cursor-not-allowed',
        ticked ? 'sk-well' : 'sk-raised hover:-translate-y-0.5 transition-transform'
      )}
      style={
        ticked
          ? { backgroundColor: `color-mix(in srgb, ${color} 55%, var(--c-card-pure))` }
          : undefined
      }
    >
      <motion.span
        aria-hidden="true"
        className="block"
        animate={
          ticked && !reduce
            ? { y: [0, -7, 0], rotate: [0, -6, 4, 0], scale: [1, 1.08, 1] }
            : { y: 0, rotate: 0, scale: 1 }
        }
        transition={{ duration: 0.45, ease: 'easeOut' }}
      >
        <MoodSticker moodKey={moodKey} size={52} />
      </motion.span>
      <span className="text-[12px] font-extrabold leading-tight text-[var(--c-tertiary)] text-center">
        {label}
      </span>
      <AnimatePresence>
        {ticked && (
          <motion.span
            aria-hidden="true"
            initial={{ scale: 0, rotate: -30 }}
            animate={{ scale: 1, rotate: 0 }}
            exit={{ scale: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 22 }}
            className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full sk-btn"
            style={{ backgroundColor: 'var(--c-primary-btn)' }}
          >
            <Check className="h-3 w-3 text-white" strokeWidth={3} />
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
};

/**
 * Planner daily habits (same list as the Habit Tree), part of the night form: ticks are saved
 * together with the check-in. "Add habit" creates the habit right away.
 */
const HabitsSection: React.FC<{
  isToday: boolean;
  habits: CheckinHabit[];
  isTicked: (h: CheckinHabit) => boolean;
  onToggle: (h: CheckinHabit) => void;
  onAddHabit?: (title: string) => Promise<void>;
}> = ({ isToday, habits, isTicked, onToggle, onAddHabit }) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    const t = title.trim();
    if (!t || !onAddHabit || busyId) return;
    setBusyId('new');
    setError(null);
    try {
      await onAddHabit(t);
      setTitle('');
      setAdding(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add that habit.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-extrabold text-[var(--c-tertiary)]">Habits</legend>
      {!isToday ? (
        <p className="text-[12px] font-semibold text-[var(--c-muted)]">
          Tick habits for past days in Planner → Habits.
        </p>
      ) : (
        <>
          {habits.length === 0 && !adding && (
            <p className="text-[12px] font-semibold text-[var(--c-muted)]">
              No daily habits yet. Add one, like &ldquo;Read a book&rdquo; or &ldquo;Pray&rdquo;.
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {habits.map((h) => (
              <ToggleChip
                key={h.id}
                label={h.title}
                color={h.color}
                pressed={isTicked(h)}
                onToggle={() => onToggle(h)}
              />
            ))}
            {onAddHabit && !adding && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="h-9 rounded-full px-3 text-xs font-extrabold border border-dashed border-[var(--c-border-strong)] text-[var(--c-tertiary)] flex items-center gap-1 cursor-pointer hover:bg-[var(--c-soft)]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add habit
              </button>
            )}
          </div>
          {adding && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="new-habit" className="sr-only">
                New daily habit
              </label>
              <input
                id="new-habit"
                autoFocus
                maxLength={140}
                placeholder="e.g. Read a book"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void add();
                  }
                  if (e.key === 'Escape') setAdding(false);
                }}
                className={cn(inputClass, 'flex-1 min-w-[180px]')}
              />
              <StitchButton
                size="sm"
                disabled={!title.trim() || busyId !== null}
                onClick={() => void add()}
              >
                {busyId === 'new' ? 'Adding…' : 'Add'}
              </StitchButton>
              <StitchButton size="sm" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </StitchButton>
            </div>
          )}
          <p className="text-[12px] font-bold text-[var(--c-muted)]">
            Same habits as your Habit Tree. Saved when you save your check-in.
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="text-xs font-bold text-[var(--c-alert)]">
          {error}
        </p>
      )}
    </fieldset>
  );
};

const inputClass =
  'h-9 w-full min-w-0 rounded-[11px] border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] px-3 text-sm font-semibold text-[var(--c-tertiary)]';

/* ---------- forms ---------- */

interface MorningDraft {
  sleepQuality: number | null;
  energy: number | null;
  priorities: string[];
}

interface NightDraft {
  emotions: EmotionKey[];
  cried: boolean | null;
  criedCount: number;
  positive: string;
  water: number | null;
  screenHours: string;
  screenMinutes: string;
  bookTitle: string;
  friends: boolean;
  newPlace: boolean;
  fastFood: boolean;
  prioritiesDone: boolean[];
  /** Habit ticks changed in this form (habit id → ticked); others keep the Habit Tree value. */
  habitTicks: Record<string, boolean>;
}

function morningFrom(c: DailyCheckin): MorningDraft {
  const p = c.priorities.map((x) => x.text);
  return {
    sleepQuality: c.sleepQuality,
    energy: c.energy,
    priorities: [p[0] ?? '', p[1] ?? '', p[2] ?? ''],
  };
}

function nightFrom(
  c: DailyCheckin,
  lastBookTitle = '',
  hydrationCups: number | null = null
): NightDraft {
  return {
    emotions: c.emotions,
    cried: c.criedCount == null ? null : c.criedCount > 0,
    criedCount: Math.max(1, c.criedCount ?? 1),
    positive: c.positive,
    // Same count as the Planner's Hydration Tracker.
    water: c.waterGlasses ?? hydrationCups,
    screenHours: c.screenTimeMinutes != null ? String(Math.floor(c.screenTimeMinutes / 60)) : '',
    screenMinutes: c.screenTimeMinutes != null ? String(c.screenTimeMinutes % 60) : '',
    // "Currently reading" carries over from the last day you entered a book.
    bookTitle: c.bookTitle || (c.nightDoneAt ? '' : lastBookTitle),
    friends: Boolean(c.moments.friends),
    newPlace: Boolean(c.moments.newPlace),
    fastFood: Boolean(c.moments.fastFood),
    prioritiesDone: c.priorities.map((p) => p.done),
    habitTicks: {},
  };
}

export const DailyCheckinCard: React.FC<DailyCheckinCardProps> = ({
  date,
  habits = [],
  onToggleHabit,
  onAddHabit,
  showToast,
  onStarsAwarded,
  onOpenTrackers,
  syncKey = '',
  onSaved,
  openNightSignal = 0,
  expandSignal = 0,
}) => {
  const today = getManilaDateString();
  const isFuture = date > today;
  const [reloadKey, setReloadKey] = useState(0);
  // Saves made offline reach the server later; show the server's copy once they do.
  useEffect(() => {
    const onSynced = () => setReloadKey((k) => k + 1);
    window.addEventListener(CHECKINS_SYNCED_EVENT, onSynced);
    return () => window.removeEventListener(CHECKINS_SYNCED_EVENT, onSynced);
  }, []);
  const requestKey = `${date}|${reloadKey}|${syncKey}`;
  const [result, setResult] = useState<{
    key: string;
    data: CheckinDayPayload | null;
    error: string | null;
  } | null>(null);
  const current = result?.key === requestKey ? result : null;
  const data = current?.data ?? null;
  const loadError = current?.error ?? null;
  const setData = (next: CheckinDayPayload) =>
    setResult({ key: requestKey, data: next, error: null });
  const [part, setPart] = useState<Part>('morning');
  const [editing, setEditing] = useState(false);
  // Collapsed by default so Overview opens on today's plan, not a long form.
  const [expanded, setExpanded] = useState(false);
  const [seenNightSignal, setSeenNightSignal] = useState(openNightSignal);
  if (openNightSignal !== seenNightSignal) {
    setSeenNightSignal(openNightSignal);
    setPart('night');
    setEditing(false);
    setExpanded(true);
  }
  const [seenExpandSignal, setSeenExpandSignal] = useState(expandSignal);
  if (expandSignal !== seenExpandSignal) {
    setSeenExpandSignal(expandSignal);
    setExpanded(true);
  }
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [morning, setMorning] = useState<MorningDraft>(() => morningFrom(emptyCheckin(date)));
  const [night, setNight] = useState<NightDraft | null>(null);

  useEffect(() => {
    if (isFuture) return;
    let ignore = false;
    const key = `${date}|${reloadKey}|${syncKey}`;
    fetchCheckinDay(date)
      .then((res) => {
        if (ignore) return;
        setResult({ key, data: res, error: null });
        setMorning(morningFrom(res.checkin));
        setNight(nightFrom(res.checkin, res.lastBookTitle, res.auto.hydrationCups));
        const suggested = suggestedCheckinPart(res.checkin, date === today ? manilaHour() : 23);
        const nightWanted = takeNightCheckinRequest();
        setPart(nightWanted || suggested !== 'morning' ? 'night' : 'morning');
        if (nightWanted) {
          setExpanded(true);
          requestAnimationFrame(() => {
            document.getElementById('daily-checkin')?.scrollIntoView({ block: 'start' });
            document.getElementById('checkin-tab-night')?.focus();
          });
        }
        setEditing(false);
      })
      .catch((err: unknown) => {
        if (!ignore)
          setResult({
            key,
            data: null,
            error: err instanceof Error ? err.message : 'Could not load your check-in.',
          });
      });
    return () => {
      ignore = true;
    };
  }, [date, today, isFuture, reloadKey, syncKey]);

  if (isFuture) return null;

  const checkin = data?.checkin;
  const partDone = checkin
    ? Boolean(part === 'morning' ? checkin.morningDoneAt : checkin.nightDoneAt)
    : false;
  const showForm = !partDone || editing;
  const isToday = date === today;

  const habitTicked = (h: CheckinHabit) => night?.habitTicks[h.id] ?? h.done;
  const toggleHabit = (h: CheckinHabit) =>
    setNight((n) =>
      n ? { ...n, habitTicks: { ...n.habitTicks, [h.id]: !(n.habitTicks[h.id] ?? h.done) } } : n
    );

  const toggleEmotion = (key: EmotionKey) =>
    setNight((n) =>
      n
        ? {
            ...n,
            emotions: n.emotions.includes(key)
              ? n.emotions.filter((e) => e !== key)
              : n.emotions.length < MAX_EMOTIONS_PER_DAY
                ? [...n.emotions, key]
                : n.emotions,
          }
        : n
    );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkin || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const apiPart = isToday ? part : 'edit';
      let res: CheckinDayPayload;
      if (part === 'morning') {
        res = await saveCheckin({
          date,
          part: apiPart,
          sleepQuality: morning.sleepQuality,
          energy: morning.energy,
          priorities: morning.priorities.map((text, i) => ({
            text,
            done: checkin.priorities[i]?.text === text.trim() ? checkin.priorities[i].done : false,
          })),
        });
      } else {
        const n = night!;
        const h = Number(n.screenHours || 0);
        const m = Number(n.screenMinutes || 0);
        const hasScreen = n.screenHours !== '' || n.screenMinutes !== '';
        res = await saveCheckin({
          date,
          part: apiPart,
          emotions: n.emotions,
          criedCount: n.cried == null ? null : n.cried ? n.criedCount : 0,
          positive: n.positive,
          waterGlasses: n.water,
          screenTimeMinutes: hasScreen ? Math.min(1440, Math.max(0, Math.round(h * 60 + m))) : null,
          bookTitle: n.bookTitle,
          moments: { friends: n.friends, newPlace: n.newPlace, fastFood: n.fastFood },
          priorities: checkin.priorities.map((p, i) => ({
            text: p.text,
            done: Boolean(n.prioritiesDone[i]),
          })),
        });
      }
      // Habit ticks go to the Planner (and Habit Tree) after the check-in itself is saved.
      let habitError = false;
      if (part === 'night' && isToday && onToggleHabit && night) {
        for (const h of habits) {
          const wanted = night.habitTicks[h.id];
          if (wanted === undefined || wanted === h.done) continue;
          try {
            await onToggleHabit(h.id, h.done);
          } catch {
            habitError = true;
          }
        }
      }
      setData(res);
      setMorning(morningFrom(res.checkin));
      setNight(nightFrom(res.checkin, res.lastBookTitle, res.auto.hydrationCups));
      setEditing(false);
      if (habitError) {
        setSaveError(
          'Your check-in was saved, but a habit tick did not go through. Tick it in Planner → Habits.'
        );
      }
      if (!res.queued) onSaved?.();
      if (res.queued) {
        showToast?.("Saved on this phone. It will sync when you're back online.");
      } else if (res.starsAwarded) {
        showToast?.(
          `Night check-in done! Chesty earned +${res.starsAwarded} ★ · ${res.streak.current}-day streak 🔥`
        );
        onStarsAwarded?.();
      } else {
        showToast?.(
          part === 'morning' ? 'Morning check-in saved. Have a good day!' : 'Night check-in saved.'
        );
      }
      if (part === 'morning' && !res.checkin.nightDoneAt && !isToday) setPart('night');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const morningDone = Boolean(checkin?.morningDoneAt);
  const nightDone = Boolean(checkin?.nightDoneAt);
  const statusLine = !checkin
    ? {
        text: loadError ? 'Could not load your check-in.' : 'Loading your check-in…',
        action: 'Open',
      }
    : morningDone && nightDone
      ? { text: 'Morning ✓ · Night ✓ · All done for today.', action: 'View' }
      : morningDone
        ? { text: 'Morning ✓ · Night not done yet.', action: 'Night check-in' }
        : { text: 'Not started yet. Takes about a minute.', action: 'Morning check-in' };

  return (
    <StitchCard className="space-y-4" aria-busy={!data && !loadError}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[20px] text-[var(--c-tertiary)]">
            {isToday ? 'Daily check-in' : `Check-in for ${date}`}
          </h2>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            A minute a day for your trackers and your year-end Wrapped.
          </p>
          {data?.offline && (
            <p role="status" className="text-[12px] font-bold text-[var(--c-primary-ink)] mt-1">
              You&apos;re offline. Check-ins save on this phone and sync when you&apos;re back
              online.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data && data.streak.current > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--c-primary-soft)] px-2.5 py-1 text-[12px] font-extrabold text-[var(--c-tertiary)] whitespace-nowrap">
              <CalendarCheck
                className="w-3.5 h-3.5 text-[var(--c-primary-ink)]"
                aria-hidden="true"
              />
              {data.streak.current}-day streak
              <span className="sr-only"> of check-ins</span>
            </span>
          )}
          {expanded && onOpenTrackers && (
            <StitchButton size="sm" variant="ghost" onClick={onOpenTrackers}>
              Year grids
            </StitchButton>
          )}
          <StitchButton
            size="sm"
            variant={expanded ? 'ghost' : 'primary'}
            aria-expanded={expanded}
            aria-controls="checkin-body"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? 'Hide' : statusLine.action}
            <ChevronDown
              className={cn('w-3.5 h-3.5 transition-transform', expanded && 'rotate-180')}
              aria-hidden="true"
            />
          </StitchButton>
        </div>
      </div>

      {!expanded ? (
        <p className="text-xs font-semibold text-[var(--c-muted)]" role="status">
          {statusLine.text}
        </p>
      ) : (
        <div id="checkin-body" className="space-y-4">
          <div
            role="tablist"
            aria-label="Check-in part"
            className="grid grid-cols-2 gap-1.5 rounded-[14px] bg-[var(--c-soft)] p-1"
          >
            {(['morning', 'night'] as const).map((p) => {
              const done = Boolean(p === 'morning' ? checkin?.morningDoneAt : checkin?.nightDoneAt);
              return (
                <button
                  key={p}
                  type="button"
                  role="tab"
                  id={`checkin-tab-${p}`}
                  aria-selected={part === p}
                  onClick={() => {
                    setPart(p);
                    setEditing(false);
                    setSaveError(null);
                  }}
                  className={cn(
                    'h-9 rounded-[11px] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer',
                    part === p
                      ? 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] shadow-sm'
                      : 'text-[var(--c-muted)]'
                  )}
                >
                  {p === 'morning' ? (
                    <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {p === 'morning' ? 'Morning' : 'Night'}
                  {done && (
                    <Check
                      className="w-3.5 h-3.5 text-[var(--c-secondary-ink)]"
                      aria-label="done"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {loadError ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[var(--c-alert)]">{loadError}</p>
              <StitchButton size="sm" variant="outlined" onClick={() => setReloadKey((k) => k + 1)}>
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Try again
              </StitchButton>
            </div>
          ) : !data || !checkin || !night ? (
            <p
              role="status"
              className="flex items-center gap-2 text-xs font-semibold text-[var(--c-muted)] py-6 justify-center"
            >
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              Loading your check-in…
            </p>
          ) : !showForm ? (
            <div className="space-y-3">
              {part === 'morning' ? (
                <div className="grid gap-3 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
                  {/* Morning summary (Dec 22): dots for the scales, a short list for priorities */}
                  <div className="space-y-2.5 rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3.5">
                    <DotMeter label="Sleep quality" value={checkin.sleepQuality} />
                    <DotMeter label="Energy" value={checkin.energy} />
                  </div>
                  <div className="rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3.5">
                    <p className="text-[12px] font-bold text-[var(--c-muted)]">Top priorities today</p>
                    {checkin.priorities.length === 0 ? (
                      <p className="mt-1.5 text-[13px] font-semibold text-[var(--c-muted)]">
                        None written yet.
                      </p>
                    ) : (
                      <ol className="mt-1.5 space-y-1.5">
                        {checkin.priorities.map((p, i) => (
                          <li key={`${i}-${p.text}`} className="flex items-start gap-2.5">
                            <span
                              aria-hidden="true"
                              className={cn(
                                'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold',
                                p.done
                                  ? 'bg-[var(--c-secondary)] text-[var(--c-on-secondary)]'
                                  : 'bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)]'
                              )}
                            >
                              {p.done ? '✓' : i + 1}
                            </span>
                            <span
                              className={cn(
                                'text-[14px] font-semibold break-words',
                                p.done
                                  ? 'text-[var(--c-muted)] line-through'
                                  : 'text-[var(--c-tertiary)]'
                              )}
                            >
                              {p.text}
                              {p.done && <span className="sr-only"> (done)</span>}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {checkin.emotions.map((k) => (
                      <span
                        key={k}
                        className="inline-flex items-center gap-1.5 rounded-full sk-raised pl-1 pr-3 py-1 text-xs font-extrabold text-[var(--c-tertiary)]"
                      >
                        <MoodSticker moodKey={k} size={26} />
                        {emotionInfo(k).label}
                      </span>
                    ))}
                  </div>
                  <ul className="text-sm font-semibold text-[var(--c-tertiary)] space-y-1">
                    {checkin.positive && <li className="break-words">✨ {checkin.positive}</li>}
                    {checkin.criedCount != null && (
                      <li>
                        {checkin.criedCount === 0
                          ? "Didn't cry"
                          : `Cried ${checkin.criedCount} time${checkin.criedCount === 1 ? '' : 's'}`}
                      </li>
                    )}
                    {isToday && habits.length > 0 && (
                      <li>
                        Habits: {habits.filter((h) => h.done).length} of {habits.length} done
                      </li>
                    )}
                    {checkin.priorities.length > 0 && (
                      <li>
                        Priorities: {checkin.priorities.filter((p) => p.done).length} of{' '}
                        {checkin.priorities.length} done
                      </li>
                    )}
                  </ul>
                </div>
              )}
              <StitchButton size="sm" variant="outlined" onClick={() => setEditing(true)}>
                Edit {part === 'morning' ? 'morning' : 'night'} check-in
              </StitchButton>
            </div>
          ) : part === 'morning' ? (
            <form onSubmit={submit} className="space-y-4">
              {(data.auto.sleepMinutes != null || data.auto.deepSleepMinutes != null) && (
                <p className="text-[12px] font-bold text-[var(--c-muted)]">
                  From Huawei: slept{' '}
                  {data.auto.sleepMinutes != null
                    ? formatSleepDuration(data.auto.sleepMinutes)
                    : '—'}
                  {data.auto.deepSleepMinutes != null
                    ? ` · deep sleep ${formatSleepDuration(data.auto.deepSleepMinutes)}`
                    : ''}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <ScalePicker
                  label="Sleep quality"
                  value={morning.sleepQuality}
                  onChange={(v) => setMorning((m) => ({ ...m, sleepQuality: v }))}
                  lowLabel="awful"
                  highLabel="great"
                />
                <ScalePicker
                  label="Energy"
                  value={morning.energy}
                  onChange={(v) => setMorning((m) => ({ ...m, energy: v }))}
                  lowLabel="drained"
                  highLabel="full"
                />
              </div>
              <fieldset className="space-y-2">
                <legend className="text-xs font-extrabold text-[var(--c-tertiary)]">
                  Top priorities today (up to 3)
                </legend>
                <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                  These are your Planner Top 3 for the day, so you only write them once.
                </p>
                {morning.priorities.map((text, i) => (
                  <div key={i}>
                    <label className="sr-only" htmlFor={`priority-${i}`}>
                      Priority {i + 1}
                    </label>
                    <input
                      id={`priority-${i}`}
                      autoComplete="off"
                      className={inputClass}
                      maxLength={MAX_PRIORITY_LENGTH}
                      placeholder={
                        i === 0 ? 'Most important thing today' : `Priority ${i + 1} (optional)`
                      }
                      value={text}
                      onChange={(e) =>
                        setMorning((m) => ({
                          ...m,
                          priorities: m.priorities.map((t, j) => (j === i ? e.target.value : t)),
                        }))
                      }
                    />
                  </div>
                ))}
              </fieldset>
              {saveError && (
                <p role="alert" className="text-xs font-bold text-[var(--c-alert)]">
                  {saveError}
                </p>
              )}
              <StitchButton type="submit" disabled={saving}>
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Sun className="w-4 h-4" aria-hidden="true" />
                )}
                {saving ? 'Saving…' : 'Save morning check-in'}
              </StitchButton>
            </form>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <fieldset className="space-y-2">
                <legend className="text-xs font-extrabold text-[var(--c-tertiary)]">
                  Today&apos;s mood: tick up to {MAX_EMOTIONS_PER_DAY}
                </legend>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                  {EMOTIONS.map((e) => (
                    <MoodTile
                      key={e.key}
                      moodKey={e.key}
                      label={e.label}
                      color={e.color}
                      ticked={night.emotions.includes(e.key)}
                      disabled={
                        !night.emotions.includes(e.key) &&
                        night.emotions.length >= MAX_EMOTIONS_PER_DAY
                      }
                      onToggle={() => toggleEmotion(e.key)}
                    />
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-xs font-extrabold text-[var(--c-tertiary)]">
                  Did you cry today?
                </legend>
                <div className="flex flex-wrap items-center gap-1.5">
                  <ToggleChip
                    label="No"
                    pressed={night.cried === false}
                    onToggle={() =>
                      setNight({ ...night, cried: night.cried === false ? null : false })
                    }
                  />
                  <ToggleChip
                    label="Yes"
                    pressed={night.cried === true}
                    onToggle={() =>
                      setNight({ ...night, cried: night.cried === true ? null : true })
                    }
                  />
                </div>
                {night.cried && (
                  <Stepper
                    label="How many times"
                    value={night.criedCount}
                    min={1}
                    max={20}
                    onChange={(v) => setNight({ ...night, criedCount: v })}
                  />
                )}
              </fieldset>

              <div className="space-y-1.5">
                <label
                  htmlFor="daily-positive"
                  className="text-xs font-extrabold text-[var(--c-tertiary)]"
                >
                  One good thing today
                </label>
                <textarea
                  id="daily-positive"
                  rows={2}
                  maxLength={MAX_POSITIVE_LENGTH}
                  value={night.positive}
                  onChange={(e) => setNight({ ...night, positive: e.target.value })}
                  placeholder="Even something small counts"
                  aria-describedby="daily-positive-hint"
                  className={cn(inputClass, 'h-auto py-2 resize-none')}
                />
                <p
                  id="daily-positive-hint"
                  className="text-[12px] font-semibold text-[var(--c-muted)]"
                >
                  Also saved as today&apos;s win in Planner → End of Day.
                </p>
              </div>

              {checkin.priorities.length > 0 && (
                <fieldset className="space-y-2">
                  <legend className="text-xs font-extrabold text-[var(--c-tertiary)]">
                    Priorities done
                  </legend>
                  <div className="flex flex-wrap gap-1.5">
                    {checkin.priorities.map((p, i) => (
                      <ToggleChip
                        key={`${p.text}-${i}`}
                        label={p.text}
                        pressed={Boolean(night.prioritiesDone[i])}
                        onToggle={() =>
                          setNight({
                            ...night,
                            prioritiesDone: checkin.priorities.map((_, j) =>
                              j === i ? !night.prioritiesDone[j] : Boolean(night.prioritiesDone[j])
                            ),
                          })
                        }
                      />
                    ))}
                  </div>
                </fieldset>
              )}

              <HabitsSection
                isToday={isToday}
                habits={habits}
                isTicked={habitTicked}
                onToggle={toggleHabit}
                onAddHabit={onAddHabit}
              />

              <details
                className="group rounded-[14px] border border-[var(--c-border)] bg-[var(--c-card-pure)]"
                open={
                  night.friends ||
                  night.newPlace ||
                  night.fastFood ||
                  night.water != null ||
                  night.screenHours !== '' ||
                  night.screenMinutes !== ''
                }
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-xs font-extrabold text-[var(--c-tertiary)] [&::-webkit-details-marker]:hidden">
                  <span>
                    More (optional)
                    <span className="ml-1 font-bold text-[var(--c-muted)]">
                      moments, water, screen time, reading
                    </span>
                  </span>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div className="space-y-4 border-t border-[var(--c-border)] p-3">
                  <fieldset className="space-y-2">
                    <legend className="text-xs font-extrabold text-[var(--c-tertiary)]">
                      Moments
                    </legend>
                    <div className="flex flex-wrap gap-1.5">
                      <ToggleChip
                        label="Out with friends"
                        pressed={night.friends}
                        onToggle={() => setNight({ ...night, friends: !night.friends })}
                      />
                      <ToggleChip
                        label="Visited a new place"
                        pressed={night.newPlace}
                        onToggle={() => setNight({ ...night, newPlace: !night.newPlace })}
                      />
                      <ToggleChip
                        label="Fast food / milk tea"
                        pressed={night.fastFood}
                        onToggle={() => setNight({ ...night, fastFood: !night.fastFood })}
                      />
                    </div>
                  </fieldset>

                  <div className="space-y-3 rounded-[14px] border border-[var(--c-border)] p-3">
                    <Stepper
                      label="Water"
                      unit="cups"
                      value={night.water}
                      onChange={(v) => setNight({ ...night, water: v })}
                    />
                    <p className="text-[12px] font-bold text-[var(--c-muted)]">
                      Same count as your Hydration Tracker in Planner.
                    </p>
                    <fieldset className="flex flex-wrap items-center justify-between gap-2">
                      <legend className="text-xs font-extrabold text-[var(--c-tertiary)] float-left">
                        Screen time
                      </legend>
                      <div className="flex items-center gap-1.5">
                        <label className="sr-only" htmlFor="screen-h">
                          Screen time hours
                        </label>
                        <input
                          id="screen-h"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={24}
                          placeholder="0"
                          value={night.screenHours}
                          onChange={(e) => setNight({ ...night, screenHours: e.target.value })}
                          className={cn(inputClass, 'w-16 text-center')}
                        />
                        <span className="text-xs font-bold text-[var(--c-muted)]">h</span>
                        <label className="sr-only" htmlFor="screen-m">
                          Screen time minutes
                        </label>
                        <input
                          id="screen-m"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={59}
                          placeholder="0"
                          value={night.screenMinutes}
                          onChange={(e) => setNight({ ...night, screenMinutes: e.target.value })}
                          className={cn(inputClass, 'w-16 text-center')}
                        />
                        <span className="text-xs font-bold text-[var(--c-muted)]">m</span>
                      </div>
                    </fieldset>
                    <p className="text-[12px] font-bold text-[var(--c-muted)]">
                      On your phone: Settings → Digital Wellbeing shows today&apos;s total.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="book-title"
                      className="text-xs font-extrabold text-[var(--c-tertiary)]"
                    >
                      Currently reading
                    </label>
                    <input
                      id="book-title"
                      className={inputClass}
                      maxLength={MAX_BOOK_TITLE_LENGTH}
                      placeholder="Book title"
                      value={night.bookTitle}
                      onChange={(e) => setNight({ ...night, bookTitle: e.target.value })}
                    />
                    <p className="text-[12px] font-bold text-[var(--c-muted)]">
                      Kept from last time. Clear it when you finish the book.
                    </p>
                  </div>
                </div>
              </details>

              {saveError && (
                <p role="alert" className="text-xs font-bold text-[var(--c-alert)]">
                  {saveError}
                </p>
              )}
              <StitchButton type="submit" disabled={saving}>
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Moon className="w-4 h-4" aria-hidden="true" />
                )}
                {saving ? 'Saving…' : 'Save night check-in'}
              </StitchButton>
            </form>
          )}
        </div>
      )}
    </StitchCard>
  );
};

/** Five dots for a 1–5 answer in the morning summary; the number is also written out. */
const DotMeter: React.FC<{ label: string; value: number | null | undefined }> = ({
  label,
  value,
}) => (
  <div>
    <p className="flex items-baseline justify-between text-[12px] font-bold text-[var(--c-muted)]">
      <span>{label}</span>
      <span className="text-[var(--c-tertiary)] tabular">{value != null ? `${value}/5` : 'Not set'}</span>
    </p>
    <span className="mt-1 flex gap-1.5" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={cn(
            'h-2.5 flex-1 rounded-full',
            value != null && n <= value ? 'bg-[var(--c-primary)]' : 'bg-[var(--c-soft)]'
          )}
        />
      ))}
    </span>
  </div>
);
