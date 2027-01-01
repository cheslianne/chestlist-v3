/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  AccountType,
  AccountWallet,
  CategoryConfig,
  CategoryName,
  ChecklistItem,
  CompanionDashboardPayload,
  ContainerSkin,
  DebtItem,
  DebtType,
  DiaryEntry,
  EnergyCycleSubTab,
  EnergyLevel,
  Expense,
  ExpenseCategory,
  FinancesSubTab,
  FinancialHealthOverview,
  KeepsakesSubTab,
  PlannerSubTab,
  PrimarySpace,
  SavingsGoal,
  ThemeName,
  UserProfile,
} from '@chestlist/domain/types';
import * as api from './api';
import { supabase, isSupabaseConfigured, openedAuthLink } from './lib/supabase';
import { SIGNUPS_OPEN } from './lib/authProviders';
import { SetPasswordDialog } from './components/SetPasswordDialog';
import { disconnectSpotify } from './services/spotify';
import { DEFAULT_THEME, normalizeThemeName } from './lib/themes';
import { getManilaDateString } from '@chestlist/domain/dates';
import { expensesInWeek } from '@chestlist/domain/budget';
import { PRIORITY_META } from '@chestlist/domain/planner';
import type { DayPlanProposal } from '@chestlist/domain/energy';
import type { YearlyHabitDashboard } from '@chestlist/domain/habits';
import { useDiscreteMode } from './hooks/useDiscreteMode';
import { useColorMode } from './hooks/useColorMode';
import { useQueryClient } from '@tanstack/react-query';
import { financeKeys, useFinanceSnapshot } from './hooks/useFinances';
import {
  autoSyncHuaweiHealth,
  fetchEnergyCycleDashboard,
  saveDailyEnergyLog,
  type EnergyCycleDashboardPayload,
} from './services/energyCycle';
import { autoSyncIntervals } from './services/intervals';
import {
  createPlannerTask,
  createTimeBlock,
  fetchPlannerDashboard,
  updatePlannerTask,
  type PlannerDashboardPayload,
} from './services/planner';
import {
  fetchMonthlyHabits,
  fetchYearlyHabits,
  tickHabit,
  createHabit,
  type MonthlyHabitsPayload,
} from './services/habits';
import {
  fetchCompassAndGoals,
  type CompassGoalsPayload,
} from './services/compass';
import {
  awardCompanionMilestone,
  fetchCompanionDashboard,
} from './services/companion';
import { requestNightCheckin } from './services/checkins';
import { InstallAppBanner } from './components/InstallAppBanner';
import { LoadingScreen } from './components/LoadingScreen';
import { useManilaToday } from './hooks/useManilaToday';
import { useSpaceRoute } from './hooks/useSpaceRoute';
import { parseSpaceRoute } from './lib/spaceRoutes';
import { QuickActionsButton } from './components/QuickActionsButton';
import { RemindersModal } from './components/RemindersModal';
import { FirstUseSetup } from './components/FirstUseSetup';
import { AppShell } from './layout/AppShell';
import { OverviewView } from './views/overview/OverviewView';
import { PlannerView } from './views/planner/PlannerView';
import { EnergyCycleView } from './views/energy-cycle/EnergyCycleView';
import { FinancesView } from './views/finances/FinancesView';
import { KeepsakesView } from './views/keepsakes/KeepsakesView';
import { LibraryView } from './views/library/LibraryView';
import { LearningView } from './views/learning/LearningView';
import { BucketListView } from './views/bucket-list/BucketListView';
import { LandingView } from './views/LandingView';
import { SignUpView } from './views/SignUpView';
import { LoginView } from './views/LoginView';
import { LogoutModal } from './components/LogoutModal';
import {
  AddSavingsModal,
  LogPaymentModal,
  AddNoteModal,
} from './components/QuickActionModals';
import { ManageCategoriesModal } from './components/ManageCategoriesModal';
import { AiTasteModal } from './components/AiTasteModal';
import { SpotifyCallbackView } from './components/SpotifyCallbackView';
import { SPOTIFY_CALLBACK_PATH } from '@chestlist/domain/spotify';
import { RefreshCw, AlertCircle, X } from 'lucide-react';
import { SavedToast } from './components/ui/SavedToast';

interface CategoryWithUsage extends CategoryConfig {
  spentCentavos: number;
  percent: number;
}

export default function App() {
  if (typeof window !== 'undefined' && window.location.pathname === SPOTIFY_CALLBACK_PATH) {
    return <SpotifyCallbackView />;
  }
  return <ChestlistApp />;
}

