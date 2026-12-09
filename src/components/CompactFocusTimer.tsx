import React, { useEffect, useRef, useState } from 'react';
import { Timer, Play, Pause, RotateCcw, CheckCircle2, Trash2 } from 'lucide-react';
import { StitchButton, StitchCard, StitchProgressTrack } from './ui';
import {
  FOCUS_TIMER_PRESETS,
  formatFocusMinutes,
  formatTimerClock,
  MIN_LOGGABLE_FOCUS_SECONDS,
} from '../domain/focus';
import { deleteFocusSession, logFocusSession } from '../services/planner';
import type {
  FocusSessionRecord,
  PlannedVsActualReport,
  PlannerTask,
  TimeBlock,
} from '../types';
import { cn } from '../lib/cn';

interface CompactFocusTimerProps {
  selectedDate: string;
  todayBlocks: readonly TimeBlock[];
  todayTasks: readonly PlannerTask[];
  sessions: readonly FocusSessionRecord[];
  plannedVsActual: PlannedVsActualReport | null;
  onRefreshPlanner: () => Promise<void>;
  showToast?: (message: string) => void;
}

/**
 * Compact Optional Focus Timer + Planned vs. Actual Reflection (ADR-015, ADR-025).
 * Strictly placed inside Planner -> Today (never on Overview). Zero audio (C6).
 */
