import React, { useEffect, useState } from 'react';
import { Footprints } from 'lucide-react';

import type { MovementRing } from '@chestlist/domain/huaweiMovement';
import { fetchHuaweiMovement, type HuaweiMovementCard } from '../../services/energyCycle';
import { motion } from 'motion/react';
import { StitchCard } from '../../components/ui';
import { drawIn } from '../../lib/motion';

interface MovementCardProps {
  date: string;
  /** Changes after a Huawei sync so the card reloads. */
  refreshKey?: unknown;
}

const fmt = (n: number) => n.toLocaleString('en-US');

/** One engraved dial: track ring with 12 tick marks, progress arc from the top (ADR-047). */
const Ring: React.FC<{ ring: MovementRing }> = ({ ring }) => {
  const r = 30;
  const p = ring.progress ?? 0;
  const label = ring.goal
    ? `${ring.label}: ${fmt(ring.value)} of ${fmt(ring.goal)} ${ring.unit}`
    : `${ring.label}: ${fmt(ring.value)} ${ring.unit}`;
  return (
    <figure className="flex flex-col items-center gap-1.5 min-w-0">
      <svg viewBox="0 0 80 80" className="w-[76px] h-[76px]" role="img" aria-label={label}>
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--c-soft)" strokeWidth="8" />
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * 2 * Math.PI;
          return (
            <line
              key={i}
              x1={40 + Math.sin(a) * 36.5}
              y1={40 - Math.cos(a) * 36.5}
              x2={40 + Math.sin(a) * 39}
              y2={40 - Math.cos(a) * 39}
              stroke="var(--c-border)"
              strokeWidth="1"
            />
          );
        })}
        {ring.goal && (
          <motion.circle
            cx="40"
            cy="40"
            r={r}
            fill="none"
            stroke={p >= 1 ? 'var(--c-secondary-ink)' : 'var(--c-primary-btn)'}
            strokeWidth="8"
            strokeLinecap="round"
            transform="rotate(-90 40 40)"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: Math.min(1, p) }}
            transition={drawIn(0.15)}
          />
        )}
        <text
          x="40"
          y="44"
          textAnchor="middle"
          fontSize="12"
          fontWeight="800"
          fill="var(--c-tertiary)"
        >
          {ring.goal ? `${Math.round(p * 100)}%` : fmt(ring.value)}
        </text>
      </svg>
      <figcaption className="text-center">
        <span className="block text-[12px] font-extrabold text-[var(--c-tertiary)]">
          {ring.label}
        </span>
        <span className="block text-[12px] font-semibold text-[var(--c-muted)] tabular-numbers">
          {fmt(ring.value)}
          {ring.goal ? ` / ${fmt(ring.goal)}` : ''} {ring.unit}
        </span>
      </figcaption>
    </figure>
  );
};

/**
 * Energy & Cycle → "Today's movement": steps, active calories and active minutes against her own
 * Huawei goals, plus distance, active hours and a walking/running split. Hidden until Huawei
 * Health has synced movement data.
 */
export const MovementCard: React.FC<MovementCardProps> = ({ date, refreshKey }) => {
  const [card, setCard] = useState<HuaweiMovementCard | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let ignore = false;
    fetchHuaweiMovement(date)
      .then((res) => {
        if (ignore) return;
        setFailed(false);
        setCard(res);
      })
      .catch(() => {
        if (!ignore) setFailed(true);
      });
    return () => {
      ignore = true;
    };
  }, [date, refreshKey]);

  if (failed) {
    return (
      <StitchCard className="space-y-1">
        <h2 className="font-display text-[21px] text-[var(--c-tertiary)]">Today&rsquo;s movement</h2>
        <p role="status" className="text-xs font-semibold text-[var(--c-muted)]">
          Could not load your movement right now. It will show again after the next Huawei sync.
        </p>
      </StitchCard>
    );
  }
  if (!card?.day) return null;

  const { day, today } = card;
  const km = day.distanceMeters != null ? (day.distanceMeters / 1000).toFixed(1) : null;

  return (
    <StitchCard className="space-y-4" aria-labelledby="movement-title">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)] flex items-center justify-center shrink-0">
            <Footprints className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id="movement-title" className="font-display text-[21px] text-[var(--c-tertiary)]">
              Today&rsquo;s movement
            </h2>
            <p className="text-[12px] font-semibold text-[var(--c-muted)]">
              From Huawei Health · rings follow your own Huawei goals
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {card.rings.map((ring) => (
          <Ring key={ring.key} ring={ring} />
        ))}
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        {[
          ['Distance', km != null ? `${km} km` : '—'],
          [
            'Active hours',
            day.activeHours != null
              ? `${day.activeHours}${day.activeHoursGoal ? ` / ${day.activeHoursGoal}` : ''} h`
              : '—',
          ],
          ['Walking', `${today.walkingKm.toFixed(1)} km`],
          ['Running', `${today.runningKm.toFixed(1)} km`],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-2 py-2"
          >
            <dt className="text-[12px] font-bold text-[var(--c-muted)]">{label}</dt>
            <dd className="text-sm font-extrabold text-[var(--c-tertiary)] tabular-numbers">
              {value}
            </dd>
          </div>
        ))}
      </dl>

      <p className="text-[12px] font-semibold text-[var(--c-muted)] tabular-numbers">
        {card.year.year} so far: {fmt(card.year.totalSteps)} steps · {card.year.totalKm} km ·{' '}
        {card.year.goalDays} goal day{card.year.goalDays === 1 ? '' : 's'}
      </p>
    </StitchCard>
  );
};
