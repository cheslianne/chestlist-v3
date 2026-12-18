import React from 'react';
import { motion } from 'motion/react';
import { Check, Shirt, Star } from 'lucide-react';
import { Icon3D, StitchButton } from '../../components/ui';
import { ChestyIllustration } from '../../components/ChestyIllustration';
import type { CompanionDashboardPayload } from '@chestlist/domain/types';

export interface ChestyStripProps {
  data: CompanionDashboardPayload;
  checkingIn: boolean;
  sayHiLabel: string;
  onSayHi: () => void;
  onOpenCloset: () => void;
}

/**
 * Compact Chesty: who he is, his stars, and his head sliding along the bar to the next stage.
 */
export const ChestyStrip: React.FC<ChestyStripProps> = ({
  data,
  checkingIn,
  sayHiLabel,
  onSayHi,
  onOpenCloset,
}) => {
  const pct = Math.max(0, Math.min(100, data.progressToNextPct));
  const nextLabel =
    data.stageInfo.nextStageStars != null
      ? `${data.starsNeededForNext} ★ to stage ${data.stageInfo.stage + 1}`
      : 'Golden Hearth reached';

  return (
    <section
      aria-labelledby="chesty-heading"
      className="sk-card rounded-[24px] border bg-[var(--c-card)] p-4"
    >
      <div className="flex items-center gap-3">
        <motion.div
          animate={data.checkedInToday ? { y: [0, -5, 0] } : { y: 0 }}
          transition={{ duration: 0.6, ease: [0.34, 1.56, 0.64, 1] }}
        >
          <ChestyIllustration
            stage={data.stageInfo.stage}
            equippedHat={data.companion.equippedHat}
            equippedAccessory={data.companion.equippedAccessory}
            equippedAura={data.companion.equippedAura}
            happy={data.checkedInToday}
            size="sm"
          />
        </motion.div>
        <div className="min-w-0 flex-1">
          <h2
            id="chesty-heading"
            className="text-[16px] font-extrabold text-[var(--c-tertiary)] truncate"
          >
            {data.companion.name}
          </h2>
          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
            {data.stageInfo.name} · {data.companion.currentStreak}-day streak
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--c-primary-soft)] px-2.5 py-1 text-[13px] font-extrabold text-[var(--c-primary-ink)] tabular">
          <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
          {data.starsBalance}
          <span className="sr-only">stars</span>
        </span>
      </div>

      {/* Progress to the next stage: Chesty's face rides the bar */}
      <div
        className="relative mt-4 mb-1 h-9"
        role="progressbar"
        aria-label={`Chesty's progress to the next stage: ${nextLabel}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <div className="absolute inset-x-4 top-1/2 h-3 -translate-y-1/2 overflow-hidden rounded-full sk-well">
          <motion.div
            className="h-full rounded-full bg-[var(--c-primary)]"
            style={{ boxShadow: 'inset 0 1px 0 var(--sk-highlight)' }}
            initial={{ width: '0%' }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1], delay: 0.2 }}
          />
        </div>
        <motion.span
          aria-hidden="true"
          className="absolute top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--c-card-pure)] sk-elevated"
          initial={{ left: '1rem' }}
          animate={{ left: `calc(1rem + (100% - 2rem) * ${pct / 100})` }}
          transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1], delay: 0.2 }}
        >
          <ChestyIllustration stage={data.stageInfo.stage} happy size="sm" className="!h-7 !w-7" />
        </motion.span>
        <span className="absolute right-0 top-1/2 -translate-y-1/2" aria-hidden="true">
          <Icon3D name="glowing-star" size={28} />
        </span>
      </div>
      <p className="text-right text-[12px] font-bold text-[var(--c-muted)] tabular">{nextLabel}</p>

      <div className="mt-3 flex items-center gap-2">
        {data.checkedInToday ? (
          <p className="flex flex-1 items-center justify-center gap-1.5 rounded-[12px] sk-well py-2.5 text-[13px] font-extrabold text-[var(--c-secondary-ink)]">
            <Check className="w-4 h-4" strokeWidth={2.8} aria-hidden="true" />
            Said hi today
          </p>
        ) : (
          <StitchButton disabled={checkingIn} onClick={onSayHi} className="flex-1">
            <Star className="w-4 h-4" aria-hidden="true" />
            <span>{checkingIn ? 'Saying hi…' : sayHiLabel}</span>
          </StitchButton>
        )}
        <StitchButton
          variant="outlined"
          size="icon"
          onClick={onOpenCloset}
          aria-label="Open Chesty's closet"
        >
          <Shirt className="w-4 h-4" aria-hidden="true" />
        </StitchButton>
      </div>
    </section>
  );
};
