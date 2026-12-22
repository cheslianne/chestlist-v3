import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Receipt, Trash2 } from 'lucide-react';
import { StitchButton, TactileCheckButton } from '../../components/ui';
import { getManilaWeekBounds } from '@chestlist/domain/dates';
import { formatPHP, parsePesoToCentavos } from '@chestlist/domain/money';
import {
  MEAL_SLOTS,
  MEAL_SLOT_LABEL,
  buildMealWeek,
  mealWeekSpent,
  type MealCell,
} from '@chestlist/domain/meals';
import type { AccountWallet, Expense, MealSlot } from '@chestlist/domain/types';
import { ReceiptScanButton, type ReceiptLogInput } from './ReceiptScan';
import {
  addGroceryItem,
  clearBoughtGroceries,
  deleteGroceryItem,
  fetchMealWeek,
  saveMealPlan,
  updateGroceryItem,
} from '../../services/planner';
import { springSoft, stagger } from '../../lib/motion';
import { cn } from '../../lib/cn';

const mealsKey = (weekStart: string) => ['meal-week', weekStart] as const;

const dayLabel = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' });

/**
 * Planner › Meals (ADR-063): breakfast, lunch, merienda, dinner and midnight snack for each day of
 * the week. A meal she logs as a Food expense under that name shows up here by itself, with its price.
 * Below it, a grocery list whose bought items she can log as one Groceries expense.
 */
