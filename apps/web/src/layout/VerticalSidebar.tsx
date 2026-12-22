import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  Compass,
  Home,
  CalendarDays,
  Sparkles,
  Wallet,
  BookHeart,
  Eye,
  EyeOff,
  Bell,
  PanelLeftClose,
  PanelLeftOpen,
  Download,
  KeyRound,
  LogOut,
  Tags,
  Music,
  RefreshCw,
  AlertTriangle,
  AlertCircle,
  Check,
  ChevronRight,
  Sun,
  Moon,
  Trees,
  BookOpen,
  GraduationCap,
  Mountain,
} from 'lucide-react';
import type {
  CategoryConfig,
  ColorMode,
  DebtReminder,
  PrimarySpace,
  SongLanguage,
  ThemeName,
  TreeIconPack,
  UserProfile,
} from '@chestlist/domain/types';
import * as api from '../api';
import { formatPHP } from '@chestlist/domain/money';
import { CATEGORY_WARNING_THRESHOLD_PERCENT } from '@chestlist/domain/budget';
import { isDevDemoModeEnabled } from '../lib/demoMode';
import { SpotifyConnectBox } from '../components/SpotifyConnectBox';
import { ChestIcon } from '../components/Navbar';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { PRIMARY_SPACES } from './navigation';
import { cn } from '../lib/cn';
import { Icon3D, type Icon3DName } from '../components/ui/Icon3D';

export interface CategoryWithUsage extends CategoryConfig {
  spentCentavos: number;
  percent: number;
}

export interface ShellControlsProps {
  activeSpace: PrimarySpace;
  onSelectSpace: (space: PrimarySpace) => void;
  currentTheme: ThemeName;
  onThemeChange: (theme: ThemeName) => void;
  colorMode: ColorMode;
  onToggleColorMode: () => void;
  treeIconPack: TreeIconPack;
  onTreeIconPackChange: (pack: TreeIconPack) => void;
  discreteMode: boolean;
  onToggleDiscreteMode: () => void;
  activeReminders: DebtReminder[];
  categoryLimits: CategoryWithUsage[];
  onNavigateDebtReminder: () => void;
  onNavigateBudgetAlert: () => void;
  user: UserProfile | null;
  onExportData: () => void;
  onResetData: () => void;
  onOpenLogoutModal: () => void;
  autoReadMoodOnSave: boolean;
  onToggleAutoReadMoodOnSave: (enabled: boolean) => void;
  onOpenCategoriesModal: () => void;
  onOpenAiTasteModal: () => void;
  /** Push reminders settings (ADR-039). */
  onOpenReminders?: () => void;
  /** Opens the first-use setup again (ADR-040). */
  onOpenSetup?: () => void;
  onChangePassword?: () => void;
}

export function getSpaceIcon(space: PrimarySpace) {
  switch (space) {
    case 'overview':
      return Home;
    case 'planner':
      return CalendarDays;
    case 'energy-cycle':
      return Sparkles;
    case 'finances':
      return Wallet;
    case 'keepsakes':
      return BookHeart;
    case 'library':
      return BookOpen;
    case 'learning':
      return GraduationCap;
    case 'bucket-list':
      return Mountain;
  }
}

/** 3D icon per space for the sidebar and the phone dock (ADR-050). */
export const SPACE_ICON_3D: Record<PrimarySpace, Icon3DName> = {
  overview: 'house',
  planner: 'spiral-calendar',
  'energy-cycle': 'high-voltage',
  finances: 'purse',
  keepsakes: 'notebook-with-decorative-cover',
  library: 'books',
  learning: 'graduation-cap',
  'bucket-list': 'glowing-star',
};

/** Space icon that hops a little when its space becomes active. */
export const SpaceNavIcon: React.FC<{ space: PrimarySpace; active: boolean; size?: number }> = ({
  space,
  active,
  size = 24,
}) => (
  <motion.span
    className="inline-flex"
    initial={false}
    animate={active ? { y: [0, -4, 0], scale: [1, 1.12, 1] } : { y: 0, scale: 1 }}
    transition={{ duration: 0.45, ease: [0.34, 1.56, 0.64, 1] }}
    style={{ filter: active ? 'none' : 'saturate(0.55) opacity(0.8)' }}
  >
    <Icon3D name={SPACE_ICON_3D[space]} size={size} />
  </motion.span>
);

