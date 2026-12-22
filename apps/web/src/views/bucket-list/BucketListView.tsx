import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Camera, PiggyBank } from 'lucide-react';
import {
  ConfirmDeleteButton,
  StitchButton,
  StitchProgressTrack,
  TactileCheckButton,
} from '../../components/ui';
import { formatPHP, parsePesoToCentavos } from '@chestlist/domain/money';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  BUCKET_CATEGORIES,
  BUCKET_CATEGORY_LABEL,
  type BucketCategory,
  type BucketItem,
} from '@chestlist/domain/pursuits';
import type { SavingsGoal } from '@chestlist/domain/types';
import {
  addBucketItem,
  deleteBucketItem,
  fetchBucket,
  removeBucketPhoto,
  updateBucketItem,
  uploadBucketPhoto,
} from '../../services/pursuits';
import { compressMemoryPhotoFile } from '../../lib/photoCompress';
import { springSoft } from '../../lib/motion';
import { cn } from '../../lib/cn';

const BUCKET_KEY = ['bucket-list'] as const;
const savedIn = (g: SavingsGoal) => Math.max(0, g.deposits.reduce((s, d) => s + d.amountCentavos, 0));

/**
 * Bucket list (ADR-064), its own space in the sidebar: things she wants to do in life. An item with a cost can
 * be tied to a savings jar; ticking one off asks for a photo, and done items show as polaroids.
 */
