import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

const stitchCardVariants = cva(
  'rounded-[22px] border border-[var(--c-border)] p-5 transition-colors duration-200 shadow-[0_2px_10px_-4px_var(--c-shadow)]',
  {
    variants: {
      tone: {
        default: 'bg-[var(--c-card)]',
        pure: 'bg-[var(--c-card-pure)]',
        primarySoft: 'bg-[var(--c-primary-soft)] border-[var(--c-border-strong)]',
        secondarySoft: 'bg-[var(--c-secondary-soft)] border-[var(--c-border-strong)]',
      },
    },
    defaultVariants: {
      tone: 'default',
    },
  }
);

export interface StitchCardProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof stitchCardVariants> {}

export const StitchCard = React.forwardRef<HTMLDivElement, StitchCardProps>(
  ({ className, tone, ...props }, ref) => (
    <div ref={ref} className={cn(stitchCardVariants({ tone }), className)} {...props} />
  )
);
StitchCard.displayName = 'StitchCard';
