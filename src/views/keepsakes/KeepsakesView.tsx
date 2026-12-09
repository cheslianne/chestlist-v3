import React from 'react';
import { BookHeart, Lock, BookOpen, Camera, Sparkles } from 'lucide-react';
import {
  StitchAnimatedTabs,
  StitchCard,
  StitchMedallion,
} from '../../components/ui';
import { NotesView } from '../NotesView';
import type {
  ChecklistItem,
  DiaryEntry,
  DiaryMood,
  KeepsakesSubTab,
} from '../../types';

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
}

const PREVIEW_MONTHS = [
  { month: 'Jan', title: 'New Beginnings', color: '#B85D43' },
  { month: 'Feb', title: 'Warm Coffee Days', color: '#2C5E5A' },
  { month: 'Mar', title: 'Campus Sunsets', color: '#C26D1F' },
  { month: 'Apr', title: 'Quiet Breaks', color: '#6D8C54' },
  { month: 'May', title: 'Summer Notes', color: '#C45B76' },
];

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
}) => {
  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Stitch Space Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-[var(--c-border-strong)]">
        <div className="flex items-center gap-3.5">
          <StitchMedallion tone="primary" size="md">
            <BookHeart className="w-5 h-5" strokeWidth={2.2} />
          </StitchMedallion>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--c-tertiary)] tracking-tight">
              Keepsakes
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-[var(--c-muted)]">
              Your PIN-locked Private Diary and unlocked Monthly Photo Bookshelf
            </p>
          </div>
        </div>

        <StitchAnimatedTabs
          value={activeSubTab}
          onValueChange={(v) => onSubTabChange(v as KeepsakesSubTab)}
          ariaLabel="Keepsakes sections"
          layoutId="keepsakes-subtabs"
          items={[
            {
              value: 'diary',
              label: 'Diary',
              badge: <Lock className="w-3 h-3 text-[var(--c-primary)]" />,
            },
            { value: 'bookshelf', label: 'Bookshelf' },
          ]}
        />
      </div>

      {activeSubTab === 'diary' ? (
        <div className="space-y-3">
          {energyMoodPrefill && isDiaryUnlocked && (
            <div className="rounded-[14px] bg-[var(--c-secondary-soft)] border border-[var(--c-border)] px-3.5 py-2 text-xs font-bold text-[var(--c-tertiary)] flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-[var(--c-secondary)] shrink-0" />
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
      ) : (
        /* Unlocked Monthly Photo Bookshelf (Phase E Preview — NO Diary PIN!) */
        <StitchCard className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <StitchMedallion tone="secondary" size="lg">
                <BookOpen className="w-6 h-6" />
              </StitchMedallion>
              <div>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--c-secondary-soft)] text-[var(--c-secondary)] text-[10px] font-extrabold uppercase tracking-wider">
                  Unlocked · Arriving in Phase E
                </span>
                <h2 className="text-xl font-extrabold text-[var(--c-tertiary)] mt-1.5">
                  Monthly Photo Bookshelf
                </h2>
                <p className="text-xs sm:text-sm font-semibold text-[var(--c-muted)] max-w-xl mt-1 leading-relaxed">
                  Add up to 5 daily photos onto a monthly calendar and watch each month bind automatically into a collectible book on your shelf — always unlocked with zero Diary PIN friction.
                </p>
              </div>
            </div>
          </div>

          {/* Warm tactile book spines preview */}
          <div className="rounded-[20px] bg-[var(--c-soft)] border border-[var(--c-border-strong)] p-5">
            <div className="flex items-end gap-3 overflow-x-auto pb-3 border-b-4 border-[var(--c-border-strong)]">
              {PREVIEW_MONTHS.map((book, idx) => (
                <div
                  key={book.month}
                  className="shrink-0 w-24 sm:w-28 rounded-t-[14px] rounded-b-[4px] p-3 text-white shadow-sm flex flex-col justify-between"
                  style={{
                    backgroundColor: book.color,
                    height: `${132 + (idx % 3) * 14}px`,
                  }}
                >
                  <span className="text-[10px] font-extrabold uppercase tracking-widest opacity-85">
                    {book.month}
                  </span>
                  <div>
                    <p className="text-xs font-extrabold leading-tight">{book.title}</p>
                    <p className="text-[10px] font-semibold opacity-80 mt-1 flex items-center gap-1">
                      <Camera className="w-3 h-3" />
                      <span>Photo book</span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[11px] font-bold text-[var(--c-muted)] mt-3">
              Planned formats: Instant Print · Postage Stamp · Clean Minimal · Auto-compressed WebP with GPS EXIF stripped for privacy.
            </p>
          </div>
        </StitchCard>
      )}
    </div>
  );
};
