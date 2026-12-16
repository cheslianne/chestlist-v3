import React, { useState } from 'react';
import {
  Sparkles,
  Star,
  Lock,
  Check,
  Pencil,
  History,
  Flame,
  Shirt,
} from 'lucide-react';
import {
  StitchAnimatedTabs,
  StitchTabPanel,
  StitchButton,
  StitchDialog,
  StitchDialogContent,
  StitchDialogDescription,
  StitchDialogTitle,
  StitchProgressTrack,
} from './ui';
import { ChestyIllustration } from './ChestyIllustration';
import { CHESTY_STAGES } from '@chestlist/domain/companion';
import { unlockCompanionItem, updateCompanionProfile } from '../services/companion';
import type { ChestyClosetSlot, CompanionDashboardPayload } from '@chestlist/domain/types';
import { cn } from '../lib/cn';

interface ChestyClosetModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: CompanionDashboardPayload;
  onUpdated: (next: CompanionDashboardPayload) => void;
  showToast?: (message: string) => void;
}

const CLOSET_PANEL_ID = 'chesty-closet-tab-panel';

type ClosetTab = ChestyClosetSlot | 'history';

export const ChestyClosetModal: React.FC<ChestyClosetModalProps> = ({
  open,
  onOpenChange,
  data,
  onUpdated,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<ClosetTab>('hat');
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(data.companion.name);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);

  const unlockedSet = new Set(data.unlockedItemIds);

  const getEquippedForSlot = (slot: ChestyClosetSlot): string | null => {
    if (slot === 'hat') return data.companion.equippedHat;
    if (slot === 'accessory') return data.companion.equippedAccessory;
    return data.companion.equippedAura;
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed || savingName) return;
    setSavingName(true);
    try {
      const updated = await updateCompanionProfile({ name: trimmed });
      onUpdated(updated);
      setEditingName(false);
      showToast?.(`Companion renamed to ${updated.companion.name}.`);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not rename Chesty.');
    } finally {
      setSavingName(false);
    }
  };

  const handleEquip = async (slot: ChestyClosetSlot, itemId: string | null) => {
    setBusyId(itemId ?? `clear-${slot}`);
    try {
      const patch =
        slot === 'hat'
          ? { equippedHat: itemId }
          : slot === 'accessory'
            ? { equippedAccessory: itemId }
            : { equippedAura: itemId };
      const updated = await updateCompanionProfile(patch);
      onUpdated(updated);
      showToast?.(itemId ? 'Equipped in Chesty’s Closet!' : 'Removed from slot.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not update Closet.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUnlock = async (itemId: string, label: string) => {
    setBusyId(itemId);
    try {
      const res = await unlockCompanionItem(itemId);
      onUpdated(res.dashboard);
      showToast?.(`Unlocked & equipped ${label}!`);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not unlock item.');
    } finally {
      setBusyId(null);
    }
  };

  const slotItems =
    activeTab !== 'history'
      ? data.catalog.filter((item) => item.slot === activeTab)
      : [];

  return (
    <StitchDialog open={open} onOpenChange={onOpenChange}>
      <StitchDialogContent className="w-[min(95vw,660px)] max-h-[88vh] overflow-y-auto p-6 sm:p-7">
        <div className="pr-8">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-[13px] bg-[var(--c-primary-soft)] border border-[var(--c-border-strong)] text-[var(--c-primary-ink)] flex items-center justify-center shrink-0">
              <Shirt className="w-5 h-5" />
            </span>
            <div>
              <StitchDialogTitle className="text-xl font-extrabold text-[var(--c-tertiary)]">
                {data.companion.name}’s Closet &amp; Growth
              </StitchDialogTitle>
              <StitchDialogDescription className="text-xs font-semibold text-[var(--c-muted)] mt-0.5">
                Earn Stars from calm daily check-ins, full habit blooms, savings deposits &amp; Sunday Resets.
              </StitchDialogDescription>
            </div>
          </div>
        </div>

        {/* Live Showcase & Evolution Progress */}
        <div className="mt-5 rounded-[18px] bg-[var(--c-card)] border border-[var(--c-border-strong)] p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-5">
          <div className="flex flex-col items-center">
            <ChestyIllustration
              stage={data.stageInfo.stage}
              equippedHat={data.companion.equippedHat}
              equippedAccessory={data.companion.equippedAccessory}
              equippedAura={data.companion.equippedAura}
              happy={data.checkedInToday}
              size="lg"
            />
          </div>

          <div className="flex-1 min-w-0 w-full sm:w-auto space-y-3">
            {/* Name & Stars Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {editingName ? (
                <form onSubmit={handleSaveName} className="flex items-center gap-1.5 flex-1">
                  <input
                    type="text"
                    maxLength={32}
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    aria-label="Companion name"
                    className="chest-input px-2.5 py-1.5 text-xs font-bold flex-1 min-w-0"
                  />
                  <StitchButton type="submit" size="sm" disabled={savingName || !nameDraft.trim()}>
                    Save
                  </StitchButton>
                  <StitchButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setNameDraft(data.companion.name);
                      setEditingName(false);
                    }}
                  >
                    Cancel
                  </StitchButton>
                </form>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-base font-extrabold text-[var(--c-tertiary)]">
                    {data.companion.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setNameDraft(data.companion.name);
                      setEditingName(true);
                    }}
                    className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--c-muted)] hover:text-[var(--c-primary-ink)] cursor-pointer"
                    aria-label="Rename companion"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Rename</span>
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)] text-xs font-extrabold tabular-numbers">
                  <Star className="w-3.5 h-3.5 fill-current" />
                  <span>{data.starsBalance} Stars</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--c-secondary-soft)] text-[var(--c-secondary-ink)] text-xs font-extrabold tabular-numbers">
                  <Flame className="w-3.5 h-3.5" />
                  <span>{data.companion.currentStreak}d streak</span>
                </span>
              </div>
            </div>

            {/* Stage Progress */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-extrabold text-[var(--c-tertiary)]">
                  Stage {data.stageInfo.stage}/5 · {data.stageInfo.name}
                </span>
                <span className="font-bold text-[var(--c-muted)] tabular-numbers">
                  {data.stageInfo.nextStageStars != null
                    ? `${data.starsNeededForNext} ★ to next stage`
                    : 'Max stage reached!'}
                </span>
              </div>
              <StitchProgressTrack
                value={data.progressToNextPct}
                tone="primary"
                label="Companion evolution progress"
              />
              <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                {data.stageInfo.caption} Spending Stars here never lowers your stage ({data.lifetimeStars} lifetime ★).
              </p>
            </div>

            {/* 5-Stage Mini Strip */}
            <div className="grid grid-cols-5 gap-1.5 pt-1">
              {CHESTY_STAGES.map((st) => {
                const reached = data.stageInfo.stage >= st.stage;
                const current = data.stageInfo.stage === st.stage;
                return (
                  <div
                    key={st.stage}
                    className={cn(
                      'rounded-[10px] px-1.5 py-1 text-center border text-[12px] font-extrabold',
                      current
                        ? 'bg-[var(--c-primary-btn)] text-white border-transparent'
                        : reached
                          ? 'bg-[var(--c-secondary-soft)] text-[var(--c-secondary-ink)] border-[var(--c-secondary)]/30'
                          : 'bg-[var(--c-card-pure)] text-[var(--c-muted)] border-[var(--c-border)]'
                    )}
                  >
                    S{st.stage}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Closet & Ledger Tabs */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <StitchAnimatedTabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as ClosetTab)}
            ariaLabel="Chesty closet sections"
            panelId={CLOSET_PANEL_ID}
            layoutId="chesty-closet-tabs"
            items={[
              { value: 'hat', label: 'Hats' },
              { value: 'accessory', label: 'Accessories' },
              { value: 'aura', label: 'Auras' },
              { value: 'history', label: 'Stars Ledger' },
            ]}
          />

          {activeTab !== 'history' && getEquippedForSlot(activeTab) && (
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void handleEquip(activeTab, null)}
              className="text-xs font-extrabold text-[var(--c-muted)] hover:text-[var(--c-primary-ink)] cursor-pointer"
            >
              Take off current {activeTab}
            </button>
          )}
        </div>

        {/* Tab Panel Content */}
        <StitchTabPanel panelId={CLOSET_PANEL_ID} activeValue={activeTab}>
        {activeTab !== 'history' ? (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {slotItems.map((item) => {
              const isUnlocked = unlockedSet.has(item.id);
              const isEquipped = getEquippedForSlot(item.slot) === item.id;
              const canAfford = data.starsBalance >= item.costStars;
              const isBusy = busyId === item.id;

              return (
                <div
                  key={item.id}
                  className={cn(
                    'rounded-[16px] p-4 border flex flex-col justify-between gap-3 transition-colors',
                    isEquipped
                      ? 'bg-[var(--c-primary-soft)]/70 border-[var(--c-primary-btn)]'
                      : 'bg-[var(--c-card)] border-[var(--c-border)]'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-[var(--c-tertiary)] flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-[var(--c-primary-ink)] shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </p>
                      <p className="text-[12px] font-semibold text-[var(--c-muted)] mt-1 leading-snug">
                        {item.description}
                      </p>
                    </div>
                    <span className="text-[12px] font-extrabold tabular-numbers px-2 py-0.5 rounded-full bg-[var(--c-card-pure)] border border-[var(--c-border)] text-[var(--c-tertiary)] shrink-0">
                      {item.costStars === 0 ? 'Free' : `${item.costStars} ★`}
                    </span>
                  </div>

                  <div>
                    {isEquipped ? (
                      <StitchButton
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={isBusy}
                        onClick={() => void handleEquip(item.slot, null)}
                        className="w-full"
                      >
                        <Check className="w-3.5 h-3.5 text-[var(--c-secondary-ink)]" />
                        <span>Wearing (Tap to remove)</span>
                      </StitchButton>
                    ) : isUnlocked ? (
                      <StitchButton
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={isBusy}
                        onClick={() => void handleEquip(item.slot, item.id)}
                        className="w-full"
                      >
                        <span>{isBusy ? 'Equipping...' : 'Wear'}</span>
                      </StitchButton>
                    ) : (
                      <StitchButton
                        type="button"
                        size="sm"
                        variant={canAfford ? 'primary' : 'secondary'}
                        disabled={!canAfford || isBusy}
                        onClick={() => void handleUnlock(item.id, item.label)}
                        className="w-full"
                      >
                        {canAfford ? (
                          <>
                            <Star className="w-3.5 h-3.5" />
                            <span>{isBusy ? 'Unlocking...' : `Unlock · ${item.costStars} ★`}</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" />
                            <span>Need {item.costStars - data.starsBalance} more ★</span>
                          </>
                        )}
                      </StitchButton>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            <p className="text-[12px] font-semibold text-[var(--c-muted)] flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[var(--c-secondary-ink)] shrink-0" />
              <span>
                Append-only Stars Ledger — every earned milestone and Closet unlock is recorded transparently.
              </span>
            </p>
            {data.recentEvents.length === 0 ? (
              <div className="rounded-[14px] bg-[var(--c-card)] border border-[var(--c-border)] p-4 text-center text-xs font-bold text-[var(--c-muted)]">
                Say hi to {data.companion.name} on Overview to earn your first +5 ★!
              </div>
            ) : (
              <ul className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {data.recentEvents.map((ev) => {
                  const positive = ev.deltaStars >= 0;
                  return (
                    <li
                      key={ev.id}
                      className="flex items-center justify-between gap-3 rounded-[12px] bg-[var(--c-card)] border border-[var(--c-border)] px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-[var(--c-tertiary)] truncate">
                          {ev.label}
                        </p>
                        <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                          {new Date(ev.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'text-xs font-extrabold tabular-numbers px-2.5 py-0.5 rounded-full shrink-0',
                          positive
                            ? 'bg-[var(--c-secondary-soft)] text-[var(--c-secondary-ink)]'
                            : 'bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)]'
                        )}
                      >
                        {positive ? `+${ev.deltaStars} ★` : `${ev.deltaStars} ★`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
        </StitchTabPanel>
      </StitchDialogContent>
    </StitchDialog>
  );
};
