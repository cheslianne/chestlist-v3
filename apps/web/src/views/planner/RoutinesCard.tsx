import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { Icon3D, StitchButton, TactileCheckButton, type Icon3DName } from '../../components/ui';
import {
  addRoutineItem,
  createRoutine,
  deleteRoutine,
  deleteRoutineItem,
  fetchRoutines,
  setRoutineItemDone,
  updateRoutine,
} from '../../services/planner';
import type { Routine } from '@chestlist/domain/types';
import {
  DEFAULT_READING_PAGES,
  MAX_READING_PAGES,
  missingSuggestedSteps,
  routineKindOf,
} from '@chestlist/domain/routineSuggestions';
import { springSoft, stagger } from '../../lib/motion';
import { cn } from '../../lib/cn';

const ICONS: Record<string, Icon3DName> = {
  sun: 'sun',
  moon: 'crescent-moon',
  star: 'glowing-star',
  heart: 'cherry-blossom',
  book: 'books',
  drop: 'droplet',
  leaf: 'herb',
  cup: 'hot-beverage',
};
const TINTS = [
  'var(--c-primary)',
  'var(--c-secondary)',
  'var(--c-water)',
  'var(--c-sticky-border)',
];

/**
 * Planner › Routines (ADR-056): tiles with a big count, like a lists app. Tap a tile to tick
 * its steps for the day, add or remove steps, or rename it.
 */
