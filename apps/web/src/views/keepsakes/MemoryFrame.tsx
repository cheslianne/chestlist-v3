import React from 'react';
import type { MemoryFrameStyle } from '@chestlist/domain/types';
import { cn } from '../../lib/cn';

const SIZES = {
  sm: { polaroid: '!p-[3px] !pb-[13px]', stamp: '!p-[6px]', postmark: 0 },
  md: { polaroid: '!p-[5px] !pb-[22px]', stamp: '!p-[8px]', postmark: 0 },
  lg: { polaroid: '!p-[12px] !pb-[56px]', stamp: '!p-[14px]', postmark: 88 },
} as const;

/**
 * One photo in its frame (ADR-058): Polaroid, perforated postage stamp, or clean edge.
 * Used for calendar days, the day editor preview and the full-size photo, so all three
 * follow the frame she picks right away (even before she saves).
 */
export const MemoryFrame: React.FC<{
  frameStyle: MemoryFrameStyle;
  src: string;
  alt: string;
  size: keyof typeof SIZES;
  accentColor?: string;
  /** Short date for the stamp postmark or the Polaroid chin. */
  dateLabel?: string;
  /** Fit the frame inside its box (cells); otherwise it keeps the photo's own shape. */
  fill?: boolean;
  className?: string;
}> = ({ frameStyle, src, alt, size, accentColor, dateLabel, fill, className }) => {
  const s = SIZES[size];
  const img = (cls: string) => (
    <img src={src} alt={alt} loading="lazy" className={cls} draggable={false} />
  );

  if (frameStyle === 'instant_print') {
    return (
      <span data-frame="instant_print" className={cn('sk-polaroid block', s.polaroid, fill && 'h-full', className)}>
        {img(cn('sk-photo-well block w-full object-cover', fill ? 'h-full' : 'max-h-[60vh] object-contain'))}
        {size === 'lg' && dateLabel && (
          <span className="absolute bottom-3 left-4 font-hand text-[22px] text-[var(--c-tertiary)]">{dateLabel}</span>
        )}
      </span>
    );
  }

  if (frameStyle === 'postage_stamp') {
    return (
      <span data-frame="postage_stamp" className={cn('sk-stamp-wrap block', fill && 'h-full', className)}>
        <span className={cn('sk-stamp relative block', s.stamp, fill && 'h-full')}>
          <span
            className={cn('block overflow-hidden', fill && 'h-full')}
            style={accentColor ? { outline: `2px solid ${accentColor}`, outlineOffset: -2 } : undefined}
          >
            {img(cn('block w-full object-cover', fill ? 'h-full' : 'max-h-[60vh] object-contain'))}
          </span>
          {s.postmark > 0 && dateLabel && (
            <span
              aria-hidden="true"
              className="absolute top-1 right-1 rounded-full border-2 flex items-center justify-center rotate-[-14deg] opacity-60"
              style={{ width: s.postmark, height: s.postmark, borderColor: 'var(--c-tertiary)', color: 'var(--c-tertiary)' }}
            >
              <span className="absolute inset-[4px] rounded-full border" style={{ borderColor: 'var(--c-tertiary)' }} />
              <span className="font-extrabold tabular leading-none" style={{ fontSize: Math.max(9, s.postmark / 6) }}>
                {dateLabel}
              </span>
            </span>
          )}
        </span>
      </span>
    );
  }

  return (
    <span
      data-frame="clean_minimal"
      className={cn('block overflow-hidden rounded-[12px] border border-[var(--c-border-strong)]', fill && 'h-full', className)}
      style={accentColor ? { borderColor: accentColor } : undefined}
    >
      {img(cn('block w-full object-cover', fill ? 'h-full' : 'max-h-[60vh] object-contain'))}
    </span>
  );
};