export const MealsView: React.FC<{
  selectedDate: string;
  expenses: Expense[];
  discreteMode: boolean;
  onLogGroceries: (input: { title: string; amountCentavos: number }) => Promise<void>;
  accounts?: AccountWallet[];
  onLogReceipt?: (input: ReceiptLogInput) => Promise<void>;
  showToast?: (message: string) => void;
}> = ({
  selectedDate,
  expenses,
  discreteMode,
  onLogGroceries,
  accounts = [],
  onLogReceipt,
  showToast,
}) => {
  const qc = useQueryClient();
  const { weekStart } = getManilaWeekBounds(selectedDate);
  const week = useQuery({
    queryKey: mealsKey(weekStart),
    queryFn: () => fetchMealWeek(selectedDate),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: mealsKey(weekStart) });

  const cells = buildMealWeek(weekStart, week.data?.meals ?? [], expenses);
  const spent = mealWeekSpent(cells);
  const money = (c: number) => formatPHP(c, { discrete: discreteMode });

  const [editing, setEditing] = useState<{ date: string; slot: MealSlot; text: string } | null>(
    null
  );
  const [saving, setSaving] = useState(false);

  const saveMeal = async (title: string) => {
    if (!editing) return;
    setSaving(true);
    try {
      await saveMealPlan(editing.date, editing.slot, title);
      setEditing(null);
      await refresh();
    } catch {
      showToast?.('Could not save that meal. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="meals-week-heading"
        className="sk-card rounded-[24px] border bg-[var(--c-card)] p-5"
      >
        <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2
              id="meals-week-heading"
              className="font-display text-[22px] text-[var(--c-tertiary)]"
            >
              This week&rsquo;s meals
            </h2>
            <p className="text-[13px] font-semibold text-[var(--c-muted)]">
              Log a meal as a Food expense under Breakfast, Lunch, Merienda, Dinner or Midnight snack and it shows up here.
            </p>
          </div>
          <p className="text-[13px] font-semibold text-[var(--c-muted)]">
            Meals spent this week:{' '}
            <span className="text-[16px] font-extrabold text-[var(--c-tertiary)] tabular">
              {money(spent)}
            </span>
          </p>
        </header>

        {week.isError && (
          <p role="alert" className="mb-3 text-[13px] font-semibold text-[var(--c-alert)]">
            Could not load your meal plan. Your logged meals still show below.
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] table-fixed border-separate border-spacing-1.5">
            <thead>
              <tr>
                <th scope="col" className="w-[92px]" />
                {cells.map((day) => (
                  <th
                    key={day[0].date}
                    scope="col"
                    className={cn(
                      'text-left text-[12px] font-bold',
                      day[0].date === selectedDate
                        ? 'text-[var(--c-primary-ink)]'
                        : 'text-[var(--c-muted)]'
                    )}
                  >
                    {dayLabel(day[0].date)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MEAL_SLOTS.map((slot, si) => (
                <tr key={slot}>
                  <th
                    scope="row"
                    className="pt-2 align-top text-left text-[13px] font-extrabold text-[var(--c-tertiary)]"
                  >
                    {MEAL_SLOT_LABEL[slot]}
                  </th>
                  {cells.map((day, di) => (
                    <td key={day[si].date} className="align-top">
                      <MealCellView
                        cell={day[si]}
                        index={si * 7 + di}
                        money={money}
                        isEditing={editing?.date === day[si].date && editing.slot === slot}
                        editText={editing?.text ?? ''}
                        saving={saving}
                        onStartEdit={() =>
                          setEditing({
                            date: day[si].date,
                            slot,
                            text: day[si].planned?.title ?? '',
                          })
                        }
                        onChangeText={(text) => setEditing((e) => (e ? { ...e, text } : e))}
                        onSave={() => void saveMeal(editing?.text ?? '')}
                        onClear={() => void saveMeal('')}
                        onCancel={() => setEditing(null)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <GroceryList
        items={week.data?.groceries ?? []}
        money={money}
        onChanged={refresh}
        onLogGroceries={onLogGroceries}
        accounts={accounts}
        onLogReceipt={onLogReceipt}
        showToast={showToast}
      />
    </div>
  );
};

const MealCellView: React.FC<{
  cell: MealCell;
  index: number;
  money: (c: number) => string;
  isEditing: boolean;
  editText: string;
  saving: boolean;
  onStartEdit: () => void;
  onChangeText: (t: string) => void;
  onSave: () => void;
  onClear: () => void;
  onCancel: () => void;
}> = ({
  cell,
  index,
  money,
  isEditing,
  editText,
  saving,
  onStartEdit,
  onChangeText,
  onSave,
  onClear,
  onCancel,
}) => {
  const label = `${MEAL_SLOT_LABEL[cell.slot]} on ${dayLabel(cell.date)}`;
  if (isEditing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
        className="space-y-1.5 rounded-[12px] border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] p-2"
      >
        <label className="sr-only" htmlFor={`meal-${cell.date}-${cell.slot}`}>
          Plan {label}
        </label>
        <input
          id={`meal-${cell.date}-${cell.slot}`}
          autoFocus
          autoComplete="off"
          maxLength={80}
          value={editText}
          onChange={(e) => onChangeText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onCancel();
          }}
          placeholder="What's the plan?"
          className="chest-input w-full px-2 py-1.5 text-[13px]"
        />
        <div className="flex flex-wrap gap-1">
          <StitchButton type="submit" size="sm" disabled={saving}>
            Save
          </StitchButton>
          {cell.planned && (
            <StitchButton
              type="button"
              size="sm"
              variant="outlined"
              onClick={onClear}
              disabled={saving}
            >
              Clear
            </StitchButton>
          )}
        </div>
      </form>
    );
  }
  const empty = !cell.planned && cell.eaten.length === 0;
  return (
    <motion.button
      type="button"
      onClick={onStartEdit}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...springSoft, delay: stagger(index, 0.015) }}
      aria-label={
        empty
          ? `Add ${label}`
          : `${label}: ${[
              cell.planned ? `planned ${cell.planned.title}` : '',
              ...cell.eaten.map((e) => `logged ${e.title}, ${money(e.amountCentavos)}`),
            ]
              .filter(Boolean)
              .join('; ')}. Edit the plan`
      }
      className={cn(
        'flex min-h-[64px] w-full flex-col items-start gap-1 rounded-[12px] p-2.5 text-left cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
        empty
          ? 'border border-dashed border-[var(--c-border-strong)] text-[var(--c-muted)] hover:bg-[var(--c-soft)]'
          : cell.eaten.length
            ? 'border border-[var(--c-primary)]/30 bg-[var(--c-primary-soft)] text-[var(--c-tertiary)]'
            : 'border border-[var(--c-border)] bg-[var(--c-card-pure)] text-[var(--c-tertiary)]'
      )}
    >
      {empty && <span className="text-[13px] font-semibold">+ Add</span>}
      {cell.planned && (
        <span className="text-[13px] font-extrabold leading-snug [overflow-wrap:anywhere]">
          {cell.planned.title}
        </span>
      )}
      {cell.eaten.map((e, i) => (
        <span
          key={i}
          className="flex items-start gap-1 text-[12px] font-bold text-[var(--c-primary-ink)]"
        >
          <Receipt className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="[overflow-wrap:anywhere]">
            {cell.planned?.title === e.title ? '' : `${e.title}, `}
            {money(e.amountCentavos)}
          </span>
        </span>
      ))}
    </motion.button>
  );
};

const GroceryList: React.FC<{
  items: Array<{ id: string; name: string; priceCentavos: number; bought: boolean }>;
  money: (c: number) => string;
  onChanged: () => Promise<void>;
  onLogGroceries: (input: { title: string; amountCentavos: number }) => Promise<void>;
  accounts: AccountWallet[];
  onLogReceipt?: (input: ReceiptLogInput) => Promise<void>;
  showToast?: (message: string) => void;
}> = ({ items, money, onChanged, onLogGroceries, accounts, onLogReceipt, showToast }) => {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const bought = items.filter((g) => g.bought);
  const boughtTotal = bought.reduce((s, g) => s + g.priceCentavos, 0);

  const run = async (fn: () => Promise<void>, failMessage: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      await onChanged();
    } catch {
      showToast?.(failMessage);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="grocery-heading"
      className="sk-card rounded-[24px] border bg-[var(--c-card)] p-5"
    >
      <h2 id="grocery-heading" className="font-display text-[22px] text-[var(--c-tertiary)]">
        Grocery list
      </h2>
      <p className="text-[13px] font-semibold text-[var(--c-muted)]">
        Tick what you bought, then log it all as one Groceries expense. Or scan the receipt.
      </p>
      {onLogReceipt && (
        <div className="mt-3">
          <ReceiptScanButton
            accounts={accounts}
            money={money}
            onLogReceipt={onLogReceipt}
            showToast={showToast}
          />
        </div>
      )}

      <form
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return;
          const cents = price.trim() ? parsePesoToCentavos(price) : 0;
          void run(async () => {
            await addGroceryItem(n, Math.max(0, cents));
            setName('');
            setPrice('');
          }, 'Could not add that item.');
        }}
      >
        <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
          Item
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            autoComplete="off"
            placeholder="Eggs, 1 tray"
            className="chest-input px-3 py-2 text-[14px]"
          />
        </label>
        <label className="flex w-[130px] flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
          Price (optional)
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="₱0"
            className="chest-input px-3 py-2 text-[14px] tabular-numbers"
          />
        </label>
        <StitchButton type="submit" disabled={busy || !name.trim()}>
          Add
        </StitchButton>
      </form>

      {items.length === 0 ? (
        <p className="mt-4 text-[13px] font-semibold text-[var(--c-muted)]">
          Nothing on the list yet.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-[var(--c-border)]">
          <AnimatePresence initial={false}>
            {items.map((g) => (
              <motion.li
                key={g.id}
                layout
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="flex min-h-12 items-center gap-3 py-1.5"
              >
                <TactileCheckButton
                  checked={g.bought}
                  onCheckedChange={() =>
                    void run(
                      () => updateGroceryItem(g.id, { bought: !g.bought }),
                      'Could not update that item.'
                    )
                  }
                  label={`${g.bought ? 'Not bought' : 'Bought'}: ${g.name}`}
                />
                <span
                  className={cn(
                    'flex-1 text-[14px] font-bold',
                    g.bought ? 'text-[var(--c-muted)] line-through' : 'text-[var(--c-tertiary)]'
                  )}
                >
                  {g.name}
                </span>
                <span className="text-[13px] font-bold text-[var(--c-muted)] tabular">
                  {g.priceCentavos ? money(g.priceCentavos) : ''}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void run(() => deleteGroceryItem(g.id), 'Could not remove that item.')
                  }
                  aria-label={`Remove ${g.name}`}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      {bought.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--c-border)] pt-4">
          <p className="text-[14px] font-bold text-[var(--c-tertiary)]">
            Bought: {bought.length} item{bought.length === 1 ? '' : 's'}, {money(boughtTotal)}
          </p>
          <StitchButton
            disabled={busy || boughtTotal === 0}
            onClick={() =>
              void run(async () => {
                await onLogGroceries({
                  title: `Groceries: ${bought.map((g) => g.name).join(', ')}`.slice(0, 120),
                  amountCentavos: boughtTotal,
                });
                await clearBoughtGroceries();
              }, 'Could not log the groceries. Your list is unchanged.')
            }
          >
            Log {money(boughtTotal)} as Groceries
          </StitchButton>
          {boughtTotal === 0 && (
            <p className="w-full text-[12px] font-semibold text-[var(--c-muted)]">
              Add prices to the ticked items to log them as an expense.
            </p>
          )}
        </div>
      )}
    </section>
  );
};