function ChestlistApp() {
  const [currentTheme, setCurrentTheme] = useState<ThemeName>(DEFAULT_THEME);

  // 5-UI Stitch Navigation State (ADR-025)
  // The starting space and sub-tab come from the address bar (ADR-044).
  const [initialRoute] = useState(() => parseSpaceRoute(window.location.pathname));
  const startTab = <T extends string>(space: PrimarySpace, fallback: T): T =>
    initialRoute.space === space && initialRoute.subTab ? (initialRoute.subTab as T) : fallback;
  const [activeSpace, setActiveSpace] = useState<PrimarySpace>(initialRoute.space);
  const [plannerSubTab, setPlannerSubTab] = useState<PlannerSubTab>(() => startTab('planner', 'today'));
  const [energySubTab, setEnergySubTab] = useState<EnergyCycleSubTab>(() =>
    startTab('energy-cycle', 'dashboard')
  );
  const [financesSubTab, setFinancesSubTab] = useState<FinancesSubTab>(() => startTab('finances', 'budget'));
  const [keepsakesSubTab, setKeepsakesSubTab] = useState<KeepsakesSubTab>(() => startTab('keepsakes', 'diary'));
  const [selectedDate, setSelectedDate] = useState<string>(() => getManilaDateString());

  // Quiet Cross-Space Calendar preference (ADR-022)
  const [showFinanceOnCalendar, setShowFinanceOnCalendar] = useState<boolean>(true);

  // App data states (Finances & Keepsakes)
  const [financialHealth, setFinancialHealth] = useState<FinancialHealthOverview | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>(api.DEFAULT_CATEGORIES);
  const [useSubcategories, setUseSubcategories] = useState<boolean>(true);
  const [categoryLimits, setCategoryLimits] = useState<CategoryWithUsage[]>([]);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);
  const [debts, setDebts] = useState<DebtItem[]>([]);
  const [accounts, setAccounts] = useState<AccountWallet[]>([]);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [diaryEntries, setDiaryEntries] = useState<DiaryEntry[]>([]);

  // Phase B & C Life Core data states (Planner, Energy/Cycle, Habits & Goals/Compass)
  const [plannerData, setPlannerData] = useState<PlannerDashboardPayload | null>(null);
  const [energyData, setEnergyData] = useState<EnergyCycleDashboardPayload | null>(null);
  const [habitsYear, setHabitsYear] = useState<number>(() => Number(getManilaDateString().slice(0, 4)));
  const [habitsMonth, setHabitsMonth] = useState<number>(() => Number(getManilaDateString().slice(5, 7)));
  const [habitsData, setHabitsData] = useState<MonthlyHabitsPayload | null>(null);
  const [yearlyHabitsData, setYearlyHabitsData] = useState<YearlyHabitDashboard | null>(null);
  const [loadingYearlyHabits, setLoadingYearlyHabits] = useState<boolean>(false);
  const [goalsYear, setGoalsYear] = useState<number>(() => Number(getManilaDateString().slice(0, 4)));
  const [compassData, setCompassData] = useState<CompassGoalsPayload | null>(null);
  const [companionData, setCompanionData] = useState<CompanionDashboardPayload | null>(null);

  // Diary PIN Session State (10-minute inactivity timeout)
  const [isNotesUnlocked, setIsNotesUnlocked] = useState(false);
  const [lastNotesActivity, setLastNotesActivity] = useState<number>(Date.now());
  const [autoReadMoodOnSave, setAutoReadMoodOnSave] = useState<boolean>(() =>
    api.getAutoReadMoodOnSaveSetting()
  );

  // Auth State
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [authView, setAuthView] = useState<'landing' | 'signup' | 'login'>('landing');
  const [passwordMode, setPasswordMode] = useState<'recovery' | 'change' | null>(
    openedAuthLink === 'recovery' ? 'recovery' : null
  );
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);

  const { discreteMode, toggleDiscreteMode } = useDiscreteMode(
    currentUser?.id,
    currentUser?.discreteMode
  );

  const { colorMode, toggleColorMode, treeIconPack, setTreeIconPack } = useColorMode(
    currentUser?.id,
    currentUser?.colorMode,
    currentUser?.iconPackTree
  );

  const queryClient = useQueryClient();
  useFinanceSnapshot(isAuthenticated && isSupabaseConfigured);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<{ message: string; retry: () => void } | null>(
    null
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Modals
  const [isAddSavingsModalOpen, setIsAddSavingsModalOpen] = useState(false);
  const [isLogPaymentModalOpen, setIsLogPaymentModalOpen] = useState(false);
  const [isAddNoteModalOpen, setIsAddNoteModalOpen] = useState(false);
  const [isManageCategoriesOpen, setIsManageCategoriesOpen] = useState(false);
  const [isAiTasteModalOpen, setIsAiTasteModalOpen] = useState(false);
  const [isRemindersOpen, setIsRemindersOpen] = useState(false);
  const [isSetupOpen, setIsSetupOpen] = useState(false);
  const [isResetConfirmModalOpen, setIsResetConfirmModalOpen] = useState(false);
  const [isResettingData, setIsResettingData] = useState(false);
  const [quickDepositGoalId, setQuickDepositGoalId] = useState<string | undefined>(undefined);
  const cancelResetBtnRef = useRef<HTMLButtonElement>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  }, []);

  // Apply theme to document element
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', normalizeThemeName(currentTheme));
  }, [currentTheme]);

  // Reset viewport scroll to top when switching spaces so the new space's header & sub-tabs are always in view
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeSpace]);

  // Session activity listener for 10-minute Private Diary auto-lock
  useEffect(() => {
    const handleUserActivity = () => {
      setLastNotesActivity(Date.now());
    };
    window.addEventListener('click', handleUserActivity);
    window.addEventListener('keydown', handleUserActivity);
    window.addEventListener('touchstart', handleUserActivity);
    return () => {
      window.removeEventListener('click', handleUserActivity);
      window.removeEventListener('keydown', handleUserActivity);
      window.removeEventListener('touchstart', handleUserActivity);
    };
  }, []);

  useEffect(() => {
    if (!isNotesUnlocked) return;
    const interval = setInterval(() => {
      if (Date.now() - lastNotesActivity > 10 * 60 * 1000) {
        setIsNotesUnlocked(false);
        setDiaryEntries([]);
        void api.lockNotesSession();
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [isNotesUnlocked, lastNotesActivity]);

  // During the first load, share one request when the same reload is already running: sign-in
  // triggers each of these from both reloadData and their own effects, which doubled every call.
  // After that every reload runs fresh, so a refresh after a save never returns older data.
  const inFlightRef = useRef(new Map<string, Promise<void>>());
  const firstLoadRef = useRef(true);
  const once = useCallback((key: string, run: () => Promise<void>): Promise<void> => {
    const running = inFlightRef.current.get(key);
    if (running && firstLoadRef.current) return running;
    const p = run().finally(() => inFlightRef.current.delete(key));
    inFlightRef.current.set(key, p);
    return p;
  }, []);

  // Load Phase B Planner & Energy/Cycle data for the selected Manila calendar date
  const reloadLifeData = useCallback((targetDate: string) => once(`life:${targetDate}`, async () => {
    try {
      const [plannerPayload, energyPayload] = await Promise.all([
        fetchPlannerDashboard(targetDate).catch(() => null),
        fetchEnergyCycleDashboard(targetDate).catch(() => null),
      ]);
      if (plannerPayload) setPlannerData(plannerPayload);
      if (energyPayload) setEnergyData(energyPayload);
    } catch (err) {
      console.error('[Chestlist][reloadLifeData]', err);
    }
  }), [once]);

  // Load Phase C Habits & Compass data
  const reloadHabits = useCallback((year: number, month: number) => once(`habits:${year}-${month}`, async () => {
    try {
      const payload = await fetchMonthlyHabits(year, month);
      setHabitsData(payload);
    } catch (err) {
      console.error('[Chestlist][reloadHabits]', err);
    }
  }), [once]);

  const reloadCompass = useCallback((year: number) => once(`compass:${year}`, async () => {
    try {
      const payload = await fetchCompassAndGoals(year);
      setCompassData(payload);
    } catch (err) {
      console.error('[Chestlist][reloadCompass]', err);
    }
  }), [once]);

  const reloadCompanion = useCallback(() => once('companion', async () => {
    try {
      const payload = await fetchCompanionDashboard();
      setCompanionData(payload);
    } catch (err) {
      console.error('[Chestlist][reloadCompanion]', err);
    }
  }), [once]);

  const handleLoadYearlyHabits = useCallback(async (year: number) => {
    setLoadingYearlyHabits(true);
    try {
      const dashboard = await fetchYearlyHabits(year);
      setYearlyHabitsData(dashboard);
    } catch (err) {
      console.error('[Chestlist][handleLoadYearlyHabits]', err);
    } finally {
      setLoadingYearlyHabits(false);
    }
  }, []);

  // Load all initial data
  /** First-use setup (ADR-040): opens once, the first time Chestlist is used. */
  const openSetupIfNeeded = useCallback(async () => {
    try {
      const info = await api.getFirstUseInfo();
      if (info.needed) setIsSetupOpen(true);
    } catch {
      // Setup can still be opened from the menu.
    }
  }, []);

  const reloadData = useCallback(async () => {
    setLoadError(false);
    // Life, habits, goals and Chesty don't depend on the finance reads, so start them together.
    const lifeReloads = Promise.all([
      reloadLifeData(selectedDate),
      reloadHabits(habitsYear, habitsMonth),
      reloadCompass(goalsYear),
      reloadCompanion(),
    ]);
    try {
      const [
        healthData,
        expensesData,
        categoriesData,
        useSubData,
        limitsData,
        savingsData,
        debtsData,
        accountsData,
        checklistData,
        diaryData,
      ] = await Promise.all([
        api.getFinancialHealth(),
        api.getExpenses().catch(() => []),
        api.getCategories(false).catch(() => []),
        api.getUseSubcategoriesSetting().catch(() => true),
        api.getCategoryLimits().catch(() => []),
        api.getSavingsGoals().catch(() => []),
        api.getDebts(true).catch(() => []),
        api.getAccounts().catch(() => []),
        api.getChecklist().catch(() => []),
        api.getDiaryEntries().catch(() => []),
      ]);

      setFinancialHealth(healthData);
      setExpenses(expensesData);
      setCategories(categoriesData);
      setUseSubcategories(useSubData);
      setCategoryLimits(limitsData);
      setSavingsGoals(savingsData);
      setDebts(debtsData);
      setAccounts(accountsData);
      setChecklist(checklistData);
      setDiaryEntries(diaryData);
      setAutoReadMoodOnSave(api.getAutoReadMoodOnSaveSetting());
      // First load: show the page once the money data is in; Planner, Habits, Goals and Chesty
      // fill their cards as they arrive. Reloads after a save still wait, so callers see fresh data.
      if (!firstLoadRef.current) await lifeReloads;
      void queryClient.invalidateQueries({ queryKey: financeKeys.all });
    } catch (err) {
      console.error('[Chestlist][reloadData]', err);
      setLoadError(true);
    } finally {
      setIsLoading(false);
      void lifeReloads.finally(() => {
        firstLoadRef.current = false;
      });
    }
  }, [
    reloadLifeData,
    reloadHabits,
    reloadCompass,
    reloadCompanion,
    selectedDate,
    habitsYear,
    habitsMonth,
    goalsYear,
    queryClient,
  ]);

  // Left open past midnight: reload, so the weekly budget starts over on Monday without a refresh.
  const today = useManilaToday();
  const loadedDayRef = useRef(today);
  useEffect(() => {
    if (loadedDayRef.current === today) return;
    loadedDayRef.current = today;
    if (isAuthenticated) void reloadData();
  }, [today, isAuthenticated, reloadData]);

  // Home-screen shortcuts and the "+" button (ADR-037, ADR-038)
  const runQuickAction = useCallback((target: string) => {
    const focusWhenReady = (id: string, tries = 40, click = false) => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ block: 'center' });
        el.focus();
        if (click) el.click();
      } else if (tries > 0) {
        window.setTimeout(() => focusWhenReady(id, tries - 1, click), 150);
      }
    };
    if (target === 'expense') {
      setActiveSpace('finances');
      setFinancesSubTab('budget');
      focusWhenReady('expense-amount');
    } else if (target === 'checkin') {
      setActiveSpace('overview');
      focusWhenReady('daily-checkin');
    } else if (target === 'diary') {
      setActiveSpace('keepsakes');
      setKeepsakesSubTab('diary');
    } else if (target === 'water') {
      setActiveSpace('planner');
      setPlannerSubTab('today');
    } else if (target === 'debts') {
      setActiveSpace('finances');
      setFinancesSubTab('debt-wallet');
    } else if (target === 'sunday-reset') {
      setActiveSpace('overview');
      focusWhenReady('sunday-reset-button', 40, true);
    }
  }, []);

  // ?open=expense | checkin | diary
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const target = params.get('open');
    if (!target) return;
    params.delete('open');
    params.delete('source');
    const cleanQuery = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`
    );
    const timer = window.setTimeout(() => runQuickAction(target), 0);
    return () => window.clearTimeout(timer);
  }, [runQuickAction]);

  // Handle Huawei Health OAuth return (?huawei=connected)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('huawei') !== 'connected') return;
    params.delete('huawei');
    const cleanQuery = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
    const timer = window.setTimeout(() => {
      setActiveSpace('energy-cycle');
      setEnergySubTab('dashboard');
      showToast('Huawei Health connected! Your steps and workouts now sync automatically.');
    }, 0);
    return () => window.clearTimeout(timer);
  }, [showToast]);

  // Handle Google Calendar sign-in return (?calendar=connected|cancelled|expired|missing_access|error)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get('calendar');
    if (!result) return;
    params.delete('calendar');
    const cleanQuery = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
    const messages: Record<string, string> = {
      connected: 'Google Calendar connected! Your events, birthdays and holidays now show in Planner.',
      cancelled: 'Google Calendar was not connected.',
      expired: 'That Google sign-in link expired. Please try connecting again.',
      missing_access:
        'Chestlist needs both calendar permissions. Connect again and tick both boxes on the Google screen.',
      error: 'Could not finish connecting Google Calendar. Please try again.',
    };
    const timer = window.setTimeout(() => {
      setActiveSpace('planner');
      setPlannerSubTab('calendar');
      showToast(messages[result] ?? messages.error);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [showToast]);

  // Refresh Phase B data whenever selectedDate changes while signed in
  useEffect(() => {
    if (!isAuthenticated) return;
    void reloadLifeData(selectedDate);
  }, [isAuthenticated, selectedDate, reloadLifeData]);

  // Celebrate walking-streak milestones (Stars are awarded server-side, once per streak run)
  const celebratedRewardsRef = useRef<string>('');
  useEffect(() => {
    const rewards = energyData?.fitness?.newRewards ?? [];
    if (rewards.length === 0) return;
    const key = rewards.map((r) => r.days).join(',');
    if (celebratedRewardsRef.current === key) return;
    celebratedRewardsRef.current = key;
    const top = rewards[rewards.length - 1];
    const stars = rewards.reduce((sum, r) => sum + r.stars, 0);
    showToast(`🔥 ${top.days}-day walking streak! Chesty earned ${stars} ★`);
    void reloadCompanion();
  }, [energyData, showToast, reloadCompanion]);

  // Automatic watch sync (Intervals.icu, then Huawei Health): on sign-in and whenever Chestlist comes back into view.
  // The server skips each if a sync ran in the last 15 minutes, so this stays cheap.
  const selectedDateRef = useRef(selectedDate);
  useEffect(() => {
    selectedDateRef.current = selectedDate;
  }, [selectedDate]);
  useEffect(() => {
    if (!isAuthenticated) return;
    let running = false;
    const runAutoSync = async () => {
      if (running) return;
      running = true;
      try {
        // One after the other: both write the same days.
        const updated = (await autoSyncIntervals()) + (await autoSyncHuaweiHealth());
        if (updated > 0) await reloadLifeData(selectedDateRef.current);
      } finally {
        running = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void runAutoSync();
    };
    void runAutoSync();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [isAuthenticated, reloadLifeData]);

  // Refresh Phase C Habits when month/year changes
  useEffect(() => {
    if (!isAuthenticated) return;
    void reloadHabits(habitsYear, habitsMonth);
  }, [isAuthenticated, habitsYear, habitsMonth, reloadHabits]);

  // Refresh Phase C Compass/Goals when year changes
  useEffect(() => {
    if (!isAuthenticated) return;
    void reloadCompass(goalsYear);
  }, [isAuthenticated, goalsYear, reloadCompass]);

  // Check auth session on startup and subscribe to Supabase auth changes
  useEffect(() => {
    let mounted = true;

    async function initSession() {
      try {
        const session = await api.getSession();
        if (!mounted) return;
        if (session.isAuthenticated && session.user) {
          setIsAuthenticated(true);
          setCurrentUser(session.user);
          if (session.user.theme) {
            setCurrentTheme(session.user.theme);
          }
          if (typeof session.user.showFinanceOnCalendar === 'boolean') {
            setShowFinanceOnCalendar(session.user.showFinanceOnCalendar);
          }
          await reloadData();
          await openSetupIfNeeded();
        } else {
          setIsAuthenticated(false);
          setAuthView(openedAuthLink === 'expired' ? 'login' : 'landing');
          setIsLoading(false);
        }
      } catch (err) {
        console.error('[Chestlist][initSession]', err);
        if (!mounted) return;
        setIsAuthenticated(false);
        setAuthView('landing');
        setIsLoading(false);
      }
    }

    void initSession();

    const authSubscription = isSupabaseConfigured
      ? supabase.auth.onAuthStateChange((event) => {
          if (!mounted) return;
          if (event === 'SIGNED_OUT') {
            setIsAuthenticated(false);
            setCurrentUser(null);
            setIsNotesUnlocked(false);
            setDiaryEntries([]);
            setPlannerData(null);
            setEnergyData(null);
            setCompanionData(null);
            setLoadError(false);
            setActionError(null);
            setAuthView('landing');
            setIsLoading(false);
          } else if (event === 'PASSWORD_RECOVERY') {
            setPasswordMode('recovery');
          } else if (event === 'SIGNED_IN') {
            setTimeout(() => {
              if (mounted) void initSession();
            }, 0);
          }
        }).data.subscription
      : null;

    return () => {
      mounted = false;
      authSubscription?.unsubscribe();
    };
  }, [reloadData, openSetupIfNeeded]);

  const handleAuthSuccess = async (theme?: ThemeName) => {
    if (theme) setCurrentTheme(theme);
    try {
      const session = await api.getSession();
      if (session.user) {
        setCurrentUser(session.user);
      }
    } catch (err) {
      console.error('[Chestlist][handleAuthSuccess]', err);
    }
    setIsAuthenticated(true);
    firstLoadRef.current = true;
    setIsLoading(true);
    await reloadData();
    await openSetupIfNeeded();
  };

  const handleConfirmLogout = async () => {
    try {
      disconnectSpotify();
      await api.logOut();
      setPasswordMode(null);
      queryClient.clear();
      setIsAuthenticated(false);
      setCurrentUser(null);
      setActiveSpace('overview');
      setIsNotesUnlocked(false);
      setDiaryEntries([]);
      setPlannerData(null);
      setEnergyData(null);
      setCompanionData(null);
      setIsLogoutModalOpen(false);
      setLoadError(false);
      setActionError(null);
      setAuthView('landing');
      showToast("You've been logged out. See you soon!");
    } catch (err) {
      console.error('[Chestlist][handleConfirmLogout]', err);
      setActionError({
        message: api.GENERIC_USER_ERROR,
        retry: handleConfirmLogout,
      });
    }
  };

  // Cross-Space Navigation Helper
  const handleOpenSpace = (space: PrimarySpace, subTab?: string) => {
    setActiveSpace(space);
    if (!subTab) return;
    if (space === 'planner') setPlannerSubTab(subTab as PlannerSubTab);
    if (space === 'energy-cycle') setEnergySubTab(subTab as EnergyCycleSubTab);
    if (space === 'finances') setFinancesSubTab(subTab as FinancesSubTab);
    if (space === 'keepsakes') setKeepsakesSubTab(subTab as KeepsakesSubTab);
  };

  const activeSubTab =
    activeSpace === 'planner'
      ? plannerSubTab
      : activeSpace === 'energy-cycle'
        ? energySubTab
        : activeSpace === 'finances'
          ? financesSubTab
          : activeSpace === 'keepsakes'
            ? keepsakesSubTab
            : undefined;
  useSpaceRoute({ space: activeSpace, subTab: activeSubTab }, (route) =>
    handleOpenSpace(route.space, route.subTab)
  );

  const handleToggleFinanceOnCalendar = (enabled: boolean) => {
    setShowFinanceOnCalendar(enabled);
    if (isSupabaseConfigured && currentUser?.id) {
      void supabase
        .from('profiles')
        .update({ show_finance_on_calendar: enabled })
        .eq('id', currentUser.id);
    }
  };

  // Overview Inline Actions
  const handleQuickAddTask = async (title: string) => {
    await createPlannerTask({
      title,
      priority: 'high',
      isTopThree: true,
      scheduledDate: selectedDate,
      dueDate: selectedDate,
      estimatedMinutes: 30,
    });
    await reloadLifeData(selectedDate);
    showToast('Added to today’s priorities.');
  };

  const handleToggleTaskDone = async (taskId: string, currentlyDone: boolean) => {
    await updatePlannerTask(taskId, {
      status: currentlyDone ? 'not_started' : 'done',
    });
    await reloadLifeData(selectedDate);
  };

  const handleQuickSetEnergy = async (level: EnergyLevel) => {
    await saveDailyEnergyLog(selectedDate, { energyLevel: level });
    await reloadLifeData(selectedDate);
    showToast('Energy check-in saved.');
  };

  // Apply Gemini Energy Day Coach Proposal to Planner -> Today
  const handleApplyDayPlanToPlanner = async (plan: DayPlanProposal) => {
    for (const taskId of plan.suggestedTop3TaskIds) {
      await updatePlannerTask(taskId, {
        isTopThree: true,
        scheduledDate: plan.date,
      }).catch(() => {});
    }
    for (const block of plan.suggestedBlocks) {
      await createTimeBlock({
        planDate: plan.date,
        taskId: block.taskId ?? null,
        title: block.title,
        lifeArea: null,
        priority: block.priority,
        startMinute: block.startMinute,
        endMinute: block.endMinute,
        color: PRIORITY_META[block.priority].dotColor,
        source: 'ai_plan',
        isCompleted: false,
      }).catch(() => {});
    }
    await reloadLifeData(plan.date);
  };

  // Expense Handlers
  const handleAddExpense = async (expenseData: Parameters<typeof api.addExpense>[0]) => {
    await api.addExpense(expenseData);
    await reloadData();
    const isThisWeek = expensesInWeek([expenseData], getManilaDateString()).length > 0;
    showToast(
      isThisWeek ? 'Expense added.' : 'Expense added to its own week. Open Past weeks to see it.'
    );
  };

  const handleUpdateExpense = async (id: string, updates: Partial<Expense>) => {
    await api.updateExpense(id, updates);
    await reloadData();
    showToast('Expense updated.');
  };

  const handleDeleteExpense = async (id: string) => {
    await api.deleteExpense(id);
    await reloadData();
    showToast('Expense removed.');
  };

  const handleSetWeeklyBudget = async (amountCentavos: number) => {
    const saved = await api.setWeeklyBudget(amountCentavos);
    await reloadData();
    showToast(
      saved > 0
        ? `Weekly allowance updated to ${api.formatPHP(saved)}.`
        : 'Weekly allowance cap removed.'
    );
  };

  const handleSetCategoryLimit = async (categoryIdOrKey: string, limitCentavos: number) => {
    await api.setCategoryLimit(categoryIdOrKey, limitCentavos);
    await reloadData();
    showToast('Category limit saved.');
  };

  const handleRemoveCategoryLimit = async (categoryIdOrKey: string) => {
    await api.removeCategoryLimit(categoryIdOrKey);
    await reloadData();
    showToast('Category limit removed.');
  };

  // Savings Handlers
  const handleAddDeposit = async (
    goalId: string,
    amountCentavos: number,
    date?: string,
    fromAccount?: string
  ) => {
    const res = await api.addSavingsDeposit(goalId, amountCentavos, date, fromAccount);
    const starRes = await awardCompanionMilestone('savings_deposit', date).catch(() => null);
    await reloadData();
    showToast(
      starRes?.awarded
        ? `Deposit added (+${starRes.starsAwarded} ★ for Chesty). Nice work!`
        : 'Deposit added. Nice work!'
    );
    return res;
  };

  const handleWithdraw = async (goalId: string, amountCentavos: number, toAccount: string) => {
    await api.withdrawSavings(goalId, amountCentavos, toAccount);
    await reloadData();
    showToast(`Took ${api.formatPHP(amountCentavos)} out and sent it to ${toAccount}.`);
  };

  const handleCreateGoal = async (data: {
    title: string;
    targetCentavos: number;
    deadline: string;
    backingAccount: string;
    containerSkin: ContainerSkin;
    note?: string;
    emoji?: string;
  }) => {
    await api.createSavingsGoal(data);
    await reloadData();
    showToast('New savings goal created.');
  };

  const handleUpdateSkin = async (goalId: string, skin: ContainerSkin) => {
    await api.updateSavingsGoal(goalId, { containerSkin: skin });
    await reloadData();
    showToast('Container skin updated.');
  };

  const handleUpdateGoal = async (
    goalId: string,
    updates: Partial<{ title: string; targetCentavos: number; deadline: string }>
  ) => {
    await api.updateSavingsGoal(goalId, updates);
    await reloadData();
    showToast('Savings goal updated.');
  };

  const handleMarkGoalCompleted = async (goalId: string) => {
    await api.updateSavingsGoal(goalId, { isCompleted: true });
    await reloadData();
    showToast('Goal marked as completed!');
  };

  // Debt Handlers
  const handleLogDebtPayment = async (
    debtId: string,
    amountCentavos: number,
    options?: {
      date?: string;
      time?: string;
      channel?: 'GCash' | 'Maya' | 'Bank' | 'Cash' | 'Other';
      paidFromAccount?: string;
    }
  ) => {
    const res = await api.logDebtPayment(debtId, amountCentavos, options);
    await reloadData();
    showToast('Debt payment logged.');
    return res;
  };

  const handleCreateDebt = async (data: {
    title: string;
    creditor?: string;
    totalCentavos: number;
    type: DebtType;
    dueDate: string;
    dueTime?: string;
    remindersEnabled?: boolean;
    notes?: string;
    installmentCount?: number | null;
  }) => {
    await api.createDebt(data);
    await reloadData();
    showToast('New debt added.');
  };

  const handleUpdateDebt = async (debtId: string, data: api.DebtEditInput) => {
    await api.updateDebt(debtId, data);
    await reloadData();
    showToast('Debt updated.');
  };

  const handleArchiveDebt = async (debtId: string) => {
    await api.archiveDebt(debtId);
    await reloadData();
    showToast('Debt archived.');
  };

  const handleUnarchiveDebt = async (debtId: string) => {
    await api.unarchiveDebt(debtId);
    await reloadData();
    showToast('Debt unarchived.');
  };

  const handleDeleteDebtPayment = async (debtId: string, paymentId: string) => {
    await api.deleteDebtPayment(debtId, paymentId);
    await reloadData();
    showToast('Payment deleted.');
  };

  // Diary Handlers
  const handleSaveDiaryEntry = async (
    data: Parameters<typeof api.saveDiaryEntry>[0],
    options?: { silent?: boolean }
  ) => {
    const entry = await api.saveDiaryEntry(data);
    await reloadData();
    if (!options?.silent) {
      showToast('Entry saved.');
    }
    return entry;
  };

  const handleToggleAutoReadMoodOnSave = (enabled: boolean) => {
    setAutoReadMoodOnSave(enabled);
    api.setAutoReadMoodOnSaveSetting(enabled);
  };

  const handleDeleteDiaryEntry = async (id: string) => {
    const res = await api.deleteDiaryEntry(id);
    await reloadData();
    showToast('Diary entry removed.');
    return res;
  };

  const handleAddNote = async (noteData: {
    title: string;
    body: string;
    category?: string;
    date?: string;
  }) => {
    await api.addLifeNote(noteData as Parameters<typeof api.addLifeNote>[0]);
    await reloadData();
    showToast('Note saved.');
  };

  // Account & Wallet Handlers
  const handleAddAccount = async (data: {
    name: string;
    nickname?: string;
    type: AccountType;
    last4?: string;
    accountNumber?: string;
    startingBalanceCentavos: number;
    color: string;
    textColor?: string;
  }) => {
    await api.addAccount(data);
    await reloadData();
    showToast('Account added to your wallet.');
  };

  const handleUpdateAccountBalance = async (
    accountId: string,
    newBalanceCentavos: number
  ) => {
    const res = await api.updateAccountBalance(accountId, newBalanceCentavos);
    await reloadData();
    showToast(
      res.adjustment
        ? 'Balance updated with adjustment record.'
        : 'Balance confirmed as up to date.'
    );
    return res;
  };

  const handleImportMessage = async (params: {
    amountCentavos: number;
    merchant: string;
    direction: 'debit' | 'credit';
    category: CategoryName;
    accountId: string;
    accountName: string;
    referenceNumber?: string;
  }) => {
    await api.confirmImportedTransaction(params);
    await reloadData();
    showToast(
      params.direction === 'debit'
        ? 'Imported transaction saved as expense.'
        : 'Imported transaction saved as deposit.'
    );
  };

  const handleLinkGoalBackingAccount = async (
    goalId: string,
    backingAccountName: string
  ) => {
    await api.updateGoalBackingAccount(goalId, backingAccountName);
    await reloadData();
    showToast(`Savings goal backed by ${backingAccountName}.`);
  };

  // Export Data JSON
  const handleExportData = async () => {
    try {
      setActionError(null);
      const jsonStr = await api.exportAllDataJSON();
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `chestlist_data_${getManilaDateString()}.json`;
      link.click();
      URL.revokeObjectURL(url);
      showToast('Export file downloaded.');
    } catch (err) {
      console.error('[Chestlist][handleExportData]', err);
      setActionError({
        message: api.GENERIC_USER_ERROR,
        retry: handleExportData,
      });
    }
  };

  // Focus Cancel by default on dev reset modal
  useEffect(() => {
    if (!isResetConfirmModalOpen) return;
    cancelResetBtnRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isResettingData) {
        setIsResetConfirmModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isResetConfirmModalOpen, isResettingData]);

  const runResetData = async () => {
    setIsResettingData(true);
    try {
      setActionError(null);
      await api.resetToSampleData();
      await reloadData();
      showToast('Data reset to sample.');
      setIsResetConfirmModalOpen(false);
    } catch (err) {
      console.error('[Chestlist][handleResetData]', err);
      setIsResetConfirmModalOpen(false);
      setActionError({
        message: api.GENERIC_USER_ERROR,
        retry: runResetData,
      });
    } finally {
      setIsResettingData(false);
    }
  };

  // Signed-out visitors see only Landing, Sign-up, and Login
  if (!isAuthenticated) {
    if (isLoading) {
      return <LoadingScreen variant="page" />;
    }

    return (
      <div className="min-h-screen bg-[var(--c-canvas)] text-[var(--c-tertiary)] flex flex-col">
        {authView === 'landing' && (
          <LandingView
            currentTheme={currentTheme}
            onThemeChange={setCurrentTheme}
            onGoToLogin={() => setAuthView('login')}
            onGoToSignUp={SIGNUPS_OPEN ? () => setAuthView('signup') : undefined}
          />
        )}

        {SIGNUPS_OPEN && authView === 'signup' && (
          <SignUpView
            currentTheme={currentTheme}
            onThemeChange={setCurrentTheme}
            onSuccess={handleAuthSuccess}
            onGoToLogin={() => setAuthView('login')}
            onBackToLanding={() => setAuthView('landing')}
            showToast={showToast}
          />
        )}

        {authView === 'login' && (
          <LoginView
            currentTheme={currentTheme}
            onSuccess={handleAuthSuccess}
            onGoToSignUp={SIGNUPS_OPEN ? () => setAuthView('signup') : undefined}
            onBackToLanding={() => setAuthView('landing')}
            linkExpired={openedAuthLink === 'expired'}
            showToast={showToast}
          />
        )}

        <SavedToast message={toastMessage} className="bottom-6" />
      </div>
    );
  }

  return (
    <>
      <AppShell
        activeSpace={activeSpace}
        onSelectSpace={setActiveSpace}
        currentTheme={currentTheme}
        onThemeChange={(theme) => {
          setCurrentTheme(theme);
          api.updateUserTheme(theme).catch((err) => {
            console.error('[Chestlist][updateUserTheme]', err);
            setActionError({
              message: api.GENERIC_USER_ERROR,
              retry: () => {
                setActionError(null);
                void api.updateUserTheme(theme);
              },
            });
          });
        }}
        discreteMode={discreteMode}
        onToggleDiscreteMode={toggleDiscreteMode}
        colorMode={colorMode}
        onToggleColorMode={toggleColorMode}
        treeIconPack={treeIconPack}
        onTreeIconPackChange={setTreeIconPack}
        activeReminders={financialHealth?.activeReminders || []}
        categoryLimits={categoryLimits}
        onNavigateDebtReminder={() => handleOpenSpace('finances', 'debt-wallet')}
        onNavigateBudgetAlert={() => handleOpenSpace('finances', 'budget')}
        user={currentUser}
        onExportData={handleExportData}
        onResetData={() => setIsResetConfirmModalOpen(true)}
        onOpenLogoutModal={() => setIsLogoutModalOpen(true)}
        autoReadMoodOnSave={autoReadMoodOnSave}
        onToggleAutoReadMoodOnSave={handleToggleAutoReadMoodOnSave}
        onOpenCategoriesModal={() => setIsManageCategoriesOpen(true)}
        onOpenAiTasteModal={() => setIsAiTasteModalOpen(true)}
        onOpenReminders={() => setIsRemindersOpen(true)}
        onOpenSetup={() => setIsSetupOpen(true)}
        onChangePassword={isSupabaseConfigured ? () => setPasswordMode('change') : undefined}
        dockAction={
          currentUser && financialHealth ? (
            <QuickActionsButton placement="dock" onSelect={runQuickAction} />
          ) : undefined
        }
      >
        <InstallAppBanner showToast={showToast} />
        {currentUser && financialHealth && <QuickActionsButton onSelect={runQuickAction} />}
        {isLoading ? (
          <LoadingScreen />
        ) : loadError || !financialHealth ? (
          <div className="flex flex-col items-center justify-center min-h-[55vh] text-center p-6">
            <div className="chest-card p-8 max-w-sm w-full space-y-4">
              <div className="w-12 h-12 rounded-full bg-[var(--c-alert-soft)] text-[var(--c-alert)] flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>
              <p className="text-sm font-extrabold text-[var(--c-tertiary)]">
                {api.GENERIC_USER_ERROR}
              </p>
              <button
                type="button"
                onClick={() => {
                  setIsLoading(true);
                  void reloadData();
                }}
                className="chest-button-primary px-5 py-2.5 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          </div>
        ) : (
          <div key={activeSpace}>
            {activeSpace === 'overview' && (
              <OverviewView
                userName={currentUser?.name}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                discreteMode={discreteMode}
                treeIconPack={treeIconPack}
                financialHealth={financialHealth}
                checklist={checklist}
                plannerData={plannerData}
                energyData={energyData}
                habitsData={habitsData}
                companionData={companionData}
                onCompanionUpdated={setCompanionData}
                onQuickAddTask={handleQuickAddTask}
                onToggleTaskDone={handleToggleTaskDone}
                onQuickSetEnergy={handleQuickSetEnergy}
                onOpenGoalsForYear={setGoalsYear}
                onQuickAddHabit={async (title) => {
                  await createHabit({ title, cadence: 'daily' });
                  await reloadHabits(habitsYear, habitsMonth);
                  showToast(`Added "${title}" to your daily habits.`);
                }}
                onQuickTickHabit={async (habitId, currentlyDone) => {
                  const targetDay = habitsData?.todayStr ?? selectedDate;
                  const res = await tickHabit(habitId, {
                    logDate: targetDay,
                    completed: !currentlyDone,
                  });
                  await reloadHabits(habitsYear, habitsMonth);
                  if (!currentlyDone && res.dayTree.stage === 5) {
                    const starRes = await awardCompanionMilestone('habit_bloom', targetDay).catch(
                      () => null
                    );
                    if (starRes?.dashboard) setCompanionData(starRes.dashboard);
                    showToast(
                      starRes?.awarded
                        ? `100% Full Bloom! +${starRes.starsAwarded} ★ for Chesty!`
                        : '100% Full Bloom! Your habit tree blossomed today!'
                    );
                  }
                }}
                onOpenSpace={handleOpenSpace}
                onOpenQuickDeposit={() => setIsAddSavingsModalOpen(true)}
                onRefreshAll={reloadData}
                showToast={showToast}
              />
            )}

            {activeSpace === 'planner' && (
              <PlannerView
                activeSubTab={plannerSubTab}
                onSubTabChange={setPlannerSubTab}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                discreteMode={discreteMode}
                treeIconPack={treeIconPack}
                showFinanceOnCalendar={showFinanceOnCalendar}
                onToggleFinanceOnCalendar={handleToggleFinanceOnCalendar}
                data={plannerData}
                checklistItems={checklist}
                debts={debts}
                savingsGoals={savingsGoals}
                habitsYear={habitsYear}
                habitsMonth={habitsMonth}
                onChangeHabitsYearMonth={(y, m) => {
                  setHabitsYear(y);
                  setHabitsMonth(m);
                }}
                habitsData={habitsData}
                yearlyHabitsData={yearlyHabitsData}
                loadingYearlyHabits={loadingYearlyHabits}
                onLoadYearlyHabits={handleLoadYearlyHabits}
                onRefreshHabits={() => reloadHabits(habitsYear, habitsMonth)}
                goalsYear={goalsYear}
                onChangeGoalsYear={setGoalsYear}
                compassData={compassData}
                onRefreshCompass={() => reloadCompass(goalsYear)}
                onRefreshPlanner={() => reloadLifeData(selectedDate)}
                onRefreshChecklist={reloadData}
                onJumpToFinances={(sub) => handleOpenSpace('finances', sub)}
                showToast={showToast}
                expenses={expenses}
                onLogGroceries={async ({ title, amountCentavos }) => {
                  await api.addExpense({
                    title,
                    amountCentavos,
                    category: 'Food',
                    subcategoryLabel: 'Groceries',
                    date: getManilaDateString(),
                  });
                  await reloadData();
                  showToast(`Logged ${api.formatPHP(amountCentavos)} as Groceries.`);
                }}
                accounts={accounts}
                onLogReceipt={async ({ title, amountCentavos, accountId, date, merchant, note }) => {
                  await api.addExpense({
                    title,
                    amountCentavos,
                    category: 'Food',
                    subcategoryLabel: 'Groceries',
                    date,
                    account: accountId,
                    merchant,
                    note,
                    categoryUserConfirmed: true,
                  });
                  await reloadData();
                  const wallet = accounts.find((a) => a.id === accountId);
                  showToast(
                    `Logged ${api.formatPHP(amountCentavos)} as Groceries${wallet ? ` from ${wallet.nickname || wallet.name}` : ''}.`
                  );
                }}
              />
            )}

            {activeSpace === 'energy-cycle' && (
              <EnergyCycleView
                activeSubTab={energySubTab}
                onSubTabChange={setEnergySubTab}
                selectedDate={selectedDate}
                discreteMode={discreteMode}
                data={energyData}
                plannerTasks={plannerData?.tasks ?? []}
                onRefresh={() => reloadLifeData(selectedDate)}
                onApplyDayPlanToPlanner={handleApplyDayPlanToPlanner}
                onOpenCheckin={() => {
                  requestNightCheckin();
                  handleOpenSpace('overview');
                }}
                showToast={showToast}
              />
            )}

            {activeSpace === 'finances' && (
              <FinancesView
                activeSubTab={financesSubTab}
                onSubTabChange={setFinancesSubTab}
                discreteMode={discreteMode}
                onToggleDiscreteMode={toggleDiscreteMode}
                financialHealth={financialHealth}
                expenses={expenses}
                categories={categories}
                useSubcategories={useSubcategories}
                categoryLimits={categoryLimits}
                savingsGoals={savingsGoals}
                debts={debts}
                accounts={accounts}
                onAddExpense={handleAddExpense}
                onUpdateExpense={handleUpdateExpense}
                onDeleteExpense={handleDeleteExpense}
                onSetWeeklyBudget={handleSetWeeklyBudget}
                onSetCategoryLimit={handleSetCategoryLimit}
                onRemoveCategoryLimit={handleRemoveCategoryLimit}
                onSubcategoryCreated={reloadData}
                onOpenManageCategories={() => setIsManageCategoriesOpen(true)}
                onAddDeposit={handleAddDeposit}
                onWithdraw={handleWithdraw}
                onCreateGoal={handleCreateGoal}
                onUpdateSkin={handleUpdateSkin}
                onUpdateGoal={handleUpdateGoal}
                onMarkGoalCompleted={handleMarkGoalCompleted}
                onOpenQuickDeposit={(goalId) => {
                  setQuickDepositGoalId(goalId);
                  setIsAddSavingsModalOpen(true);
                }}
                onLogDebtPayment={handleLogDebtPayment}
                onCreateDebt={handleCreateDebt}
                onArchiveDebt={handleArchiveDebt}
                onUpdateDebt={handleUpdateDebt}
                onUnarchiveDebt={handleUnarchiveDebt}
                onDeleteDebtPayment={handleDeleteDebtPayment}
                onAddAccount={handleAddAccount}
                onUpdateBalance={handleUpdateAccountBalance}
                onImportMessage={handleImportMessage}
                onLinkGoalBackingAccount={handleLinkGoalBackingAccount}
                showToast={showToast}
              />
            )}

            {activeSpace === 'library' && <LibraryView showToast={showToast} />}
            {activeSpace === 'learning' && <LearningView showToast={showToast} />}
            {activeSpace === 'bucket-list' && (
              <BucketListView
                savingsGoals={savingsGoals}
                discreteMode={discreteMode}
                showToast={showToast}
              />
            )}

            {activeSpace === 'keepsakes' && (
              <KeepsakesView
                activeSubTab={keepsakesSubTab}
                onSubTabChange={setKeepsakesSubTab}
                entries={isNotesUnlocked ? diaryEntries : []}
                checklistItems={checklist}
                isDiaryUnlocked={isNotesUnlocked}
                onUnlockDiary={() => {
                  setIsNotesUnlocked(true);
                  setLastNotesActivity(Date.now());
                  void api.getDiaryEntries().then(setDiaryEntries).catch(() => {});
                }}
                onLockNow={() => {
                  setIsNotesUnlocked(false);
                  setDiaryEntries([]);
                  void api.lockNotesSession();
                }}
                onBackToDashboard={() => setActiveSpace('overview')}
                onSaveEntry={handleSaveDiaryEntry}
                onDeleteEntry={handleDeleteDiaryEntry}
                onRefreshChecklist={reloadData}
                autoReadMoodOnSave={autoReadMoodOnSave}
                energyMoodPrefill={energyData?.dailyLog?.mood ?? null}
                showToast={showToast}
              />
            )}
          </div>
        )}
      </AppShell>

      {/* Global Floating Toast */}
      <SavedToast message={toastMessage} className="bottom-24 md:bottom-6" />

      {/* Global Safe Error Banner with Retry */}
      {actionError && (
        <div
          role="alert"
          className="fixed bottom-24 md:bottom-6 left-6 z-50 p-3.5 px-4 rounded-[14px] bg-[var(--c-alert-soft)] border border-[var(--c-alert)]/30 text-[var(--c-alert)] shadow-xl text-xs flex items-center gap-3"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="font-bold">{actionError.message}</span>
          <button
            type="button"
            onClick={() => {
              const fn = actionError.retry;
              setActionError(null);
              fn();
            }}
            className="px-2.5 py-1 rounded-[8px] bg-[var(--c-alert)] text-white font-bold cursor-pointer"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="p-0.5 rounded cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Global Modals */}
      <AddSavingsModal
        isOpen={isAddSavingsModalOpen}
        onClose={() => {
          setIsAddSavingsModalOpen(false);
          setQuickDepositGoalId(undefined);
        }}
        goals={savingsGoals}
        targetGoalId={quickDepositGoalId}
        onAddDeposit={async (goalId, amt) => {
          await handleAddDeposit(goalId, amt);
        }}
      />

      <LogPaymentModal
        isOpen={isLogPaymentModalOpen}
        onClose={() => setIsLogPaymentModalOpen(false)}
        debts={debts}
        accounts={accounts}
        onLogPayment={handleLogDebtPayment}
      />

      <AddNoteModal
        isOpen={isAddNoteModalOpen}
        onClose={() => setIsAddNoteModalOpen(false)}
        onAddNote={handleAddNote}
      />

      <ManageCategoriesModal
        isOpen={isManageCategoriesOpen}
        onClose={() => setIsManageCategoriesOpen(false)}
        onCategoriesChanged={reloadData}
        showToast={showToast}
      />

      <FirstUseSetup
        isOpen={isSetupOpen && Boolean(currentUser)}
        userName={currentUser?.name ?? ''}
        onNameSaved={(name) => setCurrentUser((u) => (u ? { ...u, name } : u))}
        onFinished={() => {
          setIsSetupOpen(false);
          void reloadData();
        }}
        showToast={showToast}
      />
      <RemindersModal
        isOpen={isRemindersOpen}
        onClose={() => setIsRemindersOpen(false)}
        showToast={showToast}
      />
      <AiTasteModal
        isOpen={isAiTasteModalOpen}
        onClose={() => setIsAiTasteModalOpen(false)}
        onSaved={() => showToast('Chestlist AI taste profile saved!')}
      />

      <SetPasswordDialog mode={passwordMode} onClose={() => setPasswordMode(null)} showToast={showToast} />
      <LogoutModal
        isOpen={isLogoutModalOpen}
        onClose={() => setIsLogoutModalOpen(false)}
        onConfirmLogout={handleConfirmLogout}
      />

      {isResetConfirmModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-sample-data-title"
          onClick={() => {
            if (!isResettingData) setIsResetConfirmModalOpen(false);
          }}
        >
          <div
            className="relative w-full max-w-md rounded-[22px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={isResettingData}
              onClick={() => setIsResetConfirmModalOpen(false)}
              className="absolute top-4 right-4 w-9 h-9 rounded-full flex items-center justify-center text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer"
              aria-label="Close reset confirmation modal"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-14 h-14 rounded-2xl bg-[var(--c-alert-soft)] flex items-center justify-center text-[var(--c-alert)] mx-auto mb-4">
              <RefreshCw className={`w-6 h-6 ${isResettingData ? 'animate-spin' : ''}`} />
            </div>

            <h3
              id="reset-sample-data-title"
              className="text-lg font-extrabold text-[var(--c-tertiary)]"
            >
              Replace all your data with sample data?
            </h3>
            <p className="text-xs font-semibold text-[var(--c-muted)] mt-2 leading-relaxed">
              This permanently replaces your local sample accounts, expenses, savings, debts, and tasks. This cannot be undone.
            </p>

            <div className="mt-6 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-center gap-3">
              <button
                ref={cancelResetBtnRef}
                type="button"
                disabled={isResettingData}
                onClick={() => setIsResetConfirmModalOpen(false)}
                className="min-h-[44px] sm:min-w-[110px] chest-button-secondary py-2.5 px-5 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isResettingData}
                onClick={() => void runResetData()}
                className="min-h-[44px] flex-1 rounded-[12px] bg-[var(--c-alert)] text-white py-2.5 px-5 text-xs font-bold cursor-pointer"
              >
                {isResettingData ? 'Resetting...' : 'Delete and load sample data'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