export const CompactFocusTimer: React.FC<CompactFocusTimerProps> = ({
  selectedDate,
  todayBlocks,
  todayTasks,
  sessions,
  plannedVsActual,
  onRefreshPlanner,
  showToast,
}) => {
  const [presetMinutes, setPresetMinutes] = useState<number>(25);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(25 * 60);
  const [running, setRunning] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [linkedRef, setLinkedRef] = useState<string>(''); // "block:<id>" | "task:<id>" | ""
  const [justCompleted, setJustCompleted] = useState<boolean>(false);

  const startedAtRef = useRef<string | null>(null);
  const totalPresetSeconds = presetMinutes * 60;
  const elapsedSeconds = Math.max(0, totalPresetSeconds - remainingSeconds);

  const resolveLinkedMeta = () => {
    if (linkedRef.startsWith('block:')) {
      const id = linkedRef.slice(6);
      const block = todayBlocks.find((b) => b.id === id);
      return {
        timeBlockId: block ? block.id : null,
        taskId: block?.taskId ?? null,
        label: block ? block.title : `${presetMinutes}m focus block`,
      };
    }
    if (linkedRef.startsWith('task:')) {
      const id = linkedRef.slice(5);
      const task = todayTasks.find((t) => t.id === id);
      return {
        timeBlockId: null,
        taskId: task ? task.id : null,
        label: task ? task.title : `${presetMinutes}m focus block`,
      };
    }
    return {
      timeBlockId: null,
      taskId: null,
      label: `${presetMinutes}m focus block`,
    };
  };

  const persistSession = async (secondsToLog: number) => {
    if (secondsToLog < MIN_LOGGABLE_FOCUS_SECONDS || saving) return;
    setSaving(true);
    try {
      const meta = resolveLinkedMeta();
      await logFocusSession({
        sessionDate: selectedDate,
        timeBlockId: meta.timeBlockId,
        taskId: meta.taskId,
        label: meta.label,
        durationSeconds: secondsToLog,
        startedAt: startedAtRef.current ?? undefined,
        endedAt: new Date().toISOString(),
      });
      startedAtRef.current = null;
      await onRefreshPlanner();
      showToast?.(`Saved ${formatFocusMinutes(Math.round(secondsToLog / 60))} of calm focus.`);
    } catch {
      showToast?.('Could not save focus session right now.');
    } finally {
      setSaving(false);
    }
  };

  // Timer tick effect — only mutates state asynchronously inside setInterval callback
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setRunning(false);
          setJustCompleted(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const handleSelectPreset = (minutes: number) => {
    setRunning(false);
    setJustCompleted(false);
    startedAtRef.current = null;
    setPresetMinutes(minutes);
    setRemainingSeconds(minutes * 60);
  };

  const handleStartOrPause = () => {
    if (running) {
      setRunning(false);
      return;
    }
    setJustCompleted(false);
    if (remainingSeconds === 0) {
      setRemainingSeconds(presetMinutes * 60);
    }
    if (!startedAtRef.current) {
      startedAtRef.current = new Date().toISOString();
    }
    setRunning(true);
  };

  const handleReset = () => {
    setRunning(false);
    setJustCompleted(false);
    startedAtRef.current = null;
    setRemainingSeconds(presetMinutes * 60);
  };

  const handleSaveCurrentSession = async () => {
    setRunning(false);
    const secondsToSave = remainingSeconds === 0 ? totalPresetSeconds : elapsedSeconds;
    await persistSession(secondsToSave);
    setJustCompleted(false);
    setRemainingSeconds(presetMinutes * 60);
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await deleteFocusSession(sessionId);
      await onRefreshPlanner();
    } catch {
      showToast?.('Could not remove that focus entry.');
    }
  };

  const progressPct =
    totalPresetSeconds > 0
      ? Math.round(((totalPresetSeconds - remainingSeconds) / totalPresetSeconds) * 100)
      : 0;

  return (
    <StitchCard className="space-y-4">
      {/* Header + Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Timer className="w-4 h-4 text-[var(--c-primary)]" />
          <h2 className="text-sm font-extrabold text-[var(--c-tertiary)]">
            Focus Timer
          </h2>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--c-soft)] text-[var(--c-muted)]">
            Optional · Silent
          </span>
        </div>

        <div className="flex items-center gap-1" role="group" aria-label="Focus duration presets">
          {FOCUS_TIMER_PRESETS.map((preset) => (
            <button
              key={preset.minutes}
              type="button"
              onClick={() => handleSelectPreset(preset.minutes)}
              className={cn(
                'px-2.5 py-1 rounded-[9px] text-[11px] font-extrabold border transition-colors cursor-pointer',
                presetMinutes === preset.minutes
                  ? 'bg-[var(--c-primary-soft)] border-[var(--c-primary-btn)] text-[var(--c-tertiary)]'
                  : 'bg-[var(--c-card-pure)] border-[var(--c-border)] text-[var(--c-muted)] hover:bg-[var(--c-soft)]'
              )}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Optional link to Today's block or task */}
      <select
        value={linkedRef}
        onChange={(e) => setLinkedRef(e.target.value)}
        aria-label="Link focus session to a block or task"
        className="w-full chest-input px-3 py-2 text-xs"
      >
        <option value="">General quiet focus ({presetMinutes} min)</option>
        {todayBlocks.map((block) => (
          <option key={block.id} value={`block:${block.id}`}>
            Block: {block.title}
          </option>
        ))}
        {todayTasks
          .filter((t) => t.status !== 'done')
          .map((task) => (
            <option key={task.id} value={`task:${task.id}`}>
              Task: {task.title}
            </option>
          ))}
      </select>

      {/* Compact Horizontal Readout + Controls */}
      <div className="rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span
              className="text-3xl font-extrabold tabular-numbers tracking-tight text-[var(--c-tertiary)]"
              aria-live="off"
            >
              {formatTimerClock(remainingSeconds)}
            </span>
            <p className="text-[11px] font-semibold text-[var(--c-muted)]">
              {running
                ? 'Quiet focus in progress…'
                : justCompleted
                  ? 'Block complete — save it to your day!'
                  : elapsedSeconds >= MIN_LOGGABLE_FOCUS_SECONDS
                    ? `${formatFocusMinutes(Math.round(elapsedSeconds / 60))} ready to log`
                    : 'No alarms or ticking sounds'}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <StitchButton
              type="button"
              size="sm"
              onClick={handleStartOrPause}
              aria-label={running ? 'Pause focus timer' : 'Start focus timer'}
            >
              {running ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>{elapsedSeconds > 0 && remainingSeconds > 0 ? 'Resume' : 'Start'}</span>
                </>
              )}
            </StitchButton>

            <StitchButton
              type="button"
              size="sm"
              variant="secondary"
              onClick={handleReset}
              aria-label="Reset focus timer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </StitchButton>
          </div>
        </div>

        <StitchProgressTrack
          value={progressPct}
          tone={justCompleted ? 'secondary' : 'primary'}
          label="Focus timer progress"
        />

        {(justCompleted || (!running && elapsedSeconds >= MIN_LOGGABLE_FOCUS_SECONDS)) && (
          <StitchButton
            type="button"
            size="sm"
            variant="secondary"
            disabled={saving}
            onClick={() => void handleSaveCurrentSession()}
            className="w-full"
          >
            <CheckCircle2 className="w-4 h-4 text-[var(--c-secondary)]" />
            <span>
              {saving
                ? 'Saving...'
                : `Log ${formatFocusMinutes(
                    Math.max(1, Math.round((remainingSeconds === 0 ? totalPresetSeconds : elapsedSeconds) / 60))
                  )} to Today`}
            </span>
          </StitchButton>
        )}
      </div>

      {/* Planned vs. Actual Gentle Reflection */}
      {plannedVsActual && (
        <div className="rounded-[14px] bg-[var(--c-soft)]/70 border border-[var(--c-border)] p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-extrabold">
            <span className="text-[var(--c-tertiary)]">Planned vs. Actual</span>
            <span className="tabular-numbers text-[var(--c-secondary)]">
              {formatFocusMinutes(plannedVsActual.actualMinutes)} focused ·{' '}
              {formatFocusMinutes(plannedVsActual.plannedMinutes)} planned
            </span>
          </div>
          <p className="text-[11px] font-semibold text-[var(--c-muted)] leading-relaxed">
            {plannedVsActual.summary}
          </p>

          {sessions.length > 0 && (
            <ul className="space-y-1 pt-1.5 border-t border-[var(--c-border)]">
              {sessions.slice(0, 4).map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between gap-2 text-[11px] font-bold text-[var(--c-tertiary)]"
                >
                  <span className="truncate">
                    • {s.label}{' '}
                    <span className="text-[var(--c-muted)] tabular-numbers">
                      ({formatFocusMinutes(Math.max(1, Math.round(s.durationSeconds / 60)))})
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSession(s.id)}
                    aria-label={`Remove focus session ${s.label}`}
                    className="p-1 text-[var(--c-muted)] hover:text-[var(--c-alert)] cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </StitchCard>
  );
};