export const BucketListView: React.FC<{
  savingsGoals?: SavingsGoal[];
  discreteMode?: boolean;
  showToast?: (message: string) => void;
}> = ({ savingsGoals = [], discreteMode = false, showToast }) => {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: BUCKET_KEY, queryFn: fetchBucket });
  const refresh = () => qc.invalidateQueries({ queryKey: BUCKET_KEY });
  const money = (c: number) => formatPHP(c, { discrete: discreteMode });
  const [filter, setFilter] = useState<'all' | BucketCategory>('all');
  const [photoFor, setPhotoFor] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const items = list.data ?? [];
  const open = items.filter((i) => !i.done && (filter === 'all' || i.category === filter));
  const done = items.filter((i) => i.done);
  const year = Number(getManilaDateString().slice(0, 4));

  const run = async (fn: () => Promise<unknown>, fail: string) => {
    try {
      await fn();
      await refresh();
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : fail);
    }
  };

  const pickPhoto = (id: string) => {
    setPhotoFor(id);
    fileRef.current?.click();
  };
  const onPhoto = async (file: File | undefined) => {
    const id = photoFor;
    if (fileRef.current) fileRef.current.value = '';
    if (!file || !id) return;
    await run(async () => {
      const c = await compressMemoryPhotoFile(file);
      await uploadBucketPhoto(id, { blob: c.fullBlob, dataUrl: c.fullDataUrl, byteSize: c.byteSize });
      showToast?.('Photo added.');
    }, 'Could not add the photo.');
    setPhotoFor(null);
  };

  return (
    <div className="space-y-5">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void onPhoto(e.target.files?.[0])}
      />
      <header>
        <h1 className="font-display text-[26px] leading-tight sm:text-[34px] text-[var(--c-tertiary)]">Bucket list</h1>
        <p className="text-[13px] font-semibold text-[var(--c-muted)]">
          {done.length} done{items.length ? ` of ${items.length}` : ''}. Tick one off and add a photo of the day.
        </p>
      </header>

      <AddBucketForm
        year={year}
        savingsGoals={savingsGoals}
        onAdd={(draft) => run(() => addBucketItem(draft), 'Could not add it.')}
      />

      <section aria-labelledby="bucket-todo" className="sk-card rounded-[24px] border bg-[var(--c-card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="bucket-todo" className="font-display text-[20px] text-[var(--c-tertiary)]">
            Still to do
          </h3>
          <div role="group" aria-label="Show category" className="flex flex-wrap gap-1">
            {(['all', ...BUCKET_CATEGORIES] as const).map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={filter === c}
                onClick={() => setFilter(c)}
                className={cn(
                  'min-h-9 rounded-full px-3 text-[12px] font-extrabold cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
                  filter === c ? 'bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)]' : 'bg-[var(--c-soft)] text-[var(--c-tertiary)]'
                )}
              >
                {c === 'all' ? 'All' : BUCKET_CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
        </div>

        {list.isLoading ? (
          <p className="mt-3 text-[13px] font-semibold text-[var(--c-muted)]">Loading your list…</p>
        ) : open.length === 0 ? (
          <p className="mt-3 text-[13px] font-semibold text-[var(--c-muted)]">
            {items.length === 0 ? 'Start with one thing you want to do someday.' : 'Nothing here in this category.'}
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--c-border)]">
            <AnimatePresence initial={false}>
              {open.map((item) => (
                <motion.li
                  key={item.id}
                  layout
                  transition={springSoft}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                >
                  <OpenItem
                    item={item}
                    jar={savingsGoals.find((g) => g.id === item.savingsGoalId) ?? null}
                    money={money}
                    onDone={() =>
                      void run(async () => {
                        await updateBucketItem(item.id, { done: true });
                        showToast?.(`You did it: ${item.title}. Add a photo when you're ready.`);
                      }, 'Could not tick it off.')
                    }
                    onDelete={() => void run(() => deleteBucketItem(item.id), 'Could not remove it.')}
                  />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </section>

      {done.length > 0 && (
        <section aria-labelledby="bucket-done" className="space-y-3">
          <h3 id="bucket-done" className="font-display text-[20px] text-[var(--c-tertiary)]">
            Done
          </h3>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {done.map((item, i) => (
              <motion.li
                key={item.id}
                initial={{ opacity: 0, y: 10, rotate: 0 }}
                animate={{ opacity: 1, y: 0, rotate: i % 2 === 0 ? -1.5 : 1.5 }}
                transition={springSoft}
                className="rounded-[6px] bg-[var(--c-card-pure)] p-2.5 pb-3 shadow-[0_6px_16px_var(--c-shadow)]"
              >
                {item.photoUrl ? (
                  <img src={item.photoUrl} alt={`Photo for ${item.title}`} className="aspect-square w-full rounded-[3px] object-cover" />
                ) : (
                  <button
                    type="button"
                    onClick={() => pickPhoto(item.id)}
                    className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-[3px] bg-[var(--c-soft)] text-[12px] font-bold text-[var(--c-muted)] cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
                  >
                    <Camera className="h-5 w-5" aria-hidden="true" />
                    Add a photo
                  </button>
                )}
                <p className="mt-2 text-[13px] font-bold leading-tight text-[var(--c-tertiary)]">{item.title}</p>
                <p className="text-[11px] font-semibold text-[var(--c-muted)]">{item.doneOn ?? ''}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {item.photoUrl && (
                    <button
                      type="button"
                      onClick={() => void run(() => removeBucketPhoto(item.id), 'Could not remove the photo.')}
                      className="min-h-8 rounded-full px-2 text-[11px] font-bold text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer"
                    >
                      Remove photo
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void run(() => updateBucketItem(item.id, { done: false }), 'Could not update it.')}
                    className="min-h-8 rounded-full px-2 text-[11px] font-bold text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer"
                  >
                    Not done yet
                  </button>
                </div>
              </motion.li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

const OpenItem: React.FC<{
  item: BucketItem;
  jar: SavingsGoal | null;
  money: (c: number) => string;
  onDone: () => void;
  onDelete: () => void;
}> = ({ item, jar, money, onDone, onDelete }) => {
  const saved = jar ? savedIn(jar) : 0;
  const pct = jar && jar.targetCentavos > 0 ? Math.min(100, Math.round((saved / jar.targetCentavos) * 100)) : null;
  return (
    <div className="flex min-h-14 items-start gap-3 py-2.5">
      <TactileCheckButton checked={false} onCheckedChange={onDone} label={`Mark done: ${item.title}`} />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-[14px] font-bold text-[var(--c-tertiary)]">{item.title}</p>
        <p className="text-[12px] font-semibold text-[var(--c-muted)]">
          {[
            BUCKET_CATEGORY_LABEL[item.category],
            item.targetYear ? `by ${item.targetYear}` : null,
            item.costCentavos ? `about ${money(item.costCentavos)}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {item.note && <p className="text-[12px] text-[var(--c-muted)]">{item.note}</p>}
        {jar && pct != null && (
          <div className="flex items-center gap-2 pt-1">
            <PiggyBank className="h-3.5 w-3.5 shrink-0 text-[var(--c-muted)]" aria-hidden="true" />
            <StitchProgressTrack value={pct} tone="secondary" label={`${jar.title}: ${pct}% saved`} className="flex-1" />
            <span className="text-[11px] font-bold tabular-numbers text-[var(--c-muted)]">
              {money(saved)} of {money(jar.targetCentavos)}
            </span>
          </div>
        )}
      </div>
      <ConfirmDeleteButton itemLabel={`bucket list item: ${item.title}`} onConfirm={onDelete} />
    </div>
  );
};

const AddBucketForm: React.FC<{
  year: number;
  savingsGoals: SavingsGoal[];
  onAdd: (draft: {
    title: string;
    category: BucketCategory;
    targetYear: number | null;
    costCentavos: number | null;
    savingsGoalId: string | null;
    note: string | null;
  }) => Promise<void>;
}> = ({ year, savingsGoals, onAdd }) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<BucketCategory>('experience');
  const [targetYear, setTargetYear] = useState('');
  const [cost, setCost] = useState('');
  const [jarId, setJarId] = useState('');
  const [busy, setBusy] = useState(false);
  const jars = savingsGoals.filter((g) => !g.isCompleted);
  return (
    <form
      aria-label="Add to your bucket list"
      className="sk-card flex flex-wrap items-end gap-2 rounded-[24px] border bg-[var(--c-card)] p-5"
      onSubmit={(e) => {
        e.preventDefault();
        const t = title.trim();
        if (!t || busy) return;
        const y = Number(targetYear);
        const c = cost.trim() ? parsePesoToCentavos(cost) : 0;
        setBusy(true);
        void onAdd({
          title: t,
          category,
          targetYear: Number.isInteger(y) && y >= 2020 && y <= 2100 ? y : null,
          costCentavos: c > 0 ? c : null,
          savingsGoalId: jarId || null,
          note: null,
        }).finally(() => {
          setBusy(false);
          setTitle('');
          setTargetYear('');
          setCost('');
          setJarId('');
        });
      }}
    >
      <h3 className="w-full font-display text-[18px] text-[var(--c-tertiary)]">Add to your list</h3>
      <label className="flex min-w-[200px] flex-[2] flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
        What do you want to do?
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} autoComplete="off" placeholder="See the sunrise at Mt. Pulag" className="chest-input px-3 py-2 text-[14px]" />
      </label>
      <label className="flex w-[130px] flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
        Kind
        <select value={category} onChange={(e) => setCategory(e.target.value as BucketCategory)} className="chest-input px-3 py-2 text-[14px]">
          {BUCKET_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {BUCKET_CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex w-[96px] flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
        By year
        <input value={targetYear} onChange={(e) => setTargetYear(e.target.value)} inputMode="numeric" placeholder={String(year)} autoComplete="off" className="chest-input px-3 py-2 text-[14px] tabular-numbers" />
      </label>
      <label className="flex w-[120px] flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
        Cost (optional)
        <input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="₱0" autoComplete="off" className="chest-input px-3 py-2 text-[14px] tabular-numbers" />
      </label>
      {jars.length > 0 && (
        <label className="flex min-w-[150px] flex-1 flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
          Savings jar (optional)
          <select value={jarId} onChange={(e) => setJarId(e.target.value)} className="chest-input px-3 py-2 text-[14px]">
            <option value="">None</option>
            {jars.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <StitchButton type="submit" disabled={busy || !title.trim()}>
        Add
      </StitchButton>
    </form>
  );
};
