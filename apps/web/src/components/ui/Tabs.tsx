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
  // Fade the edge that has more tabs past it, so a cut-off tab reads as "scroll for more" (ADR-061).
  const listRef = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState({ left: false, right: false });
  React.useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const update = () =>
      setEdges({
        left: el.scrollLeft > 2,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
      });
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro?.disconnect();
    };
  }, [items.length]);
  React.useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[data-state="active"]');
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [value]);
  const fade =
    edges.left && edges.right
      ? 'linear-gradient(to right, transparent, #000 28px, #000 calc(100% - 36px), transparent)'
      : edges.right
        ? 'linear-gradient(to right, #000 calc(100% - 36px), transparent)'
        : edges.left
          ? 'linear-gradient(to right, transparent, #000 28px)'
          : undefined;
  return (
    <TabsPrimitive.Root value={value} onValueChange={onValueChange} className={className}>
      <TabsPrimitive.List
        ref={listRef}
        aria-label={ariaLabel}
        className="sk-well flex w-full sm:inline-flex sm:w-auto max-w-full items-center gap-1 overflow-x-auto rounded-[16px] p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={fade ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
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
                'relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-[10px] px-3 sm:px-3.5 py-2 text-[13px] sm:text-xs font-bold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--c-primary-btn)]',
                isSelected
                  ? 'text-[var(--c-tertiary)] font-extrabold'
                  : 'text-[var(--c-muted)] hover:text-[var(--c-tertiary)]'
              )}
            >
              {isSelected && (
                <motion.span
                  layoutId={layoutId}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-0 -z-10 rounded-[11px] border border-[var(--c-border)] bg-[var(--c-card-pure)] sk-elevated"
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
