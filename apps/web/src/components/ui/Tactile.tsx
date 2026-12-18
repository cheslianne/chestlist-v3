import * as React from 'react';
import { cn } from '../../lib/cn';

type PaperVariant = 'plain' | 'ruled' | 'margin';

export interface TactilePaperProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: PaperVariant;
  /** Soft stacked-page edge behind the sheet. */
  stacked?: boolean;
}

/** Matte paper sheet with 3.5% grain; ruled lines lock to a 28px baseline. */
export const TactilePaper = React.forwardRef<HTMLDivElement, TactilePaperProps>(
  ({ variant = 'plain', stacked = false, className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'sk-paper rounded-[18px]',
        variant === 'ruled' && 'sk-paper--ruled',
        variant === 'margin' && 'sk-paper--margin',
        stacked && 'sk-paper--stacked',
        className
      )}
      {...props}
    />
  )
);
TactilePaper.displayName = 'TactilePaper';

/** Receipt slip with a torn zigzag bottom edge. */
export const TactileReceipt = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div className="sk-receipt-wrap">
    <div
      ref={ref}
      className={cn('sk-receipt rounded-t-[10px] px-5 pb-6 pt-4', className)}
      {...props}
    />
  </div>
));
TactileReceipt.displayName = 'TactileReceipt';

export interface TactileStickyProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Small tilt in degrees, e.g. -2 or 1.5. */
  tilt?: number;
  pinned?: boolean;
}

/** Sticky note with a slight tilt and an optional matte pushpin. */
export const TactileSticky = React.forwardRef<HTMLDivElement, TactileStickyProps>(
  ({ tilt = 0, pinned = false, className, style, children, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('sk-sticky relative rounded-[6px] p-4', className)}
      style={{ transform: tilt ? `rotate(${tilt}deg)` : undefined, ...style }}
      {...props}
    >
      {pinned && <TactilePushpin className="absolute -top-2.5 left-1/2 -translate-x-1/2" />}
      {children}
    </div>
  )
);
TactileSticky.displayName = 'TactileSticky';

/** Matte pushpin with a soft cast shadow. Decorative. */
export const TactilePushpin: React.FC<{ className?: string; tone?: string }> = ({
  className,
  tone = 'var(--sk-pin)',
}) => (
  <svg width="18" height="20" viewBox="0 0 18 20" aria-hidden="true" className={className}>
    <ellipse cx="11" cy="17.5" rx="5" ry="1.6" fill="var(--c-shadow)" />
    <circle cx="9" cy="8" r="7" fill={tone} />
    <ellipse cx="6.8" cy="5.6" rx="2.6" ry="1.8" fill="var(--sk-highlight)" />
  </svg>
);

/** Wooden shelf ledge for jars, books and medals. Decorative. */
export const TactileShelf: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('sk-shelf', className)} aria-hidden="true" />
);
