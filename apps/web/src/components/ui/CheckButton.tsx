import * as React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/cn';
import { springPop } from '../../lib/motion';

export interface TactileCheckButtonProps extends Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'onChange'
> {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  /** Names what is being checked, e.g. "Mark Morning routine done". */
  label: string;
  shape?: 'square' | 'round';
  size?: 'sm' | 'md';
}

/**
 * Raised tactile check button: presses down, fills, and draws the check mark.
 */
export const TactileCheckButton: React.FC<TactileCheckButtonProps> = ({
  checked,
  onCheckedChange,
  label,
  shape = 'square',
  size = 'md',
  className,
  ...props
}) => {
  const box = size === 'sm' ? 'h-8 w-8' : 'h-11 w-11';
  return (
    <button
      type="button"
      aria-pressed={checked}
      aria-label={label}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'sk-raised inline-flex shrink-0 items-center justify-center outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
        shape === 'round' ? 'rounded-full' : 'rounded-[14px]',
        checked && 'border-transparent bg-[var(--c-secondary)]',
        box,
        className
      )}
      {...props}
    >
      <motion.svg
        viewBox="0 0 24 24"
        className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'}
        aria-hidden="true"
        initial={false}
        animate={{ scale: checked ? 1 : 0.9 }}
        transition={springPop}
      >
        <motion.path
          d="M5 12.5l4.5 4.5L19 7.5"
          fill="none"
          stroke="var(--c-on-secondary)"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        />
      </motion.svg>
    </button>
  );
};
