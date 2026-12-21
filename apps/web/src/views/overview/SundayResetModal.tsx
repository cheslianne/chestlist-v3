import React, { useEffect, useState } from 'react';
import {
  CalendarCheck2,
  Clock,
  ArrowRight,
  Inbox,
  Archive,
  History,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import {
  StitchDialog,
  StitchDialogContent,
  StitchDialogTitle,
  StitchDialogDescription,
  StitchButton,
  StitchAnimatedTabs,
  StitchTabPanel,
  MoodSticker,
} from '../../components/ui';
import {
  completeSundayReset,
  fetchSundayResetPreview,
  fetchWeeklyReviewHistory,
  type SundayResetPayload,
} from '../../services/planner';
import { awardCompanionMilestone } from '../../services/companion';
import { formatPHP } from '@chestlist/domain/money';
import { formatSleepDuration } from '@chestlist/domain/energy';
import { PRIORITY_META } from '@chestlist/domain/planner';
import type {
  FinancialHealthOverview,
  UnaccomplishedDisposition,
  WeeklyReview,
} from '@chestlist/domain/types';
import { cn } from '../../lib/cn';
const SUNDAY_RESET_PANEL_ID = 'sunday-reset-tab-panel';


interface SundayResetModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  date: string;
  financialHealth: FinancialHealthOverview;
  discreteMode: boolean;
  habitCompletionPct?: number;
  onCompleted: () => Promise<void>;
  showToast?: (message: string) => void;
}

const DISPOSITION_OPTIONS: ReadonlyArray<{
  value: UnaccomplishedDisposition;
  label: string;
  icon: typeof ArrowRight;
}> = [
  { value: 'moved_next_week', label: 'Carry next week', icon: ArrowRight },
  { value: 'inbox', label: 'Send to Inbox', icon: Inbox },
  { value: 'archived', label: 'Archive', icon: Archive },
];

