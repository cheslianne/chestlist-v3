import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

/**
 * 4 canonical Stitch UI Kit button variants (DESIGN_SYSTEM.md §7):
 * - primary:  WCAG AA `--c-primary-btn` fill, white Bold Poppins text
 * - secondary: contrasting `--c-secondary` fill, white Bold Poppins text
 * - inverted: `--c-tertiary` espresso/pine fill, white Bold Poppins text
 * - outlined: matte card fill with crisp `--c-border-strong` border
 */
const stitchButtonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[11px] font-bold tracking-[-0.01em] transition-all duration-150 cursor-pointer disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--c-primary-btn)] active:scale-[0.98]',
  {
    variants: {
      variant: {
        primary:
          'bg-[var(--c-primary-btn)] text-white hover:brightness-95 shadow-[0_6px_16px_-10px_var(--c-shadow)]',
        secondary:
          'bg-[var(--c-secondary)] text-[var(--c-on-secondary)] hover:brightness-95 shadow-[0_6px_16px_-10px_var(--c-shadow)]',
        inverted:
          'bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)] hover:opacity-92 shadow-[0_6px_16px_-10px_var(--c-shadow)]',
        outlined:
          'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[1.5px] border-[var(--c-border-strong)] hover:bg-[var(--c-soft)]',
        ghost:
          'bg-transparent text-[var(--c-tertiary)] hover:bg-[var(--c-soft)]',
      },
      size: {
        sm: 'h-9 px-3.5 text-xs',
        md: 'h-11 px-4.5 text-[13px]',
        lg: 'h-12 px-6 text-sm',
        icon: 'h-11 w-11 p-0 rounded-full',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
);

export interface StitchButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof stitchButtonVariants> {
  asChild?: boolean;
}

export const StitchButton = React.forwardRef<HTMLButtonElement, StitchButtonProps>(
  ({ className, variant, size, asChild = false, type = 'button', ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : type}
        className={cn(stitchButtonVariants({ variant, size }), className)}
        {...props}
      />
    );
  }
);
StitchButton.displayName = 'StitchButton';

export { stitchButtonVariants };
