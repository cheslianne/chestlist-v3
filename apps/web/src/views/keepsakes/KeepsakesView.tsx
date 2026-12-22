import React from 'react';
import { BookHeart, Lock, Sparkles } from 'lucide-react';
import {
  StitchAnimatedTabs,
  StitchMedallion,
  StitchTabPanel,
} from '../../components/ui';
import { NotesView } from '../NotesView';
import { AchievementsView } from './AchievementsView';
import { BookshelfSubView } from './BookshelfSubView';
import { LibraryView } from './LibraryView';
import { BucketListView } from './BucketListView';
import type {
  ChecklistItem,
  DiaryEntry,
  DiaryMood,
  KeepsakesSubTab,
  SavingsGoal,
} from '@chestlist/domain/types';

const KEEPSAKES_PANEL_ID = 'keepsakes-subtab-panel';

interface KeepsakesViewProps {
  activeSubTab: KeepsakesSubTab;
  onSubTabChange: (tab: KeepsakesSubTab) => void;
  entries: DiaryEntry[];
  checklistItems: ChecklistItem[];
  isDiaryUnlocked: boolean;
  onUnlockDiary: () => void;
  onLockNow: () => void;
  onBackToDashboard: () => void;
  onSaveEntry: React.ComponentProps<typeof NotesView>['onSaveEntry'];
  onDeleteEntry: (id: string) => Promise<boolean>;
  onRefreshChecklist: () => Promise<void>;
  autoReadMoodOnSave: boolean;
  /** Optional one-way mood pre-fill from Energy & Cycle (ADR-021 — Diary moods NEVER leak out). */
  energyMoodPrefill?: DiaryMood | null;
  showToast?: (message: string) => void;
  /** Savings jars, so a bucket list item can show how much is saved (ADR-064). */
  savingsGoals?: SavingsGoal[];
  discreteMode?: boolean;
}

export const KeepsakesView: React.FC<KeepsakesViewProps> = ({
  activeSubTab,
  onSubTabChange,
  entries,
  checklistItems,
  isDiaryUnlocked,
  onUnlockDiary,
  onLockNow,
  onBackToDashboard,
  onSaveEntry,
  onDeleteEntry,
  onRefreshChecklist,
  autoReadMoodOnSave,
  energyMoodPrefill,
  showToast,
  savingsGoals = [],
  discreteMode = false,
}) => {
  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Stitch Space Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 pb-2 sm:pb-3 border-b border-[var(--c-border-strong)]">
        <div className="flex items-center gap-3.5">
          <StitchMedallion className="hidden sm:inline-flex" tone="primary" size="md">
            <BookHeart className="w-5 h-5" strokeWidth={2.2} />
          </StitchMedallion>
          <div>
            <h1 className="font-display text-[26px] leading-tight sm:text-[34px] text-[var(--c-tertiary)]">
              Keepsakes
            </h1>
          </div>
        </div>

        <StitchAnimatedTabs
          value={activeSubTab}
          onValueChange={(v) => onSubTabChange(v as KeepsakesSubTab)}
          ariaLabel="Keepsakes sections"
          panelId={KEEPSAKES_PANEL_ID}
          layoutId="keepsakes-subtabs"
          items={[
            {
              value: 'diary',
              label: 'Diary',
              badge: <Lock className="w-3 h-3 text-[var(--c-primary-ink)]" />,
            },
            { value: 'bookshelf', label: 'Bookshelf' },
            { value: 'achievements', label: 'Achievements' },
            { value: 'library', label: 'Library' },
            { value: 'bucket-list', label: 'Bucket list' },
          ]}
        />
      </div>

      <StitchTabPanel panelId={KEEPSAKES_PANEL_ID} activeValue={activeSubTab}>
      {activeSubTab === 'diary' ? (
        <div className="space-y-3">
          {energyMoodPrefill && isDiaryUnlocked && (
            <div className="rounded-[14px] bg-[var(--c-secondary-soft)] border border-[var(--c-border)] px-3.5 py-2 text-xs font-bold text-[var(--c-tertiary)] flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-[var(--c-secondary-ink)] shrink-0" />
              <span>
                Today’s Energy &amp; Cycle mood ({energyMoodPrefill}) is ready for new drafts — your Private Diary stays 100% private and never shares entries back out.
              </span>
            </div>
          )}

          <NotesView
            entries={entries}
            checklistItems={checklistItems}
            activeTab="diary"
            onTabChange={() => {}}
            isDiaryUnlocked={isDiaryUnlocked}
            onUnlockDiary={onUnlockDiary}
            onLockNow={onLockNow}
            onBackToDashboard={onBackToDashboard}
            onSaveEntry={onSaveEntry}
            onDeleteEntry={onDeleteEntry}
            onRefreshChecklist={onRefreshChecklist}
            autoReadMoodOnSave={autoReadMoodOnSave}
            prefillMood={energyMoodPrefill ?? undefined}
            showToast={showToast}
          />
        </div>
      ) : activeSubTab === 'achievements' ? (
        <AchievementsView showToast={showToast} />
      ) : activeSubTab === 'library' ? (
        <LibraryView showToast={showToast} />
      ) : activeSubTab === 'bucket-list' ? (
        <BucketListView savingsGoals={savingsGoals} discreteMode={discreteMode} showToast={showToast} />
      ) : (
        /* Unlocked Monthly Photo Bookshelf (Phase E — NO Diary PIN!) */
        <BookshelfSubView showToast={showToast} />
      )}
      </StitchTabPanel>
    </div>
  );
};