export const SundayResetModal: React.FC<SundayResetModalProps> = ({
  open,
  onOpenChange,
  date,
  financialHealth,
  discreteMode,
  habitCompletionPct = 0,
  onCompleted,
  showToast,
}) => {
  const [modalTab, setModalTab] = useState<'reset' | 'history'>('reset');
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<SundayResetPayload | null>(null);
  const [history, setHistory] = useState<WeeklyReview[]>([]);

  const [dispositions, setDispositions] = useState<Record<string, UnaccomplishedDisposition>>({});
  const [nextWeekFocus, setNextWeekFocus] = useState('');
  const [reflectionNote, setReflectionNote] = useState('');

  const requestKey = open ? `${date}` : null;
  const loading = Boolean(open && requestKey !== loadedKey);

  useEffect(() => {
    if (!open || !requestKey) return;
    let active = true;

    Promise.all([fetchSundayResetPreview(date), fetchWeeklyReviewHistory()])
      .then(([resetData, reviews]) => {
        if (!active) return;
        setError(null);
        setPreview(resetData);
        setHistory(reviews);
        const defaults: Record<string, UnaccomplishedDisposition> = {};
        for (const task of resetData.unaccomplishedTasks) {
          defaults[task.id] = 'moved_next_week';
        }
        setDispositions(defaults);
        setNextWeekFocus(resetData.existingReview?.nextWeekFocus || '');
        setReflectionNote(resetData.existingReview?.reflectionNote || '');
        setLoadedKey(requestKey);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Could not load Sunday Reset.');
        setLoadedKey(requestKey);
      });

    return () => {
      active = false;
    };
  }, [open, date, requestKey]);

  const handleSetAllDispositions = (value: UnaccomplishedDisposition) => {
    if (!preview) return;
    const next: Record<string, UnaccomplishedDisposition> = {};
    for (const task of preview.unaccomplishedTasks) {
      next[task.id] = value;
    }
    setDispositions(next);
  };

  const handleCompleteReset = async () => {
    setSaving(true);
    setError(null);
    try {
      await completeSundayReset({
        weekDate: date,
        dispositions,
        nextWeekFocus,
        reflectionNote,
        totalSpentCentavos: financialHealth.budgetSpentCentavos,
        closingBalanceCentavos: financialHealth.allAccountsTotalCentavos,
        habitCompletionPct,
      });
      const starRes = await awardCompanionMilestone('sunday_reset', date).catch(() => null);
      await onCompleted();
      const updatedHistory = await fetchWeeklyReviewHistory();
      setHistory(updatedHistory);
      showToast?.(
        starRes?.awarded
          ? `Sunday Reset saved (+${starRes.starsAwarded} ★ for Chesty!) — unaccomplished history archived.`
          : 'Sunday Reset saved — your unaccomplished history is safely archived.'
      );
      setModalTab('history');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete Sunday Reset.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <StitchDialog open={open} onOpenChange={onOpenChange}>
      <StitchDialogContent className="w-[min(95vw,680px)] max-h-[88vh] p-0 flex flex-col overflow-hidden">
        <div className="shrink-0 px-6 sm:px-7 pt-6 sm:pt-7 pb-4 border-b border-[var(--c-border)]">
          <div className="pr-8">
            <div className="flex items-center gap-2.5">
              <span className="w-10 h-10 rounded-[13px] bg-[var(--c-primary-soft)] border border-[var(--c-border-strong)] text-[var(--c-primary-ink)] flex items-center justify-center shrink-0">
                <CalendarCheck2 className="w-5 h-5" />
              </span>
              <div>
                <StitchDialogTitle className="text-xl font-extrabold text-[var(--c-tertiary)]">
                  Sunday Reset &amp; Weekly History
                </StitchDialogTitle>
                <StitchDialogDescription className="text-xs font-semibold text-[var(--c-muted)] mt-0.5">
                  Close your week calmly — keep track of unfinished tasks without guilt.
                </StitchDialogDescription>
              </div>
            </div>
          </div>

          <div className="mt-4">
            <StitchAnimatedTabs
              value={modalTab}
              onValueChange={(val) => setModalTab(val as 'reset' | 'history')}
              ariaLabel="Sunday Reset tabs"
              panelId={SUNDAY_RESET_PANEL_ID}
              layoutId="sunday-reset-tabs"
              items={[
                { value: 'reset', label: 'This Week Reset' },
                {
                  value: 'history',
                  label: 'Past Resets',
                  badge:
                    history.length > 0 ? (
                      <span className="px-1.5 py-0.5 rounded-full bg-[var(--c-primary-soft)] text-[12px] font-extrabold text-[var(--c-primary-ink)]">
                        {history.length}
                      </span>
                    ) : undefined,
                },
              ]}
            />
          </div>
        </div>

        <StitchTabPanel
          panelId={SUNDAY_RESET_PANEL_ID}
          activeValue={modalTab}
          className="flex-1 min-h-0 overflow-y-auto px-6 sm:px-7 py-5"
        >
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center text-[var(--c-muted)] gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--c-primary-ink)]" />
              <p className="text-xs font-bold">Gathering your week...</p>
            </div>
          ) : error ? (
            <div className="rounded-[14px] bg-[var(--c-alert-soft)] border border-[var(--c-alert)]/30 p-3.5 text-xs font-bold text-[var(--c-alert)]">
              {error}
            </div>
          ) : modalTab === 'reset' && preview ? (
            <div className="space-y-5">
              {/* Your week, wrapped (Dec 22 redesign) */}
              <WeekWrappedCard
                preview={preview}
                financialHealth={financialHealth}
                discreteMode={discreteMode}
                habitCompletionPct={habitCompletionPct}
              />

            {/* Sunday 23:59:59 Timing Safety Callout (ADR-014) */}
            <div className="rounded-[14px] bg-[var(--c-secondary-soft)] border border-[var(--c-border-strong)] px-3.5 py-2.5 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[var(--c-secondary-ink)] shrink-0 mt-0.5" />
              <p className="text-xs font-semibold text-[var(--c-tertiary)] leading-relaxed">
                {preview.financeTimingNote}
              </p>
            </div>

            {/* Step 1: Unaccomplished Tasks Triage */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-[var(--c-tertiary)]">
                    Unfinished Tasks ({preview.unaccomplishedTasks.length})
                  </h3>
                  <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                    Choose what happens to each item — we save a permanent snapshot in your weekly history.
                  </p>
                </div>
                {preview.unaccomplishedTasks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleSetAllDispositions('moved_next_week')}
                    className="text-[12px] font-extrabold text-[var(--c-primary-ink)] hover:underline cursor-pointer"
                  >
                    Carry all to next week
                  </button>
                )}
              </div>

              {preview.unaccomplishedTasks.length === 0 ? (
                <div className="rounded-[16px] bg-[var(--c-card)] border border-[var(--c-border)] p-4 text-center">
                  <p className="text-xs font-bold text-[var(--c-secondary-ink)]">
                    Zero unfinished tasks for this week — you wrapped everything cleanly!
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {preview.unaccomplishedTasks.map((task) => {
                    const current = dispositions[task.id] ?? 'moved_next_week';
                    const pMeta = PRIORITY_META[task.priority];
                    return (
                      <div
                        key={task.id}
                        className="rounded-[14px] bg-[var(--c-card)] border border-[var(--c-border)] p-3 space-y-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-start gap-2">
                            <span
                              className="w-2 h-2 rounded-full shrink-0 mt-1.5"
                              style={{ backgroundColor: pMeta.dotColor }}
                            />
                            <p className="text-xs font-extrabold text-[var(--c-tertiary)] leading-snug">
                              {task.title}
                            </p>
                          </div>
                          <p className="text-[12px] font-semibold text-[var(--c-muted)] mt-0.5 pl-4">
                            {pMeta.shortLabel}
                            {task.scheduledDate ? ` · Scheduled ${task.scheduledDate}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pl-4">
                          {DISPOSITION_OPTIONS.map((opt) => {
                            const Icon = opt.icon;
                            const active = current === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  setDispositions((prev) => ({ ...prev, [task.id]: opt.value }))
                                }
                                className={cn(
                                  'px-2.5 py-1.5 rounded-[10px] text-[12px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap',
                                  active
                                    ? 'bg-[var(--c-primary-btn)] text-white border-transparent'
                                    : 'bg-[var(--c-card-pure)] text-[var(--c-muted)] border-[var(--c-border)] hover:text-[var(--c-tertiary)]'
                                )}
                              >
                                <Icon className="w-3 h-3 shrink-0" />
                                <span>{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Step 2: Next Week's Focus & Reflection */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-extrabold text-[var(--c-tertiary)]">
                  Main Focus for Next Week ({preview.nextWeekStart})
                </span>
                <input
                  type="text"
                  value={nextWeekFocus}
                  onChange={(e) => setNextWeekFocus(e.target.value)}
                  placeholder="e.g., Finish midterm slides calmly"
                  maxLength={300}
                  className="w-full chest-input px-3 py-2.5 text-xs"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-extrabold text-[var(--c-tertiary)]">
                  Quick Reflection Note (Optional)
                </span>
                <input
                  type="text"
                  value={reflectionNote}
                  onChange={(e) => setReflectionNote(e.target.value)}
                  placeholder="What felt good or heavy this week?"
                  maxLength={1500}
                  className="w-full chest-input px-3 py-2.5 text-xs"
                />
              </label>
            </div>
          </div>
          ) : (
            /* Past Weekly Resets & Unaccomplished History */
            <div className="space-y-3">
              {history.length === 0 ? (
                <div className="rounded-[18px] bg-[var(--c-card)] border border-[var(--c-border)] p-6 text-center space-y-1.5">
                  <History className="w-6 h-6 text-[var(--c-muted)] mx-auto" />
                  <p className="text-sm font-extrabold text-[var(--c-tertiary)]">
                    No saved weekly resets yet
                  </p>
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    When you finish a Sunday Reset, your wins and unfinished items are recorded here.
                  </p>
                </div>
              ) : (
                history.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-[18px] bg-[var(--c-card)] border border-[var(--c-border-strong)] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-extrabold text-[var(--c-tertiary)]">
                          Week of {rev.weekStart} → {rev.resetDate}
                        </p>
                        {rev.nextWeekFocus && (
                          <p className="text-xs font-semibold text-[var(--c-primary-ink)] mt-0.5">
                            Next focus: {rev.nextWeekFocus}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[12px] font-extrabold">
                        <span className="px-2.5 py-1 rounded-full bg-[var(--c-secondary-soft)] text-[var(--c-secondary-ink)]">
                          {rev.tasksCompletedCount} done
                        </span>
                        <span className="px-2.5 py-1 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)]">
                          {rev.tasksUnaccomplishedCount} carried/archived
                        </span>
                      </div>
                    </div>

                    {rev.reflectionNote && (
                      <p className="text-xs font-semibold text-[var(--c-muted)] italic">
                        “{rev.reflectionNote}”
                      </p>
                    )}

                    {rev.unaccomplishedItems.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-[var(--c-border)]">
                        <p className="text-[12px] font-extrabold text-[var(--c-muted)] flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>Unaccomplished items snapshot</span>
                        </p>
                        <div className="space-y-1">
                          {rev.unaccomplishedItems.map((item) => (
                            <div
                              key={`${rev.id}-${item.taskId}`}
                              className="flex items-center justify-between gap-2 text-xs bg-[var(--c-card-pure)] rounded-[10px] px-3 py-1.5 border border-[var(--c-border)]"
                            >
                              <span className="font-bold text-[var(--c-tertiary)] truncate">
                                {item.title}
                              </span>
                              <span className="text-[12px] font-extrabold px-2 py-0.5 rounded-full bg-[var(--c-soft)] text-[var(--c-muted)] shrink-0">
                                {item.disposition === 'moved_next_week'
                                  ? 'Carried next week'
                                  : item.disposition === 'inbox'
                                    ? 'Sent to Inbox'
                                    : 'Archived'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </StitchTabPanel>

        {!loading && !error && modalTab === 'reset' && preview && (
          <div className="shrink-0 px-6 sm:px-7 py-4 bg-[var(--c-card-pure)] border-t border-[var(--c-border-strong)] flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5">
            <StitchButton variant="outlined" onClick={() => onOpenChange(false)}>
              Not right now
            </StitchButton>
            <StitchButton onClick={() => void handleCompleteReset()} disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving reset...</span>
                </>
              ) : (
                <>
                  <CalendarCheck2 className="w-4 h-4" />
                  <span>Save Sunday Reset</span>
                </>
              )}
            </StitchButton>
          </div>
        )}
      </StitchDialogContent>
    </StitchDialog>
  );
};

/** The dark "Your week, wrapped" card at the top of Sunday Reset. Counts come from the reset preview. */
const WeekWrappedCard: React.FC<{
  preview: SundayResetPayload;
  financialHealth: FinancialHealthOverview;
  discreteMode: boolean;
  habitCompletionPct: number;
}> = ({ preview, financialHealth, discreteMode, habitCompletionPct }) => {
  const done = preview.completedTasks.length;
  const total = done + preview.unaccomplishedTasks.length;
  const counts = new Map<string, number>();
  for (const t of preview.completedTasks) {
    const key = t.category?.trim();
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const left = financialHealth.weeklyBudgetCentavos - financialHealth.budgetSpentCentavos;
  const tiles: Array<{ value: string; note: string }> = [
    { value: `${done}`, note: total ? `tasks done, out of ${total}` : 'tasks done' },
    {
      value: top ? top[0] : 'Nothing yet',
      note: top ? `your top category, ${top[1]} time${top[1] === 1 ? '' : 's'}` : 'tick tasks to see one',
    },
    {
      value: formatPHP(financialHealth.budgetSpentCentavos, { discrete: discreteMode }),
      note:
        left >= 0
          ? `spent, ${formatPHP(left, { discrete: discreteMode })} under budget`
          : `spent, ${formatPHP(-left, { discrete: discreteMode })} over budget`,
    },
    {
      value: formatSleepDuration(preview.energySummary.avgSleepMinutes),
      note: `average sleep · habits ${Math.round(habitCompletionPct)}% done`,
    },
  ];
  return (
    <section
      aria-labelledby="week-wrapped-heading"
      className="rounded-[22px] bg-[var(--c-tertiary)] p-5 text-[var(--c-on-tertiary)]"
    >
      <p className="text-[12px] font-bold opacity-80">
        {preview.weekStart} to {preview.resetDate}
      </p>
      <h3 id="week-wrapped-heading" className="font-display mt-1 text-[24px]">
        Your week, wrapped
      </h3>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {tiles.map((t) => (
          <div key={t.note} className="rounded-[16px] bg-white/10 p-3.5">
            <p className="text-[24px] font-extrabold leading-tight tabular-numbers [overflow-wrap:anywhere]">
              {t.value}
            </p>
            <p className="mt-0.5 text-[12px] font-semibold opacity-85">{t.note}</p>
          </div>
        ))}
      </div>
      {preview.energySummary.topMood && (
        <p className="mt-4 flex items-center gap-2 text-[13px] font-semibold opacity-90">
          <MoodSticker moodKey={preview.energySummary.topMood} size={36} />
          <span>Your top mood this week: {preview.energySummary.topMood}</span>
        </p>
      )}
    </section>
  );
};
