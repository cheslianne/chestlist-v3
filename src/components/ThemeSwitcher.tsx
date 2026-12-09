import React, { useState, useEffect, useRef } from 'react';
import { Palette, Check } from 'lucide-react';
import type { ThemeName } from '../types';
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

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  currentTheme,
  onThemeChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] transition-colors cursor-pointer"
        aria-label="Switch color theme"
        title="Switch color theme"
        aria-expanded={isOpen}
      >
        <Palette className="w-5 h-5" strokeWidth={2} />
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Select Stitch color theme"
          className="absolute right-0 mt-2 w-64 p-3.5 bg-[var(--c-card-pure)] rounded-[22px] shadow-xl border border-[var(--c-border-strong)] z-50 animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-muted)] px-1 mb-2.5">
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
        </div>
      )}
    </div>
  );
};
