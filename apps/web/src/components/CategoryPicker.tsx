import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import {
  categoryColorFor,
  normalizeCategoryName,
  type ActivityCategory,
} from '@chestlist/domain/categories';
import { createActivityCategory } from '../services/planner';

const NEW_VALUE = '__new__';

interface CategoryPickerProps {
  value: string | null;
  onChange: (name: string | null) => void;
  categories: ActivityCategory[];
  /** Called after a new category is saved, so the shared list reloads. */
  onCreated?: () => void;
  label?: string;
  allowNone?: boolean;
  className?: string;
}

/** Category select shared by tasks, habits and time blocks, with "+ New category" (ADR-048). */
export const CategoryPicker: React.FC<CategoryPickerProps> = ({
  value,
  onChange,
  categories,
  onCreated,
  label = 'Category',
  allowNone = false,
  className,
}) => {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Keep a value that is not (or no longer) in the list selectable, e.g. an archived category.
  const names = categories.map((c) => c.name);
  const options =
    value && !names.some((n) => n.toLowerCase() === value.toLowerCase())
      ? [value, ...names]
      : names;

  const save = async () => {
    const name = normalizeCategoryName(draft);
    if (!name || saving) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createActivityCategory({ name });
      onChange(created.name);
      onCreated?.();
      setAdding(false);
      setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the category.');
    } finally {
      setSaving(false);
    }
  };

  if (adding) {
    return (
      <div className={className}>
        <div className="flex items-center gap-1.5">
          <input
            autoFocus
            value={draft}
            maxLength={40}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void save();
              }
              if (e.key === 'Escape') setAdding(false);
            }}
            aria-label="New category name"
            placeholder="e.g. Skincare"
            className="chest-input px-2.5 py-1.5 text-xs w-36"
          />
          <button
            type="button"
            onClick={() => void save()}
            disabled={!normalizeCategoryName(draft) || saving}
            aria-label="Save new category"
            className="w-8 h-8 inline-flex items-center justify-center rounded-[9px] bg-[var(--c-primary-btn)] text-white disabled:opacity-40 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setError(null);
            }}
            aria-label="Cancel new category"
            className="w-8 h-8 inline-flex items-center justify-center rounded-[9px] text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        {error && (
          <p role="alert" className="text-[12px] font-semibold text-[var(--c-alert)] mt-1">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <select
      aria-label={label}
      value={value ?? ''}
      onChange={(e) => {
        if (e.target.value === NEW_VALUE) {
          setAdding(true);
          return;
        }
        onChange(e.target.value || null);
      }}
      className={className ?? 'chest-input px-2.5 py-1.5 text-xs'}
    >
      {(allowNone || !value) && <option value="">{allowNone ? 'No category' : 'Choose…'}</option>}
      {options.map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
      <option value={NEW_VALUE}>＋ New category…</option>
    </select>
  );
};

/** Small coloured chip for a category name. */
export const CategoryChip: React.FC<{ name: string; categories: ActivityCategory[] }> = ({
  name,
  categories,
}) => {
  const c = categoryColorFor(name, categories);
  return (
    <span
      className="text-[12px] font-bold px-2 py-0.5 rounded-full"
      style={{ backgroundColor: c.bg, color: c.ink }}
    >
      {name}
    </span>
  );
};
