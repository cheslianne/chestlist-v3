import React from 'react';
import { AlertCircle, PiggyBank } from 'lucide-react';
import { motion } from 'motion/react';
import {
  HalfGauge,
  Icon3D,
  SegmentRing,
  StitchButton,
  type Icon3DName,
  type RingSegment,
} from '../../components/ui';
import { formatPHP } from '@chestlist/domain/money';
import { ENERGY_PRESETS, formatSleepDuration } from '@chestlist/domain/energy';
import type { EnergyLevel, FinancialHealthOverview, PrimarySpace } from '@chestlist/domain/types';
import { useCountUp } from '../../hooks/useCountUp';
import { springSoft, stagger } from '../../lib/motion';
import { cn } from '../../lib/cn';

export interface TodayTilesProps {
  financialHealth: FinancialHealthOverview;
  discreteMode: boolean;
  habits: { done: number; total: number; segments: RingSegment[] } | null;
  water: { cups: number; target: number } | null;
  steps: { steps: number | null; goal: number } | null;
  sleep: { minutes: number | null; quality: string | null; energy: EnergyLevel | null } | null;
  onOpenSpace: (space: PrimarySpace, subTab?: string) => void;
  onOpenQuickDeposit: () => void;
}

const Tile: React.FC<{
  index: number;
  icon: Icon3DName;
  label: string;
  /** Spoken summary of the tile, e.g. "Water: 5 of 8 cups. Open Planner". */
  ariaLabel: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ index, icon, label, ariaLabel, onClick, children }) => (
  <motion.button
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    initial={{ opacity: 0, y: 14, scale: 0.97 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={{ ...springSoft, delay: stagger(index, 0.06, 0.1) }}
    className="sk-card sk-press flex min-h-[148px] flex-col rounded-[22px] border bg-[var(--c-card)] p-3.5 text-left cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
  >
    <span className="flex items-center justify-between gap-2">
      <span className="text-[13px] font-extrabold text-[var(--c-muted)]">{label}</span>
      <Icon3D name={icon} size={30} />
    </span>
    <span className="mt-auto block">{children}</span>
  </motion.button>
);

const Bar: React.FC<{ value: number; color: string; delay?: number }> = ({
  value,
  color,
  delay = 0.3,
}) => (
  <span className="mt-2 block h-2.5 w-full overflow-hidden rounded-full sk-well" aria-hidden="true">
    <motion.span
      className="block h-full rounded-full"
      style={{ backgroundColor: color, boxShadow: 'inset 0 1px 0 var(--sk-highlight)' }}
      initial={{ width: '0%' }}
      animate={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1], delay }}
    />
  </span>
);

/**
 * Money (wide) + a 2×2 grid of raised tiles: Habits, Water, Steps, Sleep. Each tile opens
 * its space; numbers count up and bars, ring and gauge draw in (ADR-050).
 */
