import React from 'react';
import { EMOTIONS } from '@chestlist/domain/checkins';
import { cn } from '../../lib/cn';

const KNOWN = new Set(EMOTIONS.map((e) => e.key));

/**
 * Her bunny mood sticker for one of the 11 check-in moods (ADR-060), from /moods/<key>.webp.
 * Decorative by default; pass `label` when the sticker is the only thing naming the mood.
 * Unknown keys fall back to a soft dot in the mood's color.
 */
export const MoodSticker: React.FC<{
  moodKey: string;
  size?: number;
  label?: string;
  className?: string;
}> = ({ moodKey, size = 32, label, className }) => {
  if (!KNOWN.has(moodKey as (typeof EMOTIONS)[number]['key'])) {
    return (
      <span
        aria-hidden={label ? undefined : true}
        aria-label={label}
        role={label ? 'img' : undefined}
        className={cn('inline-block rounded-full', className)}
        style={{ width: size * 0.6, height: size * 0.6, backgroundColor: 'var(--c-muted)' }}
      />
    );
  }
  return (
    <img
      src={`/moods/${moodKey}.webp`}
      width={size}
      height={size}
      alt={label ?? ''}
      aria-hidden={label ? undefined : true}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={cn('inline-block select-none [filter:drop-shadow(0_1px_1px_var(--c-shadow))]', className)}
    />
  );
};
