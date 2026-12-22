import React, { useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  ImageUp,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';

import { motion, useReducedMotion } from 'motion/react';
import { Icon3D, StitchButton, StitchCard, type Icon3DName } from '../../components/ui';
import { springPop } from '../../lib/motion';
import { cn } from '../../lib/cn';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  ACHIEVEMENT_KINDS,
  achievementKindInfo,
  MAX_ACHIEVEMENT_NOTE,
  MAX_ACHIEVEMENT_TITLE,
  normalizeProofUrl,
} from '@chestlist/domain/achievementsCravings';
import {
  listAchievements,
  removeAchievement,
  removeAchievementPhoto,
  saveAchievement,
  uploadAchievementPhoto,
  type AchievementDraft,
} from '../../services/extras';
import { compressMemoryPhotoFile } from '../../lib/photoCompress';

/** What the form decided about the proof photo. */
type PhotoChange =
  | { kind: 'keep' }
  | { kind: 'remove' }
  | { kind: 'set'; blob: Blob; dataUrl: string; byteSize: number };
import type { Achievement, AchievementKind } from '@chestlist/domain/types';

/** 3D object that stands on the shelf for each kind (ADR-058). */
const KIND_ICON: Record<AchievementKind, Icon3DName> = {
  certificate: 'memo',
  course: 'graduation-cap',
  milestone: 'glowing-star',
  award: 'trophy',
  other: 'sports-medal',
};

const shortDay = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** One year's shelf: items stand on the wood with a paper tag; tapping jumps to the card. */
const TrophyShelf: React.FC<{ items: Achievement[]; onPick: (id: string) => void }> = ({ items, onPick }) => {
  const reduce = useReducedMotion();
  return (
    <div className="relative overflow-x-auto">
      <div className="sk-shelf absolute left-0 right-0 top-[84px] min-w-full" aria-hidden="true" />
      <ul className="relative flex items-start gap-4 sm:gap-6 px-3 pt-2 pb-1" aria-label="Trophy shelf">
        {items.map((a, i) => (
          <li key={a.id} className="shrink-0 w-[92px]">
            <motion.button
              type="button"
              onClick={() => onPick(a.id)}
              aria-label={`${a.title}, ${shortDay(a.achievedOn)}, ${achievementKindInfo(a.kind).label}`}
              initial={reduce ? false : { y: -26, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ ...springPop, delay: 0.06 * i }}
              whileHover={reduce ? undefined : { y: -6, rotate: [0, -4, 4, 0] }}
              whileTap={{ scale: 0.94 }}
              className="w-full flex flex-col items-center cursor-pointer rounded-[12px] outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
            >
              <span className="relative h-[84px] flex items-end">
                <Icon3D name={KIND_ICON[a.kind] ?? 'sports-medal'} size={60} />
                <span
                  aria-hidden="true"
                  className="absolute left-1/2 -translate-x-1/2 -bottom-1 w-10 h-2 rounded-full"
                  style={{ background: 'radial-gradient(closest-side, var(--c-shadow), transparent)' }}
                />
              </span>
              <span aria-hidden="true" className="w-px h-4 mt-3 bg-[var(--c-border-strong)]" />
              <span className="w-full rounded-[4px] bg-[var(--sk-paper)] px-1.5 py-1 shadow-xs rotate-[-1.5deg] origin-top">
                <span className="block text-[11px] font-extrabold text-[var(--c-tertiary)] leading-tight line-clamp-2">
                  {a.title}
                </span>{' '}
                <span className="block font-hand text-[14px] leading-none text-[var(--c-muted)] mt-0.5">
                  {shortDay(a.achievedOn)}
                </span>
              </span>
            </motion.button>
          </li>
        ))}
      </ul>
    </div>
  );
};

const inputClass =
  'h-9 w-full min-w-0 rounded-[11px] border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] px-3 text-sm font-semibold text-[var(--c-tertiary)]';

function emptyDraft(): AchievementDraft {
  return {
    title: '',
    kind: 'certificate',
    achievedOn: getManilaDateString(),
    proofUrl: '',
    note: '',
  };
}

function formatDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Add / edit form. Top-level so it keeps its state while typing. */
const AchievementForm: React.FC<{
  initial: AchievementDraft;
  initialPhotoUrl?: string | null;
  submitLabel: string;
  onSubmit: (draft: AchievementDraft, photo: PhotoChange) => Promise<void>;
  onCancel: () => void;
}> = ({ initial, initialPhotoUrl = null, submitLabel, onSubmit, onCancel }) => {
  const [draft, setDraft] = useState<AchievementDraft>(initial);
  const [photo, setPhoto] = useState<PhotoChange>({ kind: 'keep' });
  const [photoBusy, setPhotoBusy] = useState(false);
  const previewUrl =
    photo.kind === 'set' ? photo.dataUrl : photo.kind === 'remove' ? null : initialPhotoUrl;

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoBusy(true);
    setError(null);
    try {
      const c = await compressMemoryPhotoFile(file);
      setPhoto({ kind: 'set', blob: c.fullBlob, dataUrl: c.fullDataUrl, byteSize: c.byteSize });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that photo.');
    } finally {
      setPhotoBusy(false);
    }
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = getManilaDateString();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) return setError('Give it a name, like "Google UX Certificate".');
    if (normalizeProofUrl(draft.proofUrl) === 'invalid')
      return setError('The link must start with https://');
    setSaving(true);
    setError(null);
    try {
      await onSubmit(
        {
          ...draft,
          title: draft.title.trim(),
          proofUrl: draft.proofUrl?.trim() || null,
        },
        photo
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Please try again.');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-1">
        <label htmlFor="ach-title" className="text-xs font-extrabold text-[var(--c-tertiary)]">
          What did you achieve?
        </label>
        <input
          id="ach-title"
          autoFocus
          className={inputClass}
          maxLength={MAX_ACHIEVEMENT_TITLE}
          placeholder="e.g. Google UX Design Certificate"
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
      </div>
      <fieldset className="space-y-1.5">
        <legend className="text-xs font-extrabold text-[var(--c-tertiary)]">Type</legend>
        <div className="flex flex-wrap gap-1.5">
          {ACHIEVEMENT_KINDS.map((k) => (
            <button
              key={k.key}
              type="button"
              aria-pressed={draft.kind === k.key}
              onClick={() => setDraft({ ...draft, kind: k.key })}
              className={cn(
                'h-9 rounded-full px-3 text-xs font-extrabold border cursor-pointer',
                draft.kind === k.key
                  ? 'bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)] border-transparent'
                  : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border)] hover:bg-[var(--c-soft)]'
              )}
            >
              <span aria-hidden="true">{k.emoji}</span> {k.label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label htmlFor="ach-date" className="text-xs font-extrabold text-[var(--c-tertiary)]">
            Date
          </label>
          <input
            id="ach-date"
            type="date"
            max={today}
            className={inputClass}
            value={draft.achievedOn}
            onChange={(e) => setDraft({ ...draft, achievedOn: e.target.value || today })}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="ach-link" className="text-xs font-extrabold text-[var(--c-tertiary)]">
            Proof link (optional)
          </label>
          <input
            id="ach-link"
            type="url"
            inputMode="url"
            className={inputClass}
            placeholder="https://…"
            value={draft.proofUrl ?? ''}
            onChange={(e) => setDraft({ ...draft, proofUrl: e.target.value })}
          />
        </div>
      </div>
      <div className="space-y-1">
        <label htmlFor="ach-note" className="text-xs font-extrabold text-[var(--c-tertiary)]">
          Note (optional)
        </label>
        <textarea
          id="ach-note"
          rows={2}
          maxLength={MAX_ACHIEVEMENT_NOTE}
          className={cn(inputClass, 'h-auto py-2 resize-none')}
          placeholder="How it felt, what it took…"
          value={draft.note}
          onChange={(e) => setDraft({ ...draft, note: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <p id="ach-photo-label" className="text-xs font-extrabold text-[var(--c-tertiary)]">
          Proof photo (optional)
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {previewUrl && (
            <span className="relative inline-block">
              <img
                src={previewUrl}
                alt="Proof photo preview"
                className="h-20 w-20 rounded-[10px] border border-[var(--c-border)] object-cover"
              />
              <button
                type="button"
                onClick={() => setPhoto({ kind: 'remove' })}
                aria-label="Remove proof photo"
                className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] text-[var(--c-tertiary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          )}
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[11px] border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] px-3 text-xs font-extrabold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] focus-within:ring-[3px] focus-within:ring-[var(--ring-focus)]">
            {photoBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ImageUp className="h-4 w-4" aria-hidden="true" />
            )}
            {previewUrl ? 'Change photo' : 'Upload a photo'}
            <input
              type="file"
              accept="image/*"
              aria-labelledby="ach-photo-label"
              className="sr-only"
              disabled={photoBusy}
              onChange={(e) => {
                void pickPhoto(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          <span className="text-[12px] font-semibold text-[var(--c-muted)]">
            A certificate, medal or moment. Only you can see it.
          </span>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-xs font-bold text-[var(--c-alert)]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <StitchButton type="submit" disabled={saving || photoBusy}>
          {saving ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Trophy className="w-4 h-4" aria-hidden="true" />
          )}
          {saving ? 'Saving…' : submitLabel}
        </StitchButton>
        <StitchButton type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </StitchButton>
      </div>
    </form>
  );
};

export const AchievementsView: React.FC<{ showToast?: (m: string) => void }> = ({ showToast }) => {
  const [reloadKey, setReloadKey] = useState(0);
  const [result, setResult] = useState<{
    key: number;
    list: Achievement[] | null;
    error: string | null;
  } | null>(null);
  const [mode, setMode] = useState<{ kind: 'add' } | { kind: 'edit'; item: Achievement } | null>(
    null
  );
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    let ignore = false;
    const key = reloadKey;
    listAchievements()
      .then((list) => !ignore && setResult({ key, list, error: null }))
      .catch(
        (err: unknown) =>
          !ignore &&
          setResult({
            key,
            list: null,
            error: err instanceof Error ? err.message : 'Could not load your achievements.',
          })
      );
    return () => {
      ignore = true;
    };
  }, [reloadKey]);

  const current = result?.key === reloadKey ? result : null;
  const list = current?.list ?? null;
  const byYear = useMemo(() => {
    const groups = new Map<string, Achievement[]>();
    for (const a of list ?? [])
      groups.set(a.achievedOn.slice(0, 4), [...(groups.get(a.achievedOn.slice(0, 4)) ?? []), a]);
    return [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [list]);

  const handleSave = async (draft: AchievementDraft, photo: PhotoChange) => {
    const editing = mode?.kind === 'edit' ? mode.item.id : undefined;
    const saved = await saveAchievement(draft, editing);
    try {
      if (photo.kind === 'set') await uploadAchievementPhoto(saved.id, photo);
      else if (photo.kind === 'remove' && editing) await removeAchievementPhoto(saved.id);
    } catch (err) {
      // The achievement itself is saved; only the photo failed.
      setMode(null);
      setReloadKey((k) => k + 1);
      showToast?.(
        err instanceof Error
          ? `Saved, but the photo didn't upload: ${err.message}`
          : "Saved, but the photo didn't upload. Try adding it again."
      );
      return;
    }
    setMode(null);
    setReloadKey((k) => k + 1);
    showToast?.(
      editing ? 'Achievement updated.' : `🏅 "${draft.title.trim()}" added to your shelf!`
    );
  };

  const handleDelete = async (a: Achievement) => {
    try {
      await removeAchievement(a.id);
      setConfirmDelete(null);
      setReloadKey((k) => k + 1);
      showToast?.('Achievement removed.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not remove that achievement.');
    }
  };

  return (
    <div className="space-y-5">
      <StitchCard className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[21px] text-[var(--c-tertiary)] flex items-center gap-2">
              <Icon3D name="trophy" size={30} />
              Achievements
            </h2>
            <p className="text-[12px] font-semibold text-[var(--c-muted)]">
              Certificates, courses and milestones. They all show up in your Wrapped.
            </p>
          </div>
          {!mode && (
            <StitchButton onClick={() => setMode({ kind: 'add' })}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add achievement
            </StitchButton>
          )}
        </div>
        {mode && (
          <div className="rounded-[14px] border border-[var(--c-border)] p-3">
            <AchievementForm
              key={mode.kind === 'edit' ? mode.item.id : 'new'}
              initial={
                mode.kind === 'edit'
                  ? {
                      title: mode.item.title,
                      kind: mode.item.kind,
                      achievedOn: mode.item.achievedOn,
                      proofUrl: mode.item.proofUrl ?? '',
                      note: mode.item.note,
                    }
                  : emptyDraft()
              }
              initialPhotoUrl={mode.kind === 'edit' ? (mode.item.proofPhotoUrl ?? null) : null}
              submitLabel={mode.kind === 'edit' ? 'Save changes' : 'Add to my shelf'}
              onSubmit={handleSave}
              onCancel={() => setMode(null)}
            />
          </div>
        )}
      </StitchCard>

      {current?.error ? (
        <StitchCard>
          <div role="alert" className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-bold text-[var(--c-alert)]">{current.error}</p>
            <StitchButton size="sm" variant="outlined" onClick={() => setReloadKey((k) => k + 1)}>
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Try again
            </StitchButton>
          </div>
        </StitchCard>
      ) : !list ? (
        <p
          role="status"
          className="flex items-center justify-center gap-2 py-10 text-xs font-semibold text-[var(--c-muted)]"
        >
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Loading your shelf…
        </p>
      ) : list.length === 0 ? (
        <StitchCard>
          <p className="text-sm font-semibold text-[var(--c-tertiary)]">
            Your shelf is empty for now.
          </p>
          <p className="text-xs font-semibold text-[var(--c-muted)] mt-1">
            Add your first one: a finished course, a certificate, or passing your capstone defense.
          </p>
        </StitchCard>
      ) : (
        byYear.map(([year, items]) => (
          <section key={year} className="space-y-2" aria-labelledby={`ach-year-${year}`}>
            <h3 id={`ach-year-${year}`} className="text-sm font-extrabold text-[var(--c-tertiary)]">
              {year} · {items.length} achievement{items.length === 1 ? '' : 's'}
            </h3>
            <StitchCard className="!pb-4">
              <TrophyShelf
                items={items}
                onPick={(id) => {
                  setHighlight(id);
                  document.getElementById(`ach-${id}`)?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
                  window.setTimeout(() => setHighlight((h) => (h === id ? null : h)), 1800);
                }}
              />
            </StitchCard>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {items.map((a) => {
                const info = achievementKindInfo(a.kind);
                return (
                  <li key={a.id} id={`ach-${a.id}`} className="scroll-mt-24">
                    <StitchCard
                      className={cn(
                        'h-full space-y-2 transition-shadow',
                        highlight === a.id && 'ring-2 ring-[var(--c-primary-btn)]'
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <Icon3D name={KIND_ICON[a.kind] ?? 'sports-medal'} size={36} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-extrabold text-[var(--c-tertiary)] break-words">
                            {a.title}
                          </p>
                          <p className="text-[12px] font-bold text-[var(--c-muted)]">
                            {info.label} · <span className="font-hand text-[15px] font-normal">{formatDate(a.achievedOn)}</span>
                          </p>
                        </div>
                      </div>
                      {a.note && (
                        <p className="text-xs font-semibold text-[var(--c-tertiary)] break-words">
                          {a.note}
                        </p>
                      )}
                      {a.proofPhotoUrl && (
                        <a
                          href={a.proofPhotoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open the proof photo for ${a.title}`}
                          className="block w-fit"
                        >
                          <img
                            src={a.proofPhotoUrl}
                            alt=""
                            loading="lazy"
                            className="h-24 w-auto max-w-full rounded-[10px] border border-[var(--c-border)] object-cover"
                          />
                        </a>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {a.proofUrl && (
                          <a
                            href={a.proofUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-extrabold text-[var(--c-primary-ink)] underline underline-offset-2"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            View proof
                          </a>
                        )}
                        <span className="flex-1" />
                        {confirmDelete === a.id ? (
                          <>
                            <span className="text-[12px] font-bold text-[var(--c-tertiary)]">
                              Remove?
                            </span>
                            <StitchButton
                              size="sm"
                              variant="outlined"
                              onClick={() => void handleDelete(a)}
                            >
                              Yes, remove
                            </StitchButton>
                            <StitchButton
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmDelete(null)}
                            >
                              Keep
                            </StitchButton>
                          </>
                        ) : (
                          <>
                            <StitchButton
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit ${a.title}`}
                              onClick={() => setMode({ kind: 'edit', item: a })}
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </StitchButton>
                            <StitchButton
                              size="sm"
                              variant="ghost"
                              aria-label={`Remove ${a.title}`}
                              onClick={() => setConfirmDelete(a.id)}
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </StitchButton>
                          </>
                        )}
                      </div>
                    </StitchCard>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  );
};
