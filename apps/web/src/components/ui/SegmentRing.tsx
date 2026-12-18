import * as React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/cn';
import { drawIn, stagger } from '../../lib/motion';

export interface RingSegment {
  key: string;
  label: string;
  /** 0..1 how much of this segment is done. */
  progress: number;
  color: string;
  icon?: React.ReactNode;
}

export interface SegmentRingProps {
  segments: RingSegment[];
  label: string;
  size?: number;
  className?: string;
  children?: React.ReactNode;
}

const C = 100;
const R = 78;
const W = 20;

function arcPath(a0: number, a1: number): string {
  const p = (a: number) => [C + R * Math.cos(a), C + R * Math.sin(a)] as const;
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${R} ${R} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/**
 * Ring split into rounded segments (one per habit); each fills by its progress and
 * draws in one after another. Icons sit on the segment's middle.
 */
export const SegmentRing: React.FC<SegmentRingProps> = ({
  segments,
  label,
  size = 240,
  className,
  children,
}) => {
  const n = Math.max(1, segments.length);
  // Round caps reach W/2 past each end, so the gap must cover both caps plus air.
  const gap = n > 1 ? W / R + 0.14 : 0;
  const span = (2 * Math.PI) / n;

  return (
    <div
      className={cn('relative mx-auto', className)}
      style={{ width: size, maxWidth: '100%', aspectRatio: '1' }}
    >
      <svg
        viewBox="0 0 200 200"
        className="block h-full w-full"
        role={label ? 'img' : undefined}
        aria-label={label || undefined}
        aria-hidden={label ? undefined : true}
      >
        {segments.map((s, i) => {
          const a0 = -Math.PI / 2 + i * span + gap / 2;
          const a1 = a0 + span - gap;
          const d = arcPath(a0, a1);
          return (
            <g key={s.key}>
              <path
                d={d}
                fill="none"
                stroke={`color-mix(in srgb, ${s.color} 28%, var(--c-card-pure))`}
                strokeWidth={W}
                strokeLinecap="round"
              />
              {s.progress > 0 && (
                <motion.path
                  d={d}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={W}
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: Math.max(0, Math.min(1, s.progress)) }}
                  transition={drawIn(stagger(i, 0.08))}
                />
              )}
              {label && (
                <title>{`${s.label}: ${Math.round(Math.max(0, Math.min(1, s.progress)) * 100)}%`}</title>
              )}
            </g>
          );
        })}
      </svg>
      {segments.map((s, i) => {
        if (!s.icon) return null;
        const a = -Math.PI / 2 + i * span + span / 2;
        const x = 50 + (R / 2) * Math.cos(a);
        const y = 50 + (R / 2) * Math.sin(a);
        return (
          <span
            key={`${s.key}-icon`}
            aria-hidden="true"
            className="absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
            style={{ left: `${x}%`, top: `${y}%` }}
          >
            {s.icon}
          </span>
        );
      })}
      {children && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          {children}
        </div>
      )}
    </div>
  );
};
