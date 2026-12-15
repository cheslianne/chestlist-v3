import React from 'react';
import { CheckSquare } from 'lucide-react';
import type { ChecklistItem } from '@chestlist/domain/types';
import { ChecklistTab } from '../components/ChecklistTab';
import { StitchMedallion } from '../components/ui/Medallion';

interface ChecklistViewProps {
  items: ChecklistItem[];
  onRefresh: () => Promise<void>;
  showToast?: (message: string) => void;
}

/**
 * Unlocked Checklist & Daily Companion view (ADR-013, ADR-025).
 * Completely separated from PIN-locked Private Diary so everyday tasks need zero PIN friction.
 */
export const ChecklistView: React.FC<ChecklistViewProps> = ({ items, onRefresh, showToast }) => {
  return (
    <div className="space-y-6 pb-20 md:pb-12 animate-in fade-in duration-200">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-[var(--c-border-strong)]">
        <div className="flex items-center gap-3.5">
          <StitchMedallion tone="primary" size="md">
            <CheckSquare className="w-5 h-5" strokeWidth={2.1} />
          </StitchMedallion>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--c-tertiary)] tracking-tight">
              Checklist
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-[var(--c-muted)]">
              Unlocked daily tasks &amp; companion — always separate from your PIN-locked Diary
            </p>
          </div>
        </div>
      </div>

      <ChecklistTab items={items} onRefresh={onRefresh} showToast={showToast} />
    </div>
  );
};
