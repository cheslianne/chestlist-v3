import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { springSoft } from '../../lib/motion';

interface VinylRecordProps {
  playing: boolean;
  /** Album art for the center label; falls back to labelColor. */
  artworkUrl?: string | null;
  labelColor?: string;
  size?: number;
  onArtworkError?: () => void;
}

/**
 * Retro vinyl (ADR-058, C6 visual only): a record half out of its cardboard sleeve, fine
 * grooves, a sheen that stays still while the record turns, a matte center label with the
 * spindle hole, and a tonearm that swings onto the record while it plays.
 */
export const VinylRecord: React.FC<VinylRecordProps> = ({
  playing,
  artworkUrl,
  labelColor,
  size = 112,
  onArtworkError,
}) => {
  const reduce = useReducedMotion();
  const spin = playing && !reduce;
  return (
    <div className="relative shrink-0" style={{ width: size * 1.32, height: size }} aria-hidden="true">
      {/* Sleeve behind the record */}
      <div className="sk-sleeve absolute top-0 left-0" style={{ width: size, height: size }}>
        <span
          className="absolute inset-[18%] rounded-full border-2 border-dashed opacity-40"
          style={{ borderColor: 'var(--c-tertiary)' }}
        />
      </div>

      {/* Record slides out of the sleeve while playing */}
      <motion.div
        className="absolute top-0"
        style={{ width: size, height: size }}
        initial={false}
        animate={{ left: playing ? size * 0.3 : size * 0.18 }}
        transition={springSoft}
      >
        <motion.div
          className="sk-vinyl absolute inset-0 flex items-center justify-center"
          animate={spin ? { rotate: 360 } : { rotate: 0 }}
          transition={spin ? { repeat: Infinity, ease: 'linear', duration: 3.2 } : { duration: 0.6 }}
        >
          <div
            className="relative rounded-full overflow-hidden flex items-center justify-center"
            style={{
              width: size * 0.38,
              height: size * 0.38,
              backgroundColor: labelColor || 'var(--c-primary-soft)',
              boxShadow: 'inset 0 0 0 2px color-mix(in srgb, var(--sk-vinyl) 60%, transparent)',
            }}
          >
            {artworkUrl && (
              <img src={artworkUrl} alt="" onError={onArtworkError} className="absolute inset-0 w-full h-full object-cover" />
            )}
            <span
              className="relative z-10 rounded-full"
              style={{
                width: size * 0.06,
                height: size * 0.06,
                backgroundColor: 'var(--c-canvas)',
                boxShadow: 'inset 0 1px 1px var(--c-shadow)',
              }}
            />
          </div>
        </motion.div>
        <div className="sk-vinyl-sheen absolute inset-0" />
      </motion.div>

      {/* Tonearm: pivots from the top right corner */}
      <motion.svg
        viewBox="0 0 40 80"
        className="absolute z-10"
        style={{ width: size * 0.36, height: size * 0.72, top: -size * 0.04, right: -size * 0.02, originX: '70%', originY: '12%' }}
        initial={false}
        animate={{ rotate: playing ? 24 : -4 }}
        transition={springSoft}
      >
        <circle cx="28" cy="10" r="8" fill="var(--sk-metal-dark)" />
        <circle cx="28" cy="10" r="5.5" fill="var(--sk-metal)" />
        <circle cx="28" cy="10" r="1.8" fill="var(--sk-metal-dark)" />
        <path d="M28 12 L27 56 Q26.5 64 20 68" stroke="var(--sk-metal)" strokeWidth="2.6" fill="none" strokeLinecap="round" />
        <rect x="13" y="64" width="10" height="7" rx="1.5" transform="rotate(-35 18 67)" fill="var(--c-tertiary)" />
      </motion.svg>
    </div>
  );
};