export const TodayTiles: React.FC<TodayTilesProps> = ({
  financialHealth: fh,
  discreteMode,
  habits,
  water,
  steps,
  sleep,
  onOpenSpace,
  onOpenQuickDeposit,
}) => {
  const left = useCountUp(fh.budgetLeftCentavos);
  const stepCount = useCountUp(steps?.steps ?? 0);
  const usedPct =
    fh.weeklyBudgetCentavos > 0
      ? Math.round((fh.budgetSpentCentavos / fh.weeklyBudgetCentavos) * 100)
      : 0;
  const status = usedPct >= 100 ? 'Over budget' : usedPct >= 80 ? 'Getting tight' : 'On pace';
  const statusTone =
    usedPct >= 100
      ? 'bg-[var(--c-alert-soft)] text-[var(--c-alert)]'
      : usedPct >= 80
        ? 'bg-[var(--c-warning-soft)] text-[var(--c-sticky-muted)]'
        : 'bg-[var(--c-secondary-soft)] text-[var(--c-secondary-ink)]';
  const reminder = fh.activeReminders[0];
  const energyLabel = sleep?.energy
    ? ENERGY_PRESETS.find((p) => p.level === sleep.energy)?.shortLabel
    : null;

  return (
    <div className="space-y-3">
      <motion.section
        aria-labelledby="money-tile-heading"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...springSoft, delay: 0.05 }}
        className="sk-card rounded-[24px] border bg-[var(--c-card)] p-4"
      >
        <button
          type="button"
          onClick={() => onOpenSpace('finances', 'budget')}
          className="w-full text-left cursor-pointer rounded-[16px] outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
        >
          <span className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span
                id="money-tile-heading"
                className="block text-[13px] font-extrabold text-[var(--c-muted)]"
              >
                Left this week
              </span>
              <span className="mt-0.5 block text-[30px] font-extrabold leading-none tracking-tight text-[var(--c-tertiary)] tabular">
                {formatPHP(Math.round(left), { discrete: discreteMode })}
              </span>
            </span>
            <Icon3D name="purse" size={46} className="-mt-1" />
          </span>
          {fh.weeklyBudgetCentavos > 0 ? (
            <>
              <Bar
                value={usedPct}
                color={
                  usedPct >= 100
                    ? 'var(--c-alert)'
                    : usedPct >= 80
                      ? 'var(--c-sticky-border)'
                      : 'var(--c-secondary)'
                }
                delay={0.25}
              />
              <span className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] font-semibold text-[var(--c-muted)] tabular">
                <span>
                  Spent {formatPHP(fh.budgetSpentCentavos, { discrete: discreteMode })} of{' '}
                  {formatPHP(fh.weeklyBudgetCentavos, { discrete: discreteMode })}
                </span>
                <span
                  className={cn('rounded-full px-2 py-0.5 text-[12px] font-extrabold', statusTone)}
                >
                  {status}
                </span>
              </span>
            </>
          ) : (
            <span className="mt-2 block text-[12px] font-semibold text-[var(--c-muted)]">
              Set a weekly allowance in Finances to see your pace.
            </span>
          )}
        </button>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-[14px] sk-well px-3 py-2">
            <p className="text-[12px] font-semibold text-[var(--c-muted)]">Alkansya</p>
            <p className="text-[14px] font-extrabold text-[var(--c-secondary-ink)] tabular">
              {formatPHP(fh.totalSavedCentavos, { discrete: discreteMode })}
            </p>
          </div>
          <StitchButton
            variant="secondary"
            onClick={onOpenQuickDeposit}
            className="h-auto min-h-11"
          >
            <PiggyBank className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Deposit</span>
          </StitchButton>
        </div>

        {reminder && (
          <button
            type="button"
            onClick={() => onOpenSpace('finances', 'debt-wallet')}
            className="mt-3 flex w-full items-start gap-2.5 rounded-[14px] bg-[var(--c-alert-soft)] p-3 text-left cursor-pointer"
          >
            <AlertCircle
              className="mt-0.5 w-4 h-4 shrink-0 text-[var(--c-alert)]"
              aria-hidden="true"
            />
            <span className="min-w-0 text-[13px] font-bold text-[var(--c-alert)]">
              {reminder.debt.title} · {reminder.message}
            </span>
          </button>
        )}
      </motion.section>

      <div className="grid grid-cols-2 gap-3">
        <Tile
          index={0}
          icon="seedling"
          label="Habits"
          ariaLabel={
            habits
              ? `Habits: ${habits.done} of ${habits.total} done today. Open Planner habits`
              : 'Habits. Open Planner habits'
          }
          onClick={() => onOpenSpace('planner', 'habits')}
        >
          {habits && habits.total > 0 ? (
            <span className="flex items-end justify-between gap-1">
              <span className="text-[26px] font-extrabold leading-none text-[var(--c-tertiary)] tabular">
                {habits.done}
                <span className="text-[15px] text-[var(--c-muted)]">/{habits.total}</span>
              </span>
              <SegmentRing segments={habits.segments} label="" size={62} className="-mb-1 -mr-1" />
            </span>
          ) : (
            <span className="text-[13px] font-semibold text-[var(--c-muted)]">
              Plant your first habit
            </span>
          )}
        </Tile>

        <Tile
          index={1}
          icon="droplet"
          label="Water"
          ariaLabel={
            water
              ? `Water: ${water.cups} of ${water.target} cups. Open Planner`
              : 'Water. Open Planner'
          }
          onClick={() => onOpenSpace('planner', 'today')}
        >
          <span className="text-[26px] font-extrabold leading-none text-[var(--c-tertiary)] tabular">
            {water?.cups ?? 0}
            <span className="text-[15px] text-[var(--c-muted)]">/{water?.target ?? 8} cups</span>
          </span>
          <Bar
            value={water && water.target > 0 ? (water.cups / water.target) * 100 : 0}
            color="var(--c-water)"
          />
        </Tile>

        <Tile
          index={2}
          icon="running-shoe"
          label="Steps"
          ariaLabel={
            steps?.steps != null
              ? `Steps: ${steps.steps.toLocaleString('en-PH')} of ${steps.goal.toLocaleString('en-PH')}. Open Energy`
              : 'Steps not synced yet. Open Energy'
          }
          onClick={() => onOpenSpace('energy-cycle', 'dashboard')}
        >
          {steps?.steps != null ? (
            <>
              <HalfGauge
                value={steps.steps}
                max={steps.goal}
                label=""
                ticks={7}
                className="-mb-1 max-w-[120px]"
              />
              <span className="block text-center text-[18px] font-extrabold leading-none text-[var(--c-tertiary)] tabular">
                {Math.round(stepCount).toLocaleString('en-PH')}
              </span>
            </>
          ) : (
            <span className="text-[13px] font-semibold text-[var(--c-muted)]">Not synced yet</span>
          )}
        </Tile>

        <Tile
          index={3}
          icon="crescent-moon"
          label="Sleep"
          ariaLabel={`Sleep: ${formatSleepDuration(sleep?.minutes)}. Open Energy`}
          onClick={() => onOpenSpace('energy-cycle', 'dashboard')}
        >
          <span className="block text-[22px] font-extrabold leading-none text-[var(--c-tertiary)] tabular">
            {sleep?.minutes ? formatSleepDuration(sleep.minutes) : 'Not logged'}
          </span>
          <span className="mt-1.5 flex flex-wrap gap-1">
            {sleep?.quality && (
              <span className="rounded-full bg-[var(--c-soft)] px-2 py-0.5 text-[12px] font-bold text-[var(--c-muted)]">
                {sleep.quality}
              </span>
            )}
            {energyLabel && (
              <span className="rounded-full bg-[var(--c-secondary-soft)] px-2 py-0.5 text-[12px] font-bold text-[var(--c-secondary-ink)]">
                {energyLabel} energy
              </span>
            )}
          </span>
        </Tile>
      </div>
    </div>
  );
};
