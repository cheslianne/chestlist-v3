import React, { useState } from 'react';
import { CalendarClock, Check, Pencil, Star, Trash2 } from 'lucide-react';
import { PRIORITY_META } from '@chestlist/domain/planner';
import { TASK_CATEGORIES, taskDay } from '@chestlist/domain/taskList';
import type { PlannerTask, TaskPriority } from '@chestlist/domain/types';
import { StitchButton } from './ui';
import { cn } from '../lib/cn';

export type TaskPatch = Partial<
  Pick<
    PlannerTask,
    'title' | 'priority' | 'estimatedMinutes' | 'category' | 'scheduledDate' | 'dueDate'
  >
>;

interface TaskRowProps {
  task: PlannerTask;
  onToggleDone: (task: PlannerTask) => void;
  onToggleStar: (task: PlannerTask) => void;
  onSave: (task: PlannerTask, patch: TaskPatch) => Promise<boolean>;
  onDelete: (task: PlannerTask) => void;
  /** Overdue list: "Dec 15 · 1 day ago". */
  overdueText?: string;
  /** Overdue list: one tap moves the task to today. */
  onMoveToToday?: (task: PlannerTask) => void;
}

/** One task in the shared task list (ADR-046): Top 3 star, checkbox, chips, inline edit. */
export const TaskRow: React.FC<TaskRowProps> = ({
  task,
  onToggleDone,
  onToggleStar,
  onSave,
  onDelete,
  overdueText,
  onMoveToToday,
}) => {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [estimate, setEstimate] = useState(String(task.estimatedMinutes ?? ''));
  const [category, setCategory] = useState(task.category || 'General');
  const [day, setDay] = useState(taskDay(task) ?? '');

  const done = task.status === 'done';
  const pMeta = PRIORITY_META[task.priority];
  const categories = TASK_CATEGORIES.includes(category as (typeof TASK_CATEGORIES)[number])
    ? TASK_CATEGORIES
    : [...TASK_CATEGORIES, category];

  const startEdit = () => {
    setTitle(task.title);
    setPriority(task.priority);
    setEstimate(String(task.estimatedMinutes ?? ''));
    setCategory(task.category || 'General');
    setDay(taskDay(task) ?? '');
    setEditing(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    const minutes = Number(estimate);
    const ok = await onSave(task, {
      title: trimmed,
      priority,
      category,
      estimatedMinutes: estimate.trim() ? Math.max(5, Math.min(360, minutes || 30)) : null,
      scheduledDate: day || null,
      dueDate: day || null,
    });
    setSaving(false);
    if (ok) setEditing(false);
  };

  if (editing) {
    return (
      <li className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-primary-btn)] p-3">
        <form onSubmit={(e) => void save(e)} className="space-y-2">
          <input
            type="text"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Edit task title"
            maxLength={220}
            className="w-full chest-input px-3 py-2 text-xs font-bold"
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Edit task priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="chest-input px-2.5 py-1.5 text-xs"
            >
              <option value="very_high">Very High</option>
              <option value="high">High Priority</option>
              <option value="medium">Medium</option>
              <option value="low">Low / Anytime</option>
            </select>
            <select
              aria-label="Edit task category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="chest-input px-2.5 py-1.5 text-xs"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={5}
              max={360}
              value={estimate}
              onChange={(e) => setEstimate(e.target.value)}
              aria-label="Edit estimated minutes"
              placeholder="min"
              className="w-20 chest-input px-2.5 py-1.5 text-xs tabular-numbers"
            />
            <input
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
              aria-label="Edit task date"
              className="chest-input px-2.5 py-1.5 text-xs tabular-numbers"
            />
            <div className="flex items-center gap-1.5 ml-auto">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-2.5 py-1.5 rounded-[9px] text-xs font-bold text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer"
              >
                Cancel
              </button>
              <StitchButton type="submit" size="sm" disabled={saving || !title.trim()}>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{saving ? 'Saving...' : 'Save'}</span>
              </StitchButton>
            </div>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3 py-2.5 flex items-center justify-between gap-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <label className="shrink-0 inline-flex items-center justify-center w-7 h-7 -m-1 cursor-pointer">
          <input
            type="checkbox"
            checked={done}
            onChange={() => onToggleDone(task)}
            aria-label={`${done ? 'Mark not done' : 'Mark done'}: ${task.title}`}
            className="w-[18px] h-[18px] rounded-[5px] accent-[var(--c-primary-btn)] cursor-pointer"
          />
        </label>
        <div className="min-w-0">
          <p
            className={cn(
              'text-xs font-extrabold break-words [overflow-wrap:anywhere]',
              done ? 'line-through text-[var(--c-muted)]' : 'text-[var(--c-tertiary)]'
            )}
          >
            {task.title}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
            <span
              className="text-[12px] font-extrabold px-2 py-0.5 rounded-full"
              style={{ backgroundColor: pMeta.softBg, color: pMeta.inkColor }}
            >
              {pMeta.shortLabel}
            </span>
            {task.category && (
              <span className="text-[12px] font-bold px-2 py-0.5 rounded-full bg-[var(--c-soft)] text-[var(--c-tertiary)]">
                {task.category}
              </span>
            )}
            {task.estimatedMinutes ? (
              <span className="text-[12px] font-bold text-[var(--c-muted)] tabular-numbers">
                {task.estimatedMinutes}m
              </span>
            ) : null}
            {overdueText && (
              <span className="text-[12px] font-bold text-[var(--c-muted)] tabular-numbers">
                {overdueText}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {onMoveToToday && !done && (
          <button
            type="button"
            onClick={() => onMoveToToday(task)}
            aria-label={`Move to today: ${task.title}`}
            title="Move to today"
            className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-primary-ink)] hover:bg-[var(--c-primary-soft)]/60 cursor-pointer transition-colors"
          >
            <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={() => onToggleStar(task)}
          aria-label={`${task.isTopThree ? 'Remove from Top 3' : 'Add to Top 3'}: ${task.title}`}
          aria-pressed={task.isTopThree}
          title={task.isTopThree ? 'Remove from Top 3' : 'Add to Top 3'}
          className={cn(
            'p-1.5 rounded-[8px] cursor-pointer transition-colors',
            task.isTopThree
              ? 'text-[var(--c-primary-ink)] bg-[var(--c-primary-soft)]'
              : 'text-[var(--c-muted)] hover:bg-[var(--c-soft)]'
          )}
        >
          <Star
            className="w-3.5 h-3.5"
            fill={task.isTopThree ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          onClick={startEdit}
          aria-label={`Edit task: ${task.title}`}
          title="Edit task"
          className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-primary-ink)] hover:bg-[var(--c-primary-soft)]/60 cursor-pointer transition-colors"
        >
          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onDelete(task)}
          aria-label={`Delete task: ${task.title}`}
          title="Delete task"
          className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
};
