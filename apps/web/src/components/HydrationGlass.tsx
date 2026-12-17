import React, { useEffect, useId, useRef, useState } from 'react';
import { Droplets, Minus, Plus } from 'lucide-react';
import { cn } from '../lib/cn';

interface HydrationGlassProps {
  cups: number;
  target: number;
  /** Called with the new cup count; the parent saves it (debounced). */
  onChange: (next: number) => void;
}

/**
 * A matte drinking glass that fills as she logs cups. The water surface moves with two slow
 * waves and ripples briefly on each new cup; motion stops under prefers-reduced-motion.
 * Colours come from the theme tokens, so it follows all 5 themes and Warm Dark Mode.
 */
export const HydrationGlass: React.FC<HydrationGlassProps> = ({ cups, target, onChange }) => {
  const clipId = useId();
  const [ripple, setRipple] = useState(0);
  const lastCups = useRef(cups);

  useEffect(() => {
    if (cups > lastCups.current) setRipple((r) => r + 1);
    lastCups.current = cups;
  }, [cups]);

  const safeTarget = Math.max(1, target);
  const level = Math.min(1, cups / safeTarget);
  // Inner glass spans y 14 → 150 in the 120×164 viewBox.
  const top = 14;
  const bottom = 150;
  const surfaceY = bottom - (bottom - top) * level;
  const done = cups >= safeTarget;

  return (
    <div className="flex items-center gap-4">
      <svg
        viewBox="0 0 120 164"
        className="w-[92px] h-[126px] shrink-0"
        role="img"
        aria-label={`Water glass ${Math.round(level * 100)}% full: ${cups} of ${safeTarget} cups`}
      >
        <defs>
          <clipPath id={clipId}>
            <path d="M14 12 L106 12 L96 150 Q95 156 89 156 L31 156 Q25 156 24 150 Z" />
          </clipPath>
        </defs>

        {/* Glass body: matte fill with a single top light */}
        <path
          d="M14 12 L106 12 L96 150 Q95 156 89 156 L31 156 Q25 156 24 150 Z"
          fill="var(--c-card-pure)"
          stroke="var(--c-border-strong)"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />

        <g clipPath={`url(#${clipId})`}>
          {level > 0 && (
            <g className="hydration-water" style={{ transform: `translateY(${surfaceY}px)` }}>
              {/* back wave, lighter */}
              <path
                className="hydration-wave hydration-wave--back"
                d="M-120 6 Q-90 0 -60 6 T0 6 T60 6 T120 6 T180 6 T240 6 V180 H-120 Z"
                fill="var(--c-secondary-soft)"
              />
              {/* front wave */}
              <path
                key={ripple}
                className="hydration-wave hydration-wave--front hydration-ripple"
                d="M-120 8 Q-90 2 -60 8 T0 8 T60 8 T120 8 T180 8 T240 8 V180 H-120 Z"
                fill="var(--c-secondary)"
                opacity="0.45"
              />
            </g>
          )}
          {/* engraved cup marks on the side */}
          {Array.from({ length: safeTarget - 1 }, (_, i) => {
            const y = bottom - ((bottom - top) * (i + 1)) / safeTarget;
            return (
              <line
                key={i}
                x1="88"
                x2="96"
                y1={y}
                y2={y}
                stroke="var(--c-border-strong)"
                strokeWidth="1"
                opacity="0.6"
              />
            );
          })}
        </g>

        {/* rim highlight */}
        <path
          d="M18 14 L102 14"
          stroke="var(--c-card)"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.9"
        />
        <path
          d="M30 24 L26 132"
          stroke="var(--c-card)"
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.5"
        />
      </svg>

      <div className="flex-1 min-w-0 space-y-2">
        <p className="text-2xl font-extrabold tabular-numbers text-[var(--c-tertiary)] leading-none">
          {cups}
          <span className="text-sm font-bold text-[var(--c-muted)]"> / {safeTarget} cups</span>
        </p>
        <p role="status" className="text-[12px] font-semibold text-[var(--c-muted)]">
          {done ? 'Goal reached. Nice one!' : `${safeTarget - cups} more to go today`}
        </p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChange(Math.min(cups + 1, 40))}
            className="inline-flex items-center gap-1.5 min-h-10 px-3.5 rounded-full text-xs font-extrabold bg-[var(--c-secondary)] text-[var(--c-on-secondary)] hover:opacity-90 active:scale-[0.97] transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <Droplets className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add a cup</span>
          </button>
          <button
            type="button"
            onClick={() => onChange(Math.max(0, cups - 1))}
            disabled={cups === 0}
            aria-label="Remove one cup"
            className={cn(
              'inline-flex items-center justify-center w-10 h-10 rounded-full border border-[var(--c-border)] bg-[var(--c-card-pure)] text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer',
              'disabled:opacity-40 disabled:cursor-not-allowed'
            )}
          >
            <Minus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
