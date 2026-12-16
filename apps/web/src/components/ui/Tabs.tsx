import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { motion } from 'motion/react';
import { cn } from '../../lib/cn';

export interface AnimatedTabItem {
  value: string;
  label: string;
  badge?: React.ReactNode;
}

interface StitchAnimatedTabsProps {
  value: string;
  onValueChange: (value: string) => void;
  items: readonly AnimatedTabItem[];
  ariaLabel: string;
  /**
   * id of the single `StitchTabPanel` that shows the selected tab's content. When given, the
   * selected tab points at it with `aria-controls`; without it no tab claims a panel, because
   * Radix's default `aria-controls` targets per-tab panels that these views never render.
   */
  panelId?: string;
  layoutId?: string;
  className?: string;
  children?: React.ReactNode;
}

/**
 * Animate UI + Radix Tabs primitive: keyboard-accessible horizontal sub-tabs with
 * a spring-gliding matte Stitch active indicator (WCAG 1.4.1 shape + border safe).
 */
export const StitchAnimatedTabs: React.FC<StitchAnimatedTabsProps> = ({
  value,
  onValueChange,
  items,
  ariaLabel,
  panelId,
  layoutId = 'stitch-subtab-pill',
  className,
  children,
}) => {
  const fallbackId = React.useId();
  const idBase = panelId ?? fallbackId;
  return (
    <TabsPrimitive.Root value={value} onValueChange={onValueChange} className={className}>
      <TabsPrimitive.List
        aria-label={ariaLabel}
        className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-[14px] border border-[var(--c-border)] bg-[var(--c-soft)] p-1"
      >
        {items.map((item) => {
          const isSelected = value === item.value;
          return (
            <TabsPrimitive.Trigger
              key={item.value}
              value={item.value}
              id={stitchTabId(idBase, item.value)}
              aria-controls={isSelected && panelId ? panelId : undefined}
              className={cn(
                'relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--c-primary-btn)]',
                isSelected
                  ? 'text-[var(--c-tertiary)] font-extrabold'
                  : 'text-[var(--c-muted)] hover:text-[var(--c-tertiary)]'
              )}
            >
              {isSelected && (
                <motion.span
                  layoutId={layoutId}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-0 -z-10 rounded-[10px] border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] shadow-[0_2px_8px_-4px_var(--c-shadow)]"
                />
              )}
              <span>{item.label}</span>
              {item.badge}
            </TabsPrimitive.Trigger>
          );
        })}
      </TabsPrimitive.List>
      {children}
    </TabsPrimitive.Root>
  );
};

export const StitchTabContent = TabsPrimitive.Content;

/** Stable DOM id of a `StitchAnimatedTabs` trigger, shared with `StitchTabPanel`'s `aria-labelledby`. */
export function stitchTabId(panelId: string, value: string): string {
  return `${panelId}-tab-${value}`;
}

interface StitchTabPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Same id passed to `StitchAnimatedTabs` as `panelId`. */
  panelId: string;
  /** The currently selected tab value. */
  activeValue: string;
}

/**
 * The one `role="tabpanel"` region for a `StitchAnimatedTabs` bar whose content is rendered
 * conditionally outside the Radix root (WCAG 4.1.2: every `aria-controls` must resolve).
 */
export const StitchTabPanel: React.FC<StitchTabPanelProps> = ({
  panelId,
  activeValue,
  children,
  className,
  ...rest
}) => (
  <div
    role="tabpanel"
    id={panelId}
    aria-labelledby={stitchTabId(panelId, activeValue)}
    tabIndex={0}
    className={cn(
      'rounded-[12px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--c-primary-btn)]',
      className
    )}
    {...rest}
  >
    {children}
  </div>
);
