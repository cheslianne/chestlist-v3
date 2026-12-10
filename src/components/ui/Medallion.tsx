import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

const medallionVariants = cva(
  'inline-flex shrink-0 items-center justify-center rounded-full shadow-[0_4px_12px_-6px_var(--c-shadow)]',
  {
    variants: {
      tone: {
        primary: 'bg-[var(--c-primary)] text-white',
        secondary: 'bg-[var(--c-secondary)] text-[var(--c-on-secondary)]',
        tertiary: 'bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)]',
        alert: 'bg-[var(--c-alert)] text-white',
      },
      size: {
        sm: 'h-8 w-8',
        md: 'h-10 w-10',
        lg: 'h-12 w-12',
      },
    },
    defaultVariants: {
      tone: 'primary',
      size: 'md',
    },
  }
);

export interface StitchMedallionProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof medallionVariants> {}

export const StitchMedallion: React.FC<StitchMedallionProps> = ({
  className,
  tone,
  size,
  ...props
}) => <span className={cn(medallionVariants({ tone, size }), className)} {...props} />;