export const RoutinesCard: React.FC<{ date: string; showToast?: (m: string) => void }> = ({
  date,
  showToast,
}) => {
  const qc = useQueryClient();
  const key = ['routines', date] as const;
  const q = useQuery({ queryKey: key, queryFn: () => fetchRoutines(date) });
  const [openId, setOpenId] = useState<string | null>(null);
  const [newStep, setNewStep] = useState('');
  const [pages, setPages] = useState(String(DEFAULT_READING_PAGES));
  const addSuggested = useMutation({
    mutationFn: async (v: { routineId: string; steps: string[] }) => {
      // One at a time keeps them in this order.
      for (const title of v.steps) await addRoutineItem(v.routineId, title);
    },
    onSuccess: (_d, v) => {
      showToast?.(
        `Added ${v.steps.length} step${v.steps.length === 1 ? '' : 's'}. Edit any of them anytime.`
      );
      void refresh();
    },
    onError: () => {
      showToast?.('Some steps did not save. Try again.');
      void refresh();
    },
  });
  const [renaming, setRenaming] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState('star');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const fail = (m: string) => () => showToast?.(m);

  const tick = useMutation({
    mutationFn: (v: { itemId: string; done: boolean }) =>
      setRoutineItemDone(v.itemId, date, v.done),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Routine[]>(key);
      qc.setQueryData<Routine[]>(key, (list) =>
        list?.map((r) => ({
          ...r,
          items: r.items.map((i) => (i.id === v.itemId ? { ...i, done: v.done } : i)),
        }))
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev);
      showToast?.('Could not save that tick. Try again.');
    },
    onSettled: refresh,
  });
  const addStep = useMutation({
    mutationFn: (v: { routineId: string; title: string }) => addRoutineItem(v.routineId, v.title),
    onSuccess: () => {
      setNewStep('');
      void refresh();
    },
    onError: fail('Could not add the step. Try again.'),
  });
  const removeStep = useMutation({
    mutationFn: deleteRoutineItem,
    onSuccess: refresh,
    onError: fail('Could not delete the step.'),
  });
  const rename = useMutation({
    mutationFn: (v: { id: string; name: string }) => updateRoutine(v.id, { name: v.name }),
    onSuccess: () => {
      setRenaming(null);
      void refresh();
    },
    onError: fail('Could not rename the routine.'),
  });
  const create = useMutation({
    mutationFn: () => createRoutine(newName.trim(), newIcon),
    onSuccess: () => {
      setAdding(false);
      setNewName('');
      void refresh();
    },
    onError: fail('Could not add the routine.'),
  });
  const remove = useMutation({
    mutationFn: deleteRoutine,
    onSuccess: () => {
      setOpenId(null);
      setConfirmDelete(null);
      void refresh();
    },
    onError: fail('Could not delete the routine.'),
  });

  const routines = q.data ?? [];
  const open = routines.find((r) => r.id === openId) ?? null;

  return (
    <section aria-labelledby="routines-heading" className="space-y-3">
      <h2 id="routines-heading" className="font-display text-[19px] text-[var(--c-tertiary)]">
        Routines
      </h2>

      {q.isLoading && (
        <p role="status" className="text-[13px] font-semibold text-[var(--c-muted)]">
          Loading your routines…
        </p>
      )}
      {q.isError && (
        <p role="alert" className="text-[13px] font-semibold text-[var(--c-alert)]">
          Couldn&rsquo;t load your routines.{' '}
          <button
            type="button"
            className="underline cursor-pointer"
            onClick={() => void q.refetch()}
          >
            Try again
          </button>
        </p>
      )}

      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {routines.map((r, i) => {
          const done = r.items.filter((x) => x.done).length;
          const total = r.items.length;
          const complete = total > 0 && done === total;
          const tint = TINTS[i % TINTS.length];
          return (
            <motion.li
              key={r.id}
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ ...springSoft, delay: stagger(i, 0.06) }}
              className="relative"
            >
              <button
                type="button"
                onClick={() => setOpenId((cur) => (cur === r.id ? null : r.id))}
                aria-expanded={openId === r.id}
                aria-label={total ? `${done}/${total} ${r.name}, steps done` : `0 ${r.name}, no steps yet`}
                className={cn(
                  'sk-card sk-press relative flex h-[112px] w-full flex-col justify-between overflow-hidden rounded-[22px] border p-4 text-left cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
                  openId === r.id && 'ring-2 ring-[var(--c-primary)]/50'
                )}
                style={{
                  backgroundImage: `linear-gradient(135deg, color-mix(in srgb, ${tint} 30%, var(--c-card-pure)), color-mix(in srgb, ${tint} 12%, var(--c-card)))`,
                }}
              >
                <span className="flex items-start justify-between">
                  <Icon3D name={ICONS[r.icon] ?? 'glowing-star'} size={36} />
                  <span className="text-[30px] font-extrabold leading-none text-[var(--c-tertiary)] tabular">
                    {total ? `${done}/${total}` : '0'}
                  </span>
                </span>{' '}
                <span className="flex items-center gap-1.5 pr-9 text-[15px] font-extrabold leading-tight text-[var(--c-tertiary)] sm:pr-16">
                  <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{r.name}</span>
                  {complete && (
                    <motion.span
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--c-secondary)] text-[var(--c-on-secondary)]"
                      aria-hidden="true"
                    >
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </motion.span>
                  )}
                </span>
              </button>
              {/* A visible way in to change the steps (Dec 22); the card itself also opens. */}
              <button
                type="button"
                onClick={() => setOpenId(r.id)}
                aria-label={`Edit ${r.name}`}
                className="absolute bottom-3 right-3 inline-flex h-9 w-9 items-center justify-center gap-1 rounded-full border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] text-[12px] sm:w-auto sm:px-3 font-extrabold text-[var(--c-tertiary)] cursor-pointer hover:bg-[var(--c-soft)] outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Edit</span>
              </button>
            </motion.li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="sk-press flex h-[112px] w-full flex-col items-center justify-center gap-1 rounded-[22px] border-2 border-dashed border-[var(--c-border-strong)] text-[14px] font-extrabold text-[var(--c-muted)] cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
            New routine
          </button>
        </li>
      </ul>

      <AnimatePresence initial={false}>
        {adding && (
          <motion.form
            key="new"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (newName.trim()) create.mutate();
            }}
            className="sk-card overflow-hidden rounded-[20px] border bg-[var(--c-card)] p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="new-routine-name" className="sr-only">
                Routine name
              </label>
              <input
                id="new-routine-name"
                autoFocus
                maxLength={40}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Sunday reset, Study warm-up"
                className="chest-input min-w-0 flex-1 px-3.5 py-2.5 text-[14px]"
              />
              <div role="radiogroup" aria-label="Icon" className="flex gap-1">
                {Object.entries(ICONS).map(([k, name]) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={newIcon === k}
                    aria-label={k}
                    onClick={() => setNewIcon(k)}
                    className={cn(
                      'flex h-10 w-10 items-center justify-center rounded-[12px] cursor-pointer',
                      newIcon === k ? 'sk-raised' : 'opacity-60'
                    )}
                  >
                    <Icon3D name={name} size={24} />
                  </button>
                ))}
              </div>
              <StitchButton type="submit" disabled={!newName.trim() || create.isPending}>
                Add
              </StitchButton>
              <StitchButton type="button" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </StitchButton>
            </div>
          </motion.form>
        )}

        {open && (
          <motion.div
            key={open.id}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={springSoft}
            className="sk-card rounded-[20px] border bg-[var(--c-card)] p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              {renaming === open.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (nameDraft.trim()) rename.mutate({ id: open.id, name: nameDraft.trim() });
                  }}
                >
                  <label htmlFor="rename-routine" className="sr-only">
                    New name
                  </label>
                  <input
                    id="rename-routine"
                    autoFocus
                    maxLength={40}
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    className="chest-input min-w-0 flex-1 px-3 py-2 text-[14px]"
                  />
                  <StitchButton type="submit" size="sm">
                    Save
                  </StitchButton>
                </form>
              ) : (
                <h3 className="text-[16px] font-extrabold text-[var(--c-tertiary)]">{open.name}</h3>
              )}
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  aria-label={`Rename ${open.name}`}
                  onClick={() => {
                    setRenaming(open.id);
                    setNameDraft(open.name);
                  }}
                  className="rounded-[10px] p-2 text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${open.name}`}
                  onClick={() => setConfirmDelete(open.id)}
                  className="rounded-[10px] p-2 text-[var(--c-muted)] hover:bg-[var(--c-alert-soft)] hover:text-[var(--c-alert)] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {confirmDelete === open.id && (
              <div
                role="alertdialog"
                aria-label="Delete routine"
                className="mb-3 flex flex-wrap items-center gap-2 rounded-[14px] bg-[var(--c-alert-soft)] p-3"
              >
                <p className="flex-1 text-[13px] font-semibold text-[var(--c-tertiary)]">
                  Delete {open.name} and its steps? Its past ticks go too.
                </p>
                <StitchButton
                  size="sm"
                  onClick={() => remove.mutate(open.id)}
                  className="bg-[var(--c-alert)]"
                >
                  Delete
                </StitchButton>
                <StitchButton size="sm" variant="outlined" onClick={() => setConfirmDelete(null)}>
                  Keep it
                </StitchButton>
              </div>
            )}

            {(() => {
              const kind = routineKindOf(open);
              if (!kind) return null;
              const pageCount = Number(pages) || DEFAULT_READING_PAGES;
              const missing = missingSuggestedSteps(
                kind,
                open.items.map((i) => i.title),
                pageCount
              );
              if (missing.length === 0) return null;
              return (
                <div className="mb-4 rounded-[16px] border border-dashed border-[var(--c-border-strong)] bg-[var(--c-card-pure)] p-3.5">
                  <p className="flex items-center gap-1.5 text-[13px] font-extrabold text-[var(--c-tertiary)]">
                    <Sparkles className="h-4 w-4 text-[var(--c-primary-ink)]" aria-hidden="true" />
                    Suggested steps
                  </p>
                  <ul className="mt-2 space-y-1 text-[13px] font-semibold text-[var(--c-tertiary)]">
                    {missing.map((m) => (
                      <li key={m} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--c-primary)]"
                        />
                        {m}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    {missing.some((m) => m.startsWith('Read a book')) && (
                      <label className="flex flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
                        Pages to read
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={MAX_READING_PAGES}
                          value={pages}
                          onChange={(e) => setPages(e.target.value)}
                          className="chest-input w-24 px-3 py-2 text-[14px] tabular-numbers"
                        />
                      </label>
                    )}
                    <StitchButton
                      type="button"
                      size="sm"
                      disabled={addSuggested.isPending}
                      onClick={() => addSuggested.mutate({ routineId: open.id, steps: missing })}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add {missing.length === 1 ? 'this step' : `these ${missing.length} steps`}
                    </StitchButton>
                  </div>
                </div>
              );
            })()}

            {open.items.length === 0 ? (
              <p className="mb-3 text-[13px] font-semibold text-[var(--c-muted)]">
                No steps yet. Add your first one below.
              </p>
            ) : (
              <ul className="mb-3 space-y-2">
                {open.items.map((it, i) => (
                  <motion.li
                    key={it.id}
                    layout
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ ...springSoft, delay: stagger(i, 0.03) }}
                    className="flex items-center gap-3 rounded-[14px] bg-[var(--c-card-pure)] px-3 py-2 sk-elevated"
                  >
                    <TactileCheckButton
                      size="sm"
                      checked={it.done}
                      onCheckedChange={(v) => tick.mutate({ itemId: it.id, done: v })}
                      label={`Mark ${it.title} ${it.done ? 'not done' : 'done'}`}
                    />
                    <span
                      className={cn(
                        'min-w-0 flex-1 text-[14px] font-bold [overflow-wrap:anywhere]',
                        it.done ? 'line-through text-[var(--c-muted)]' : 'text-[var(--c-tertiary)]'
                      )}
                    >
                      {it.title}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${it.title}`}
                      onClick={() => removeStep.mutate(it.id)}
                      className="rounded-[8px] p-1.5 text-[var(--c-muted)] hover:text-[var(--c-alert)] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </motion.li>
                ))}
              </ul>
            )}

            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (newStep.trim()) addStep.mutate({ routineId: open.id, title: newStep.trim() });
              }}
            >
              <label htmlFor="new-routine-step" className="sr-only">
                Add a step to {open.name}
              </label>
              <input
                id="new-routine-step"
                maxLength={80}
                value={newStep}
                onChange={(e) => setNewStep(e.target.value)}
                placeholder="Add a step…"
                className="chest-input min-w-0 flex-1 px-3.5 py-2.5 text-[14px]"
              />
              <StitchButton type="submit" disabled={!newStep.trim() || addStep.isPending}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add</span>
              </StitchButton>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