interface VerticalSidebarProps extends ShellControlsProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const VerticalSidebar: React.FC<VerticalSidebarProps> = ({
  activeSpace,
  onSelectSpace,
  currentTheme,
  onThemeChange,
  colorMode,
  onToggleColorMode,
  treeIconPack,
  onTreeIconPackChange,
  discreteMode,
  onToggleDiscreteMode,
  activeReminders,
  categoryLimits,
  onNavigateDebtReminder,
  onNavigateBudgetAlert,
  user,
  onExportData,
  onResetData,
  onOpenLogoutModal,
  autoReadMoodOnSave,
  onToggleAutoReadMoodOnSave,
  onOpenCategoriesModal,
  onOpenAiTasteModal,
  onOpenReminders,
  onOpenSetup,
  onChangePassword,
  collapsed,
  onToggleCollapse,
}) => {
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [songLanguage, setSongLanguage] = useState<SongLanguage>('Mixed');

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void api
      .getSongLanguageSetting()
      .then(setSongLanguage)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onOutsideClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setIsNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsNotifOpen(false);
        setIsProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutsideClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const warningCategories = categoryLimits.filter(
    (c) => c.limitCentavos > 0 && c.percent >= CATEGORY_WARNING_THRESHOLD_PERCENT
  );
  const alertCount = activeReminders.length + warningCategories.length;
  const userInitial = (user?.name || user?.email || 'C').trim().charAt(0).toUpperCase();

  const handleSongLanguageChange = async (lang: SongLanguage) => {
    setSongLanguage(lang);
    try {
      await api.setSongLanguageSetting(lang);
    } catch {
      // ignore
    }
  };

  return (
    <aside
      aria-label="Primary navigation"
      className={cn(
        'hidden md:flex flex-col justify-between shrink-0 sticky top-0 h-screen border-r border-[var(--c-border-strong)] bg-[var(--c-card)] transition-[width] duration-200 z-30',
        collapsed ? 'w-[78px] px-2.5 py-5' : 'w-[240px] px-4 py-5'
      )}
    >
      {/* Top: Brand + Collapse toggle + 5 Primary Spaces */}
      <div className="space-y-6">
        <div
          className={cn(
            'flex items-center',
            collapsed ? 'justify-center flex-col gap-2.5' : 'justify-between px-1'
          )}
        >
          <button
            type="button"
            onClick={() => onSelectSpace('overview')}
            className="flex items-center gap-2.5 cursor-pointer group text-left"
          >
            <div className="w-10 h-10 rounded-[14px] bg-[var(--c-primary-soft)] border border-[var(--c-border-strong)] text-[var(--c-primary-ink)] flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
              <ChestIcon className="w-5 h-5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <span className="block text-[17px] font-extrabold tracking-tight text-[var(--c-tertiary)] leading-none">
                  Chestlist
                </span>
                <span className="block text-[12px] font-bold text-[var(--c-muted)] mt-1">
                  Life &amp; Finance
                </span>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="w-8 h-8 rounded-[10px] flex items-center justify-center text-[var(--c-muted)] hover:text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] transition-colors cursor-pointer"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* 5 Stitch Primary Spaces */}
        <nav className="space-y-1.5" aria-label="Spaces">
          {PRIMARY_SPACES.map((space) => {
            const isActive = activeSpace === space.id;
            return (
              <button
                key={space.id}
                type="button"
                onClick={() => onSelectSpace(space.id)}
                aria-current={isActive ? 'page' : undefined}
                title={collapsed ? space.label : undefined}
                className={cn(
                  'relative w-full flex items-center gap-3 rounded-[14px] text-left transition-colors cursor-pointer min-h-[44px]',
                  collapsed ? 'justify-center px-2 py-2.5' : 'px-3.5 py-2.5',
                  isActive
                    ? 'text-[var(--c-tertiary)] font-extrabold'
                    : 'text-[var(--c-muted)] font-bold hover:text-[var(--c-tertiary)] hover:bg-[var(--c-soft)]/70'
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="stitch-sidebar-active-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 -z-10 rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] sk-elevated"
                  />
                )}
                <SpaceNavIcon space={space.id} active={isActive} />
                {!collapsed && <span className="text-[13px] truncate">{space.label}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Utility Tray: Discrete Mode + Theme + Alerts + Profile */}
      <div className="space-y-2.5 pt-4 border-t border-[var(--c-border)]">
        {/* Discrete Mode Eye Toggle (ADR-023) */}
        <button
          type="button"
          onClick={onToggleDiscreteMode}
          aria-pressed={discreteMode}
          title={
            discreteMode
              ? 'Discrete Mode is ON (balances & cycle labels masked)'
              : 'Turn on Discrete Mode for public or school screens'
          }
          className={cn(
            'w-full flex items-center rounded-[12px] border transition-colors cursor-pointer min-h-[40px]',
            collapsed ? 'justify-center p-2' : 'justify-between px-3 py-2',
            discreteMode
              ? 'bg-[var(--c-secondary-soft)] border-[var(--c-secondary)] text-[var(--c-secondary-ink)]'
              : 'bg-[var(--c-card-pure)] border-[var(--c-border)] text-[var(--c-muted)] hover:text-[var(--c-tertiary)] hover:bg-[var(--c-soft)]'
          )}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {discreteMode ? (
              <EyeOff className="w-4 h-4 shrink-0" />
            ) : (
              <Eye className="w-4 h-4 shrink-0" />
            )}
            {!collapsed && (
              <span className="text-xs font-bold truncate">
                {discreteMode ? 'Discrete On' : 'Discrete Mode'}
              </span>
            )}
          </span>
          {!collapsed && (
            <span
              className={cn(
                'text-[12px] font-extrabold px-1.5 py-0.5 rounded-full',
                discreteMode
                  ? 'bg-[var(--c-secondary)] text-[var(--c-on-secondary)]'
                  : 'bg-[var(--c-soft)] text-[var(--c-muted)]'
              )}
            >
              {discreteMode ? 'ON' : 'OFF'}
            </span>
          )}
        </button>

        {/* Theme + Warm Dark Mode + Alerts Row */}
        <div
          className={cn(
            'flex items-center gap-2',
            collapsed ? 'flex-col' : 'justify-between'
          )}
        >
          <div className={cn('flex items-center gap-1.5', collapsed ? 'flex-col' : '')}>
            <ThemeSwitcher currentTheme={currentTheme} onThemeChange={onThemeChange} />
            <button
              type="button"
              onClick={onToggleColorMode}
              aria-pressed={colorMode === 'dark'}
              aria-label={colorMode === 'dark' ? 'Switch to Warm Light Mode' : 'Switch to Warm Dark Mode'}
              title={colorMode === 'dark' ? 'Switch to Warm Light Mode' : 'Switch to Warm Dark Mode'}
              className="w-10 h-10 rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] flex items-center justify-center text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] transition-colors cursor-pointer"
            >
              {colorMode === 'dark' ? (
                <Sun className="w-4 h-4 text-[var(--c-primary-ink)]" strokeWidth={2.2} />
              ) : (
                <Moon className="w-4 h-4 text-[var(--c-primary-ink)]" strokeWidth={2.2} />
              )}
            </button>
          </div>

          {/* Notification Bell */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => {
                setIsNotifOpen((prev) => !prev);
                setIsProfileOpen(false);
              }}
              aria-label={alertCount > 0 ? `Notifications, ${alertCount} active` : 'Notifications'}
              className="relative w-10 h-10 rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] flex items-center justify-center text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4" strokeWidth={2.2} />
              {alertCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--c-alert)] text-white text-[12px] font-extrabold flex items-center justify-center">
                  {alertCount}
                </span>
              )}
            </button>

            {isNotifOpen && (
              <div
                role="dialog"
                aria-label="Notifications"
                className="absolute bottom-12 left-0 w-72 rounded-[18px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] shadow-xl p-4 space-y-3 z-50"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[var(--c-tertiary)]">
                    Gentle Alerts
                  </span>
                  <span className="text-[12px] font-bold text-[var(--c-muted)]">
                    {alertCount} active
                  </span>
                </div>

                {alertCount === 0 ? (
                  <p className="text-xs font-semibold text-[var(--c-muted)] py-2">
                    Everything looks calm — no budget warnings or due-soon reminders right now.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {activeReminders.map((rem) => (
                      <button
                        key={rem.debt.id}
                        type="button"
                        onClick={() => {
                          setIsNotifOpen(false);
                          onNavigateDebtReminder();
                        }}
                        className="w-full text-left p-2.5 rounded-[12px] bg-[var(--c-alert-soft)] border border-[var(--c-border)] hover:opacity-90 cursor-pointer flex items-start gap-2"
                      >
                        <AlertCircle className="w-4 h-4 text-[var(--c-alert)] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[var(--c-tertiary)] truncate">
                            {rem.debt.title}
                          </p>
                          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                            {rem.message} ·{' '}
                            {formatPHP(rem.debt.remainingCentavos, { discrete: discreteMode })}
                          </p>
                        </div>
                      </button>
                    ))}

                    {warningCategories.map((cat) => (
                      <button
                        key={cat.name}
                        type="button"
                        onClick={() => {
                          setIsNotifOpen(false);
                          onNavigateBudgetAlert();
                        }}
                        className="w-full text-left p-2.5 rounded-[12px] bg-[var(--c-primary-soft)] border border-[var(--c-border)] hover:opacity-90 cursor-pointer flex items-start gap-2"
                      >
                        <AlertTriangle className="w-4 h-4 text-[var(--c-primary-ink)] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[var(--c-tertiary)] truncate">
                            {cat.name} at {cat.percent}%
                          </p>
                          <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                            {formatPHP(cat.spentCentavos, { discrete: discreteMode })} of{' '}
                            {formatPHP(cat.limitCentavos, { discrete: discreteMode })}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Profile & Settings Menu */}
        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => {
              setIsProfileOpen((prev) => !prev);
              setIsNotifOpen(false);
            }}
            className={cn(
              'w-full flex items-center gap-2.5 rounded-[14px] p-2 bg-[var(--c-card-pure)] border border-[var(--c-border)] hover:bg-[var(--c-soft)] transition-colors cursor-pointer',
              collapsed ? 'justify-center' : 'justify-between'
            )}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-full bg-[var(--c-primary-btn)] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                {userInitial}
              </span>
              {!collapsed && (
                <span className="min-w-0 text-left">
                  <span className="block text-xs font-extrabold text-[var(--c-tertiary)] truncate">
                    {user?.name || 'My Chestlist'}
                  </span>
                  <span className="block text-[12px] font-semibold text-[var(--c-muted)] truncate">
                    Settings &amp; data
                  </span>
                </span>
              )}
            </span>
            {!collapsed && <ChevronRight className="w-3.5 h-3.5 text-[var(--c-muted)] shrink-0" />}
          </button>

          {isProfileOpen && (
            <div
              role="menu"
              aria-label="Account and settings"
              className="absolute bottom-14 left-0 w-72 max-h-[82vh] overflow-y-auto rounded-[18px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] shadow-xl p-3 space-y-2 z-50"
            >
              <div className="px-2 py-1.5 border-b border-[var(--c-border)]">
                <p className="text-xs font-extrabold text-[var(--c-tertiary)] truncate">
                  {user?.name || 'Chestlist User'}
                </p>
                {user?.email && (
                  <p className="text-[12px] font-semibold text-[var(--c-muted)] truncate">
                    {user.email}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsProfileOpen(false);
                  onOpenAiTasteModal();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-xs font-extrabold text-[var(--c-primary-ink)] bg-[var(--c-primary-soft)]/70 hover:bg-[var(--c-primary-soft)] cursor-pointer transition-colors"
              >
                <Sparkles className="w-4 h-4 text-[var(--c-primary-ink)]" />
                <span>Teach Chestlist AI</span>
              </button>

              {onOpenReminders && (
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileOpen(false);
                    onOpenReminders();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-xs font-bold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
                >
                  <Bell className="w-4 h-4 text-[var(--c-primary-ink)]" />
                  <span>Reminders</span>
                </button>
              )}
              {onChangePassword && (
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileOpen(false);
                    onChangePassword();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-xs font-bold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
                >
                  <KeyRound className="w-4 h-4 text-[var(--c-primary-ink)]" />
                  <span>Change password</span>
                </button>
              )}
              {onOpenSetup && (
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileOpen(false);
                    onOpenSetup();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-xs font-bold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
                >
                  <Compass className="w-4 h-4 text-[var(--c-primary-ink)]" />
                  <span>Setup guide</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsProfileOpen(false);
                  onOpenCategoriesModal();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-xs font-bold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
              >
                <Tags className="w-4 h-4 text-[var(--c-primary-ink)]" />
                <span>Manage Expense Categories</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleAutoReadMoodOnSave(!autoReadMoodOnSave)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[10px] text-xs font-bold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[var(--c-secondary-ink)]" />
                  <span>Auto-read Diary mood</span>
                </span>
                <span className="text-[12px] font-extrabold px-2 py-0.5 rounded-full bg-[var(--c-soft)] text-[var(--c-tertiary)]">
                  {autoReadMoodOnSave ? 'ON' : 'OFF'}
                </span>
              </button>

              <div className="px-2.5 py-1.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--c-muted)]">
                  <Trees className="w-3.5 h-3.5" />
                  <span>Habit Tree Style</span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['botanical', 'Leafy'],
                      ['sakura', 'Sakura'],
                      ['pine', 'Pine'],
                    ] as const
                  ).map(([pack, label]) => (
                    <button
                      key={pack}
                      type="button"
                      onClick={() => onTreeIconPackChange(pack)}
                      className={cn(
                        'px-2 py-1 rounded-[8px] text-[12px] font-bold cursor-pointer border transition-colors',
                        treeIconPack === pack
                          ? 'bg-[var(--c-primary-soft)] border-[var(--c-primary-btn)] text-[var(--c-tertiary)]'
                          : 'bg-[var(--c-card)] border-[var(--c-border)] text-[var(--c-muted)]'
                      )}
                    >
                      {treeIconPack === pack && <Check className="w-3 h-3 inline mr-0.5" />}
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="px-2.5 py-1.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--c-muted)]">
                  <Music className="w-3.5 h-3.5" />
                  <span>Diary Song Picks</span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {api.SONG_LANGUAGE_OPTIONS.map((opt) => {
                    const isSelected =
                      songLanguage === opt.value ||
                      (opt.value === 'All' && songLanguage === 'Mixed');
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => void handleSongLanguageChange(opt.value)}
                        className={cn(
                          'px-1.5 py-1 rounded-[8px] text-[10.5px] font-bold cursor-pointer border transition-colors truncate',
                          isSelected
                            ? 'bg-[var(--c-primary-soft)] border-[var(--c-primary-btn)] text-[var(--c-tertiary)]'
                            : 'bg-[var(--c-card)] border-[var(--c-border)] text-[var(--c-muted)]'
                        )}
                      >
                        {isSelected && <Check className="w-3 h-3 inline mr-0.5" />}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="px-2 py-1">
                <SpotifyConnectBox compact />
              </div>

              <div className="pt-1 border-t border-[var(--c-border)] space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileOpen(false);
                    onExportData();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-xs font-bold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[var(--c-secondary-ink)]" />
                  <span>Export Backup (JSON)</span>
                </button>

                {isDevDemoModeEnabled() && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileOpen(false);
                      onResetData();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-xs font-bold text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Reset Sample Data (Dev)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsProfileOpen(false);
                    onOpenLogoutModal();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-xs font-bold text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
