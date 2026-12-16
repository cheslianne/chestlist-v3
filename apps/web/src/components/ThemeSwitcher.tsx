import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Palette, Check } from 'lucide-react';
import type { ThemeName } from '@chestlist/domain/types';
import { STITCH_THEMES } from '../lib/themes';

interface ThemeSwitcherProps {
  currentTheme: ThemeName;
  onThemeChange: (theme: ThemeName) => void;
}

export const THEMES_LIST = STITCH_THEMES.map((t) => ({
  id: t.id,
  label: t.label,
  shortLabel: t.shortLabel,
  primary: t.primary,
  secondary: t.secondary,
  tertiary: t.tertiary,
  container: t.card,
  surface: t.canvas,
  textColor: t.tertiary,
}));

const POPOVER_WIDTH = 264;
const POPOVER_ESTIMATED_HEIGHT = 330;
const VIEWPORT_MARGIN = 12;

interface PopoverCoords {
  top?: number;
  bottom?: number;
  left: number;
  openUpward: boolean;
}

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  currentTheme,
  onThemeChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords>({
    bottom: 72,
    left: 16,
    openUpward: true,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const computeCoords = useCallback((): PopoverCoords => {
    const trigger = triggerRef.current;
    if (!trigger) {
      return { bottom: 72, left: 16, openUpward: true };
    }
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const spaceBelow = vh - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < POPOVER_ESTIMATED_HEIGHT && spaceAbove > spaceBelow;

    // Prefer left-aligned when trigger sits on the left half (e.g. VerticalSidebar),
    // right-aligned when trigger sits on the right half (e.g. MobileHeaderBar / Navbar).
    const isOnLeftHalf = rect.left + rect.width / 2 < vw / 2;
    const desiredLeft = isOnLeftHalf ? rect.left : rect.right - POPOVER_WIDTH;
    const clampedLeft = Math.max(
      VIEWPORT_MARGIN,
      Math.min(vw - POPOVER_WIDTH - VIEWPORT_MARGIN, desiredLeft)
    );

    if (openUpward) {
      const bottom = Math.max(VIEWPORT_MARGIN, vh - rect.top + 8);
      return { bottom, left: clampedLeft, openUpward: true };
    }
    const top = Math.max(VIEWPORT_MARGIN, rect.bottom + 8);
    return { top, left: clampedLeft, openUpward: false };
  }, []);

  const handleToggle = () => {
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        setCoords(computeCoords());
      }
      return next;
    });
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleReposition = () => {
      setCoords(computeCoords());
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, computeCoords]);

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        className="w-10 h-10 rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] flex items-center justify-center text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] transition-colors cursor-pointer"
        aria-label="Switch color theme"
        title="Switch color theme"
        aria-expanded={isOpen}
      >
        <Palette className="w-4 h-4 text-[var(--c-primary-ink)]" strokeWidth={2.2} />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Select Stitch color theme"
            style={{
              position: 'fixed',
              width: `${POPOVER_WIDTH}px`,
              left: `${coords.left}px`,
              ...(coords.openUpward
                ? { bottom: `${coords.bottom}px` }
                : { top: `${coords.top}px` }),
              maxHeight: `calc(100vh - ${VIEWPORT_MARGIN * 2}px)`,
            }}
            className="overflow-y-auto p-3.5 bg-[var(--c-card-pure)] rounded-[22px] shadow-2xl border border-[var(--c-border-strong)] z-[80] animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--c-muted)] px-1 mb-2.5">
              Color Theme
            </div>

            <div className="space-y-1.5">
              {THEMES_LIST.map((theme) => {
                const isSelected = currentTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => {
                      onThemeChange(theme.id);
                      setIsOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 p-2.5 rounded-[12px] border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[var(--c-primary-btn)] bg-[var(--c-primary-soft)]'
                        : 'border-[var(--c-border)] bg-[var(--c-card)] hover:bg-[var(--c-soft)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="inline-flex items-center shrink-0" aria-hidden="true">
                        <span
                          className="w-4 h-4 rounded-full border border-black/15"
                          style={{ backgroundColor: theme.primary }}
                        />
                        <span
                          className="w-4 h-4 -ml-1.5 rounded-full border border-black/15"
                          style={{ backgroundColor: theme.secondary }}
                        />
                        <span
                          className="w-4 h-4 -ml-1.5 rounded-full border border-black/15"
                          style={{ backgroundColor: theme.tertiary }}
                        />
                      </span>
                      <span className="text-xs font-bold text-[var(--c-tertiary)] truncate">
                        {theme.label}
                      </span>
                    </div>
                    {isSelected && (
                      <span className="w-5 h-5 rounded-full bg-[var(--c-primary-btn)] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

