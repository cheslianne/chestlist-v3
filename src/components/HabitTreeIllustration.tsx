import React from 'react';
import { motion } from 'motion/react';
import type { HabitTreeStage } from '../domain/habits';

interface HabitTreeIllustrationProps {
  stage: HabitTreeStage;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<HabitTreeIllustrationProps['size']>, string> = {
  xs: 'w-6 h-6',
  sm: 'w-9 h-9',
  md: 'w-20 h-20',
  lg: 'w-28 h-28',
};

/**
 * R-40 — Warm matte botanical 5-Stage Growing Habit Tree SVG.
 * Stage 1 (0%): Seed resting in warm soil
 * Stage 2 (1-39%): Fresh green Sprout
 * Stage 3 (40-69%): Growing Sapling with leaves
 * Stage 4 (70-99%): Budding tree with warm blossoms forming
 * Stage 5 (100%): Full Bloom canopy with terracotta & cream blossoms
 */
export const HabitTreeIllustration: React.FC<HabitTreeIllustrationProps> = ({
  stage,
  size = 'md',
  className = '',
}) => {
  return (
    <motion.svg
      key={stage}
      initial={{ scale: 0.92, opacity: 0.85 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24 }}
      viewBox="0 0 96 96"
      fill="none"
      aria-hidden="true"
      className={`${SIZE_CLASSES[size]} shrink-0 ${className}`}
    >
      {/* Warm soil mound */}
      <ellipse cx="48" cy="82" rx="28" ry="6.5" fill="var(--c-soft)" />
      <path
        d="M28 82c5-5 35-5 40 0"
        stroke="var(--c-border-strong)"
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* Stage 1: Seed */}
      {stage === 1 && (
        <g>
          <path
            d="M48 68c5.5 0 9 5.5 6.5 10.5-1.6 3.2-11.4 3.2-13 0C39 73.5 42.5 68 48 68Z"
            fill="var(--c-primary)"
          />
          <path
            d="M46 72c-1 2-1 4.5 0.5 6"
            stroke="#FFF8F6"
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity="0.7"
          />
        </g>
      )}

      {/* Stage 2: Sprout */}
      {stage === 2 && (
        <g>
          <path
            d="M48 80V56"
            stroke="var(--c-secondary)"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M48 62c-10-2-15-9-13-15 8-1 14 4 13 15Z"
            fill="var(--c-secondary)"
          />
          <path
            d="M48 58c10-2 15-9 13-15-8-1-14 4-13 15Z"
            fill="#6D8C54"
          />
        </g>
      )}

      {/* Stage 3: Sapling */}
      {stage === 3 && (
        <g>
          <path
            d="M48 81V43"
            stroke="#7B5544"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M48 60L35 50M48 54L61 45"
            stroke="#7B5544"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="33" cy="46" r="11" fill="#6D8C54" />
          <circle cx="62" cy="43" r="11" fill="var(--c-secondary)" />
          <circle cx="48" cy="35" r="14" fill="#5D7D47" />
        </g>
      )}

      {/* Stage 4: Budding */}
      {stage === 4 && (
        <g>
          <path
            d="M48 81V40"
            stroke="#7B5544"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M48 58L32 47M48 52L64 43"
            stroke="#7B5544"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <circle cx="31" cy="44" r="14" fill="#6D8C54" />
          <circle cx="64" cy="43" r="14" fill="var(--c-secondary)" />
          <circle cx="48" cy="30" r="18" fill="#526E3C" />
          {/* Warm emerging flower buds */}
          <circle cx="39" cy="27" r="4" fill="var(--c-primary-soft)" stroke="var(--c-primary)" strokeWidth="1.5" />
          <circle cx="57" cy="34" r="4" fill="var(--c-primary-soft)" stroke="var(--c-primary)" strokeWidth="1.5" />
          <circle cx="33" cy="45" r="3.5" fill="var(--c-primary-soft)" stroke="var(--c-primary)" strokeWidth="1.5" />
        </g>
      )}

      {/* Stage 5: Full Bloom */}
      {stage === 5 && (
        <g>
          <path
            d="M48 81V38"
            stroke="#6C493A"
            strokeWidth="6.5"
            strokeLinecap="round"
          />
          <path
            d="M48 60L30 48M48 53L66 44"
            stroke="#6C493A"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <circle cx="29" cy="45" r="15" fill="#6D8C54" />
          <circle cx="67" cy="44" r="15" fill="var(--c-secondary)" />
          <circle cx="48" cy="28" r="20" fill="#526E3C" />
          <circle cx="48" cy="42" r="14" fill="#6D8C54" />
          {/* Full warm blossoms */}
          <circle cx="37" cy="23" r="5" fill="var(--c-primary)" />
          <circle cx="37" cy="23" r="2" fill="#FFF8F6" />
          <circle cx="59" cy="25" r="5" fill="var(--c-primary)" />
          <circle cx="59" cy="25" r="2" fill="#FFF8F6" />
          <circle cx="48" cy="36" r="5.2" fill="#F3DFD8" stroke="var(--c-primary)" strokeWidth="1.6" />
          <circle cx="28" cy="46" r="4.5" fill="var(--c-primary)" />
          <circle cx="28" cy="46" r="1.8" fill="#FFF8F6" />
          <circle cx="67" cy="45" r="4.5" fill="#F3DFD8" stroke="var(--c-primary)" strokeWidth="1.6" />
        </g>
      )}
    </motion.svg>
  );
};
