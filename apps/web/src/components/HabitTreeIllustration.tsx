import React from 'react';
import { motion } from 'motion/react';
import type { HabitTreeStage } from '@chestlist/domain/habits';
import type { TreeIconPack } from '@chestlist/domain/types';

interface HabitTreeIllustrationProps {
  stage: HabitTreeStage;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  pack?: TreeIconPack;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<HabitTreeIllustrationProps['size']>, string> = {
  xs: 'w-6 h-6',
  sm: 'w-9 h-9',
  md: 'w-20 h-20',
  lg: 'w-28 h-28',
};

const PACK_PALETTE: Record<
  TreeIconPack,
  {
    trunk: string;
    canopyMain: string;
    canopyLeft: string;
    canopyRight: string;
    blossomPrimary: string;
    blossomSoft: string;
    blossomCenter: string;
  }
> = {
  botanical: {
    trunk: '#7B5544',
    canopyMain: '#526E3C',
    canopyLeft: '#6D8C54',
    canopyRight: 'var(--c-secondary)',
    blossomPrimary: 'var(--c-primary)',
    blossomSoft: 'var(--c-primary-soft)',
    blossomCenter: '#FFF8F6',
  },
  sakura: {
    trunk: '#6E4C53',
    canopyMain: '#D988A0',
    canopyLeft: '#E6A7B9',
    canopyRight: '#C46F88',
    blossomPrimary: '#FFF5F8',
    blossomSoft: '#F9DDE6',
    blossomCenter: '#C45B76',
  },
  pine: {
    trunk: '#694938',
    canopyMain: '#2E5C4E',
    canopyLeft: '#3E7261',
    canopyRight: '#244A3F',
    blossomPrimary: '#E3A456',
    blossomSoft: '#F6E5D0',
    blossomCenter: '#FFF8F0',
  },
};

/**
 * R-40 — Warm matte botanical 5-Stage Growing Habit Tree SVG.
 * Supports swappable styles: Botanical (default), Sakura, and Pine (Phase D).
 * Stage 1 (0%): Seed resting in warm soil
 * Stage 2 (1-39%): Fresh Sprout
 * Stage 3 (40-69%): Growing Sapling with leaves
 * Stage 4 (70-99%): Budding tree with warm blossoms forming
 * Stage 5 (100%): Full Bloom canopy
 */
export const HabitTreeIllustration: React.FC<HabitTreeIllustrationProps> = ({
  stage,
  size = 'md',
  pack = 'botanical',
  className = '',
}) => {
  const palette = PACK_PALETTE[pack] ?? PACK_PALETTE.botanical;

  return (
    <motion.svg
      key={`${pack}-${stage}`}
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
            fill={palette.blossomPrimary === '#FFF5F8' ? '#C45B76' : palette.blossomPrimary}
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
            stroke={palette.canopyRight}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M48 62c-10-2-15-9-13-15 8-1 14 4 13 15Z"
            fill={palette.canopyRight}
          />
          <path
            d="M48 58c10-2 15-9 13-15-8-1-14 4-13 15Z"
            fill={palette.canopyLeft}
          />
        </g>
      )}

      {/* Stage 3: Sapling */}
      {stage === 3 && (
        <g>
          <path
            d="M48 81V43"
            stroke={palette.trunk}
            strokeWidth="5"
            strokeLinecap="round"
          />
          {pack === 'pine' ? (
            <>
              <polygon points="48,22 30,52 66,52" fill={palette.canopyMain} />
              <polygon points="48,36 27,66 69,66" fill={palette.canopyLeft} />
            </>
          ) : (
            <>
              <path
                d="M48 60L35 50M48 54L61 45"
                stroke={palette.trunk}
                strokeWidth="3"
                strokeLinecap="round"
              />
              <circle cx="33" cy="46" r="11" fill={palette.canopyLeft} />
              <circle cx="62" cy="43" r="11" fill={palette.canopyRight} />
              <circle cx="48" cy="35" r="14" fill={palette.canopyMain} />
            </>
          )}
        </g>
      )}

      {/* Stage 4: Budding */}
      {stage === 4 && (
        <g>
          <path
            d="M48 81V40"
            stroke={palette.trunk}
            strokeWidth="6"
            strokeLinecap="round"
          />
          {pack === 'pine' ? (
            <>
              <polygon points="48,16 32,42 64,42" fill={palette.canopyMain} />
              <polygon points="48,28 26,56 70,56" fill={palette.canopyLeft} />
              <polygon points="48,42 22,70 74,70" fill={palette.canopyRight} />
            </>
          ) : (
            <>
              <path
                d="M48 58L32 47M48 52L64 43"
                stroke={palette.trunk}
                strokeWidth="3.2"
                strokeLinecap="round"
              />
              <circle cx="31" cy="44" r="14" fill={palette.canopyLeft} />
              <circle cx="64" cy="43" r="14" fill={palette.canopyRight} />
              <circle cx="48" cy="30" r="18" fill={palette.canopyMain} />
            </>
          )}
          {/* Warm emerging buds / lights */}
          <circle cx="39" cy="31" r="4" fill={palette.blossomSoft} stroke={palette.blossomPrimary} strokeWidth="1.5" />
          <circle cx="57" cy="38" r="4" fill={palette.blossomSoft} stroke={palette.blossomPrimary} strokeWidth="1.5" />
          <circle cx="36" cy="52" r="3.5" fill={palette.blossomSoft} stroke={palette.blossomPrimary} strokeWidth="1.5" />
        </g>
      )}

      {/* Stage 5: Full Bloom */}
      {stage === 5 && (
        <g>
          <path
            d="M48 81V38"
            stroke={palette.trunk}
            strokeWidth="6.5"
            strokeLinecap="round"
          />
          {pack === 'pine' ? (
            <>
              <polygon points="48,14 32,40 64,40" fill={palette.canopyMain} />
              <polygon points="48,27 25,56 71,56" fill={palette.canopyLeft} />
              <polygon points="48,41 20,71 76,71" fill={palette.canopyRight} />
            </>
          ) : (
            <>
              <path
                d="M48 60L30 48M48 53L66 44"
                stroke={palette.trunk}
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <circle cx="29" cy="45" r="15" fill={palette.canopyLeft} />
              <circle cx="67" cy="44" r="15" fill={palette.canopyRight} />
              <circle cx="48" cy="28" r="20" fill={palette.canopyMain} />
              <circle cx="48" cy="42" r="14" fill={palette.canopyLeft} />
            </>
          )}
          {/* Full warm blossoms / golden pine cones */}
          <circle cx="38" cy="26" r="4.8" fill={palette.blossomPrimary} />
          <circle cx="38" cy="26" r="1.9" fill={palette.blossomCenter} />
          <circle cx="58" cy="28" r="4.8" fill={palette.blossomPrimary} />
          <circle cx="58" cy="28" r="1.9" fill={palette.blossomCenter} />
          <circle cx="48" cy="39" r="5" fill={palette.blossomSoft} stroke={palette.blossomPrimary} strokeWidth="1.5" />
          <circle cx="32" cy="52" r="4.3" fill={palette.blossomPrimary} />
          <circle cx="32" cy="52" r="1.7" fill={palette.blossomCenter} />
          <circle cx="63" cy="53" r="4.3" fill={palette.blossomSoft} stroke={palette.blossomPrimary} strokeWidth="1.5" />
        </g>
      )}
    </motion.svg>
  );
};
