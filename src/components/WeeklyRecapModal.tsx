import React, { useEffect } from 'react';
import { formatPHP } from '../api';
import { X, Sparkles, Calendar, ArrowRight } from 'lucide-react';

interface WeeklyRecapModalProps {
  isOpen: boolean;
  onClose: () => void;
  totalSpentCentavos: number;
  allAccountsTotalCentavos: number;
  weeklyBudgetCentavos: number;
  weekRangeLabel: string;
}

export const WeeklyRecapModal: React.FC<WeeklyRecapModalProps> = ({
  isOpen,
  onClose,
  totalSpentCentavos,
  allAccountsTotalCentavos,
  weeklyBudgetCentavos,
  weekRangeLabel,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const spentPercent =
    weeklyBudgetCentavos > 0
      ? Math.round((totalSpentCentavos / weeklyBudgetCentavos) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="weekly-recap-title"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-[24px] max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-7 shadow-2xl border border-[var(--color-border)] animate-in zoom-in-95 duration-200 relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header banner */}
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-full bg-[var(--color-container)] flex items-center justify-center text-[var(--color-primary)] shrink-0">
              <Sparkles className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="weekly-recap-title" className="text-lg font-bold text-[var(--color-text)] truncate">
                Weekly recap & past weeks
              </h2>
              <div className="flex items-center gap-1.5 text-xs text-[var(--color-muted)]">
                <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{weekRangeLabel}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--color-muted)] hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            aria-label="Close weekly recap modal"
          >
            <X className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="p-4 rounded-[18px] bg-[var(--color-surface)] border border-[var(--color-border)] space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--color-muted)]">
                Weekly spending
              </span>
              <span className="text-xs font-medium text-[var(--color-muted)] tabular-numbers">
                {spentPercent}% of {formatPHP(weeklyBudgetCentavos)} budget
              </span>
            </div>
            <p className="text-lg sm:text-xl font-bold text-[var(--color-text)]">
              The total you have spent is{' '}
              <span className="text-[var(--color-danger)] tabular-numbers">{formatPHP(totalSpentCentavos)}</span>
            </p>
          </div>

          <div className="p-4 rounded-[18px] bg-[var(--color-container)]/35 border border-[var(--color-border)] space-y-2">
            <span className="text-xs font-semibold text-[var(--color-muted)]">
              Total liquid funds
            </span>
            <p className="text-lg sm:text-xl font-bold text-[var(--color-text)]">
              The total of your money now is{' '}
              <span className="text-[var(--color-success)] tabular-numbers">{formatPHP(allAccountsTotalCentavos)}</span>
            </p>
            <p className="text-xs text-[var(--color-muted)]">
              Across your e-wallets, savings accounts, and cash on hand.
            </p>
          </div>

          {/* Gentle reminder note */}
          <div className="p-4 rounded-[18px] bg-amber-50/80 border border-amber-200/80 text-amber-950 text-xs leading-relaxed">
            <span className="font-bold block mb-1 text-[var(--color-warning)]">Gentle reminder</span>
            A new week means a fresh start. Leftover budget does not carry over.
          </div>

          {/* Past weeks archive records */}
          <div className="pt-2">
            <h3 className="text-xs font-bold text-[var(--color-muted)] mb-2.5">
              Archive & historical weeks
            </h3>
            <ul className="space-y-2 text-xs">
              <li className="p-2.5 rounded-[12px] border border-[var(--color-border)] flex items-center justify-between gap-2 bg-white">
                <div>
                  <span className="font-semibold text-[var(--color-text)]">Mon Nov 2 – Sun Nov 8, 2026</span>
                  <p className="text-[11px] text-[var(--color-muted)] tabular-numbers">Spent ₱4,120 · Leftover ₱880</p>
                </div>
                <span className="font-semibold text-[var(--color-success)] shrink-0">Under budget</span>
              </li>
              <li className="p-2.5 rounded-[12px] border border-[var(--color-border)] flex items-center justify-between gap-2 bg-white">
                <div>
                  <span className="font-semibold text-[var(--color-text)]">Mon Oct 26 – Sun Nov 1, 2026</span>
                  <p className="text-[11px] text-[var(--color-muted)] tabular-numbers">Spent ₱4,940 · Leftover ₱60</p>
                </div>
                <span className="font-semibold text-[var(--color-success)] shrink-0">On target</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-[var(--color-border)] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="chest-button-primary px-5 py-2.5 min-h-[40px] text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <span>Close recap</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};

