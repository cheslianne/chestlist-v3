import React, { useRef, useState } from 'react';
import {
  Sparkles,
  Moon,
  Upload,
  CheckCircle2,
  Trash2,
  ShieldCheck,
  Calendar,
  CloudSun,
  Wand2,
  TrendingUp,
  Loader2,
  AlertCircle,
  Heart,
  Clock,
  Info,
  Smartphone,
  Copy,
  KeyRound,
  ChevronDown,
  ChevronUp,
  Cloud,
  RefreshCw,
  Link2,
  Unlink,
  FileJson,
} from 'lucide-react';
import {
  StitchAnimatedTabs,
  StitchButton,
  StitchCard,
  StitchMedallion,
  StitchProgressTrack,
} from '../../components/ui';
import { EMOTIONS } from '../../domain/checkins';
import {
  ENERGY_PRESETS,
  WEATHER_OPTIONS,
  formatSleepDuration,
  type DayPlanProposal,
} from '../../domain/energy';
import { CYCLE_NON_MEDICAL_DISCLAIMER } from '../../domain/cycle';
import { formatMinuteOfDay } from '../../domain/planner';
import {
  deleteCycleLog,
  disconnectHuaweiCloud,
  fetchHealthSyncStatus,
  fetchHuaweiCloudStatus,
  generateEnergyDayPlan,
  generateEnergyPatternReport,
  generateHealthSyncToken,
  importHuaweiHealthExportJson,
  importHuaweiHealthScreenshot,
  requestHuaweiAuthUrl,
  revokeHealthSyncToken,
  saveCycleLog,
  saveDailyEnergyLog,
  triggerHuaweiCloudSync,
  updateCycleSettings,
  type EnergyCycleDashboardPayload,
} from '../../services/energyCycle';
import type {
  AiPatternReport,
  EnergyCycleSubTab,
  EnergyLevel,
  HealthSyncStatus,
  HuaweiIntegrationStatus,
  HuaweiSleepProposal,
  PlannerTask,
  WeatherKind,
} from '../../types';
import { cn } from '../../lib/cn';
import {
  HuaweiExportPasswordError,
  isZipFile,
  readHuaweiExportFiles,
  type HuaweiExportProgress,
} from '../../lib/huaweiExportReader';
import { FitnessStreakCard } from './FitnessStreakCard';
import { TrackersView } from './TrackersView';

interface EnergyCycleViewProps {
  activeSubTab: EnergyCycleSubTab;
  onSubTabChange: (tab: EnergyCycleSubTab) => void;
  selectedDate: string;
  discreteMode: boolean;
  data: EnergyCycleDashboardPayload | null;
  plannerTasks: PlannerTask[];
  onRefresh: () => Promise<void>;
  onApplyDayPlanToPlanner: (plan: DayPlanProposal) => Promise<void>;
  /** Opens the night check-in on Overview, the one place to log moods (ADR-034). */
  onOpenCheckin?: () => void;
  showToast?: (message: string) => void;
}

const PHASE_STYLES: Record<string, { bg: string; ink: string; dot: string }> = {
  Menstrual: { bg: '#FAE6E3', ink: '#8B261A', dot: '#B85D43' },
  Follicular: { bg: '#E3EED8', ink: '#2A3B1E', dot: '#6D8C54' },
  Ovulatory: { bg: '#F6E5D6', ink: '#7A420C', dot: '#C26D1F' },
  Luteal: { bg: '#DFECEA', ink: '#1E4642', dot: '#2C5E5A' },
};

export const EnergyCycleView: React.FC<EnergyCycleViewProps> = ({
  activeSubTab,
  onSubTabChange,
  selectedDate,
  discreteMode,
  data,
  plannerTasks,
  onRefresh,
  onApplyDayPlanToPlanner,
  onOpenCheckin,
  showToast,
}) => {
  // Sleep form state synced from server payload
  const [sleepHours, setSleepHours] = useState<string>('');
  const [sleepMins, setSleepMins] = useState<string>('0');
  const [bedtime, setBedtime] = useState<string>('');
  const [wakeTime, setWakeTime] = useState<string>('');
  const [sleepScore, setSleepScore] = useState<string>('');
  const [savingSleep, setSavingSleep] = useState(false);

  // Huawei screenshot & Privacy Center JSON import state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const [importingJson, setImportingJson] = useState(false);

  // Huawei "Request your data" ZIP: decrypted & summarized on this device; only a small daily
  // summary is uploaded (ADR-027). Loose JSON files from an unzipped export also work.
  const [pendingExportFiles, setPendingExportFiles] = useState<File[] | null>(null);
  const [exportPassword, setExportPassword] = useState('');
  const [exportProgress, setExportProgress] = useState<HuaweiExportProgress | null>(null);

  const runHuaweiExportImport = async (files: File[], password?: string) => {
    setImportingJson(true);
    setScreenshotError(null);
    setExportProgress(null);
    try {
      const summary = await readHuaweiExportFiles(files, { password, onProgress: setExportProgress });
      let payload: unknown = summary;
      if (summary.days.length === 0 && summary.activities.length === 0) {
        // Not a raw Huawei export: let the server try a hand-made daily-summary JSON instead.
        const jsonFile = files.find((f) => !isZipFile(f));
        if (!jsonFile) {
          throw new Error('No steps, sleep, or workouts were found in that Huawei export.');
        }
        try {
          payload = JSON.parse(await jsonFile.text());
        } catch {
          throw new Error('That file is not valid JSON. Choose the HUAWEI_HEALTH ZIP instead.');
        }
      }
      const res = await importHuaweiHealthExportJson(payload);
      setPendingExportFiles(null);
      setExportPassword('');
      await onRefresh();
      const walks = res.activitiesImported ?? 0;
      showToast?.(
        `Imported ${res.importedCount} day${res.importedCount === 1 ? '' : 's'}` +
          (walks > 0 ? ` and ${walks} workout${walks === 1 ? '' : 's'}` : '') +
          ' from Huawei Health!'
      );
    } catch (err) {
      if (err instanceof HuaweiExportPasswordError) {
        setPendingExportFiles(files);
        setScreenshotError(err.message);
      } else {
        setScreenshotError(
          err instanceof Error ? err.message : 'Could not import that Huawei Health export.'
        );
      }
    } finally {
      setImportingJson(false);
      setExportProgress(null);
    }
  };

  const handleJsonExportSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setScreenshotError(null);
    if (files.some(isZipFile)) {
      // Huawei always encrypts the export; ask for the password before reading it.
      setPendingExportFiles(files);
      setExportPassword('');
      return;
    }
    await runHuaweiExportImport(files);
  };

  const handleSubmitExportPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingExportFiles || !exportPassword) return;
    await runHuaweiExportImport(pendingExportFiles, exportPassword);
  };

  // Tier 2 Infinix Android Health Sync Webhook state (ADR-018)
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<HealthSyncStatus | null>(null);
  const [freshSyncToken, setFreshSyncToken] = useState<string | null>(null);
  const [loadingSync, setLoadingSync] = useState(false);

  const handleToggleSyncPanel = async () => {
    const nextOpen = !syncPanelOpen;
    setSyncPanelOpen(nextOpen);
    if (nextOpen && !syncStatus) {
      setLoadingSync(true);
      try {
        const status = await fetchHealthSyncStatus();
        setSyncStatus(status);
      } catch {
        showToast?.('Could not check Android sync status right now.');
      } finally {
        setLoadingSync(false);
      }
    }
  };

  const handleGenerateSyncToken = async () => {
    setLoadingSync(true);
    try {
      const res = await generateHealthSyncToken();
      setFreshSyncToken(res.token);
      setSyncStatus({
        configured: true,
        tokenPrefix: res.tokenPrefix,
        lastSyncedAt: res.lastSyncedAt,
        webhookPath: res.webhookPath,
      });
      showToast?.('Personal Android sync token generated. Copy it into MacroDroid or Tasker.');
    } catch {
      showToast?.('Could not generate a sync token right now.');
    } finally {
      setLoadingSync(false);
    }
  };

  const handleRevokeSyncToken = async () => {
    setLoadingSync(true);
    try {
      const res = await revokeHealthSyncToken();
      setFreshSyncToken(null);
      setSyncStatus(res);
      showToast?.('Android sync token revoked.');
    } catch {
      showToast?.('Could not revoke your sync token right now.');
    } finally {
      setLoadingSync(false);
    }
  };

  const copyTextSafe = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast?.(`${label} copied to clipboard.`);
    } catch {
      showToast?.(`Select and copy the ${label.toLowerCase()} manually.`);
    }
  };

  // Tier 3 Direct Huawei Health Kit Cloud OAuth state (ADR-018, ADR-020)
  const [huaweiCloudOpen, setHuaweiCloudOpen] = useState(false);
  const [huaweiCloudStatus, setHuaweiCloudStatus] = useState<HuaweiIntegrationStatus | null>(null);
  const [huaweiCloudLoading, setHuaweiCloudLoading] = useState(false);
  const [huaweiCloudSyncing, setHuaweiCloudSyncing] = useState(false);
  const [huaweiCloudError, setHuaweiCloudError] = useState<string | null>(null);

  const handleToggleHuaweiCloud = async () => {
    const nextOpen = !huaweiCloudOpen;
    setHuaweiCloudOpen(nextOpen);
    if (nextOpen && !huaweiCloudStatus) {
      setHuaweiCloudLoading(true);
      setHuaweiCloudError(null);
      try {
        const status = await fetchHuaweiCloudStatus();
        setHuaweiCloudStatus(status);
      } catch (err) {
        setHuaweiCloudError(
          err instanceof Error ? err.message : 'Could not check Huawei Cloud status right now.'
        );
      } finally {
        setHuaweiCloudLoading(false);
      }
    }
  };

  const handleConnectHuaweiCloud = async () => {
    setHuaweiCloudLoading(true);
    setHuaweiCloudError(null);
    try {
      const res = await requestHuaweiAuthUrl();
      if (res.demoConnected && res.status) {
        setHuaweiCloudStatus(res.status);
        showToast?.('Huawei Health connected! Tap Sync now to pull sample watch sleep & steps.');
      } else if (res.authUrl) {
        window.location.assign(res.authUrl);
      }
    } catch (err) {
      setHuaweiCloudError(
        err instanceof Error ? err.message : 'Could not start Huawei Health sign-in.'
      );
    } finally {
      setHuaweiCloudLoading(false);
    }
  };

  const handleSyncHuaweiCloud = async () => {
    setHuaweiCloudSyncing(true);
    setHuaweiCloudError(null);
    try {
      const res = await triggerHuaweiCloudSync();
      const updatedStatus = await fetchHuaweiCloudStatus().catch(() => huaweiCloudStatus);
      if (updatedStatus) setHuaweiCloudStatus(updatedStatus);
      await onRefresh();
      const count = res.syncedDates.length;
      const walks = res.activitiesSynced ?? 0;
      showToast?.(
        count > 0 || walks > 0
          ? `Synced ${count} day${count === 1 ? '' : 's'}` +
              (walks > 0 ? ` and ${walks} workout${walks === 1 ? '' : 's'}` : '') +
              ' from Huawei Health!'
          : 'Huawei Health is connected, but it had no new data yet.'
      );
    } catch (err) {
      setHuaweiCloudError(
        err instanceof Error ? err.message : 'Could not pull Huawei Health data right now.'
      );
    } finally {
      setHuaweiCloudSyncing(false);
    }
  };

  const handleDisconnectHuaweiCloud = async () => {
    setHuaweiCloudLoading(true);
    setHuaweiCloudError(null);
    try {
      const status = await disconnectHuaweiCloud();
      setHuaweiCloudStatus(status);
      showToast?.('Huawei Health disconnected and encrypted tokens wiped.');
    } catch (err) {
      setHuaweiCloudError(
        err instanceof Error ? err.message : 'Could not disconnect Huawei Health right now.'
      );
    } finally {
      setHuaweiCloudLoading(false);
    }
  };
  const [extractingScreenshot, setExtractingScreenshot] = useState(false);
  const [huaweiProposal, setHuaweiProposal] = useState<HuaweiSleepProposal | null>(null);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);

  // Cycle opt-in & log form state
  const [consentChecked, setConsentChecked] = useState(false);
  const [avgCycleLength, setAvgCycleLength] = useState(28);
  const [avgPeriodLength, setAvgPeriodLength] = useState(5);
  const [savingCycleSettings, setSavingCycleSettings] = useState(false);
  const [periodStart, setPeriodStart] = useState(selectedDate);
  const [periodEnd, setPeriodEnd] = useState('');
  const [periodNotes, setPeriodNotes] = useState('');
  const [savingCycleLog, setSavingCycleLog] = useState(false);

  // Mood & Weather state
  const [selectedWeather, setSelectedWeather] = useState<WeatherKind | null>(null);
  const [moodReflection, setMoodReflection] = useState('');
  const [savingMood, setSavingMood] = useState(false);

  // AI Energy Day Coach & Pattern Insights
  const [dayPlan, setDayPlan] = useState<DayPlanProposal | null>(null);
  const [loadingDayPlan, setLoadingDayPlan] = useState(false);
  const [applyingPlan, setApplyingPlan] = useState(false);

  const [patternDays, setPatternDays] = useState<14 | 30 | 60>(30);
  const [patternReport, setPatternReport] = useState<AiPatternReport | null>(null);
  const [loadingPatterns, setLoadingPatterns] = useState(false);

  // Sync form fields cleanly when selectedDate or loaded server payload changes (React 19 pattern)
  const serverSyncKey = `${selectedDate}:${data?.dailyLog?.updatedAt ?? 'none'}:${data?.cycleSettings?.avgCycleLength ?? 28}:${data?.cycleSettings?.avgPeriodLength ?? 5}:${data?.cycleSettings?.consentAcceptedAt ?? ''}`;
  const [lastSyncKey, setLastSyncKey] = useState<string>('');
  if (data && serverSyncKey !== lastSyncKey) {
    setLastSyncKey(serverSyncKey);
    const log = data.dailyLog;
    if (log?.sleepMinutes != null) {
      setSleepHours(String(Math.floor(log.sleepMinutes / 60)));
      setSleepMins(String(log.sleepMinutes % 60));
    } else {
      setSleepHours('');
      setSleepMins('0');
    }
    setBedtime(log?.bedtime || '');
    setWakeTime(log?.wakeTime || '');
    setSleepScore(log?.sleepScore != null ? String(log.sleepScore) : '');
    setSelectedWeather(log?.weather ?? null);
    setMoodReflection(log?.moodReflection ?? '');
    setAvgCycleLength(data.cycleSettings.avgCycleLength);
    setAvgPeriodLength(data.cycleSettings.avgPeriodLength);
    setConsentChecked(Boolean(data.cycleSettings.consentAcceptedAt));
    if (data.latestDayPlan) setDayPlan(data.latestDayPlan);
    if (data.latestPatternReport) setPatternReport(data.latestPatternReport);
  }

  const handleSelectEnergy = async (level: EnergyLevel) => {
    try {
      await saveDailyEnergyLog(selectedDate, { energyLevel: level });
      await onRefresh();
      showToast?.('Energy check-in saved.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save energy check-in.');
    }
  };

  const handleSaveSleep = async (e: React.FormEvent) => {
    e.preventDefault();
    const h = Math.max(0, Math.min(23, Number(sleepHours) || 0));
    const m = Math.max(0, Math.min(59, Number(sleepMins) || 0));
    const totalMinutes = h * 60 + m;
    if (totalMinutes <= 0) {
      showToast?.('Enter your sleep hours first.');
      return;
    }

    setSavingSleep(true);
    try {
      await saveDailyEnergyLog(selectedDate, {
        sleepMinutes: totalMinutes,
        bedtime: bedtime || null,
        wakeTime: wakeTime || null,
        sleepScore: sleepScore ? Math.max(0, Math.min(100, Number(sleepScore))) : null,
        source: 'manual',
      });
      await onRefresh();
      showToast?.(`Saved ${formatSleepDuration(totalMinutes)} of sleep.`);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save sleep log.');
    } finally {
      setSavingSleep(false);
    }
  };

  const handleScreenshotSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScreenshotError(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setScreenshotError('Please pick a JPEG, PNG, or WebP screenshot from Huawei Health.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setScreenshotError('Please choose a screenshot smaller than 3 MB.');
      return;
    }

    setExtractingScreenshot(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read the selected image.'));
        reader.readAsDataURL(file);
      });

      const res = await importHuaweiHealthScreenshot(base64);
      setHuaweiProposal(res.proposal);
    } catch (err) {
      setScreenshotError(
        err instanceof Error ? err.message : 'Could not read sleep data from that screenshot.'
      );
    } finally {
      setExtractingScreenshot(false);
    }
  };

  const handleConfirmHuaweiProposal = async () => {
    if (!huaweiProposal) return;
    setSavingSleep(true);
    try {
      await saveDailyEnergyLog(selectedDate, {
        sleepMinutes: huaweiProposal.sleepMinutes,
        bedtime: huaweiProposal.bedtime,
        wakeTime: huaweiProposal.wakeTime,
        sleepScore: huaweiProposal.sleepScore,
        sleepStages: huaweiProposal.sleepStages,
        source: 'huawei_screenshot',
      });
      setHuaweiProposal(null);
      await onRefresh();
      showToast?.('Huawei Health sleep summary saved to today!');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save imported sleep.');
    } finally {
      setSavingSleep(false);
    }
  };

  const handleToggleCycleTracking = async (enable: boolean) => {
    setSavingCycleSettings(true);
    try {
      await updateCycleSettings({
        trackingEnabled: enable,
        avgCycleLength,
        avgPeriodLength,
        consentAccepted: enable ? consentChecked : undefined,
      });
      await onRefresh();
      showToast?.(enable ? 'Cycle tracking turned on.' : 'Cycle tracking paused.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not update cycle settings.');
    } finally {
      setSavingCycleSettings(false);
    }
  };

  const handleSaveCycleLengths = async () => {
    setSavingCycleSettings(true);
    try {
      await updateCycleSettings({
        trackingEnabled: Boolean(data?.cycleSettings.trackingEnabled),
        avgCycleLength,
        avgPeriodLength,
      });
      await onRefresh();
      showToast?.('Cycle length preferences saved.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save cycle lengths.');
    } finally {
      setSavingCycleSettings(false);
    }
  };

  const handleAddCycleLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!periodStart) return;
    setSavingCycleLog(true);
    try {
      await saveCycleLog({
        periodStartDate: periodStart,
        periodEndDate: periodEnd || null,
        notes: periodNotes.trim() || undefined,
      });
      setPeriodEnd('');
      setPeriodNotes('');
      await onRefresh();
      showToast?.('Period log saved (private notes encrypted).');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save period log.');
    } finally {
      setSavingCycleLog(false);
    }
  };

  const handleDeleteCycleLog = async (id: string) => {
    try {
      await deleteCycleLog(id);
      await onRefresh();
      showToast?.('Period log removed.');
    } catch {
      showToast?.('Could not remove period log.');
    }
  };

  const handleSaveMoodWeather = async () => {
    setSavingMood(true);
    try {
      await saveDailyEnergyLog(selectedDate, {
        weather: selectedWeather,
        moodReflection: moodReflection.trim(),
      });
      await onRefresh();
      showToast?.('Weather & note saved.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save weather & note.');
    } finally {
      setSavingMood(false);
    }
  };

  const handleGenerateDayPlan = async () => {
    setLoadingDayPlan(true);
    try {
      const plan = await generateEnergyDayPlan({
        date: selectedDate,
        discreteMode,
        demoTasks: plannerTasks,
        fallbackDailyLog: data?.dailyLog ?? null,
        fallbackCyclePhase: data?.cycleStatus?.phase ?? null,
        fallbackCycleDay: data?.cycleStatus?.cycleDay ?? null,
      });
      setDayPlan(plan);
      showToast?.('Gentle day plan ready — review before applying.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not draft day plan.');
    } finally {
      setLoadingDayPlan(false);
    }
  };

  const handleApplyPlan = async () => {
    if (!dayPlan) return;
    setApplyingPlan(true);
    try {
      await onApplyDayPlanToPlanner(dayPlan);
      showToast?.('Applied gentle Top 3 & time blocks to Planner → Today!');
    } finally {
      setApplyingPlan(false);
    }
  };

  const handleGeneratePatterns = async () => {
    setLoadingPatterns(true);
    try {
      const report = await generateEnergyPatternReport(patternDays, data?.recentLogs);
      setPatternReport(report);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not build pattern report.');
    } finally {
      setLoadingPatterns(false);
    }
  };

  const activeEnergy = data?.dailyLog?.energyLevel ?? null;
  const sleepQuality = data?.sleepQuality;
  const cycleSettings = data?.cycleSettings;
  const cycleStatus = data?.cycleStatus;
  const patternStats = data?.patternStats;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Space Header + Horizontal Sub-Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-[var(--c-border-strong)]">
        <div className="flex items-center gap-3.5">
          <StitchMedallion tone="secondary" size="md">
            <Sparkles className="w-5 h-5" strokeWidth={2.2} />
          </StitchMedallion>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--c-tertiary)] tracking-tight">
              Energy &amp; Cycle
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-[var(--c-muted)]">
              Sleep, Huawei screenshot import, energy pacing, opt-in cycle tracking &amp; mood
            </p>
          </div>
        </div>

        <StitchAnimatedTabs
          value={activeSubTab}
          onValueChange={(v) => onSubTabChange(v as EnergyCycleSubTab)}
          ariaLabel="Energy & Cycle sections"
          layoutId="energy-cycle-subtabs"
          items={[
            { value: 'dashboard', label: 'Dashboard' },
            { value: 'mood-patterns', label: 'Mood & Patterns' },
            { value: 'trackers', label: 'Trackers' },
          ]}
        />
      </div>

      {/* Mandatory Non-Medical Wellness Disclaimer */}
      <div className="rounded-[14px] bg-[var(--c-card)] border border-[var(--c-border)] px-3.5 py-2.5 flex items-center gap-2 text-[11px] font-bold text-[var(--c-muted)]">
        <Info className="w-4 h-4 text-[var(--c-secondary)] shrink-0" />
        <span>{CYCLE_NON_MEDICAL_DISCLAIMER}</span>
      </div>

      {activeSubTab === 'trackers' ? (
        <TrackersView />
      ) : activeSubTab === 'dashboard' ? (
        <div className="space-y-6">
          {/* Row 1: Energy Scrubber + Sleep & Huawei Import */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Energy Scrubber & Gentle Capacity */}
            <StitchCard className="lg:col-span-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-primary)]">
                    {selectedDate}
                  </p>
                  <h2 className="text-lg font-extrabold text-[var(--c-tertiary)] mt-0.5">
                    Daily Energy Battery
                  </h2>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--c-muted)] block">
                    Focus Budget
                  </span>
                  <span className="text-xl font-extrabold tabular-numbers text-[var(--c-secondary)]">
                    {formatSleepDuration(data?.recommendedCapacityMinutes ?? 180)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {ENERGY_PRESETS.map((preset) => {
                  const selected = activeEnergy === preset.level;
                  return (
                    <button
                      key={preset.level}
                      type="button"
                      onClick={() => void handleSelectEnergy(preset.level)}
                      aria-pressed={selected}
                      className={cn(
                        'rounded-[16px] p-3.5 text-left border transition-all cursor-pointer',
                        selected
                          ? 'bg-[var(--c-primary-btn)] text-white border-transparent shadow-sm'
                          : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border-strong)] hover:bg-[var(--c-soft)]'
                      )}
                    >
                      <span className="text-sm font-extrabold block">{preset.label}</span>
                      <span
                        className={cn(
                          'text-[11px] font-semibold block mt-1 leading-snug',
                          selected ? 'text-white/90' : 'text-[var(--c-muted)]'
                        )}
                      >
                        {preset.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </StitchCard>

            {/* Sleep Log + Color-Coded Guide + Huawei Health Screenshot Import */}
            <StitchCard className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <StitchMedallion tone="primary" size="sm">
                    <Moon className="w-4 h-4" />
                  </StitchMedallion>
                  <div>
                    <h2 className="text-lg font-extrabold text-[var(--c-tertiary)]">
                      Sleep Log &amp; Huawei Health Import
                    </h2>
                    <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                      Enter hours manually, upload a Huawei sleep screenshot, or import your Huawei data export (ZIP)
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleScreenshotSelected(e)}
                    className="hidden"
                  />
                  <input
                    ref={jsonInputRef}
                    type="file"
                    accept=".zip,.json,application/zip,application/json"
                    multiple
                    onChange={(e) => void handleJsonExportSelected(e)}
                    className="hidden"
                  />
                  <StitchButton
                    variant="secondary"
                    size="sm"
                    disabled={extractingScreenshot || importingJson}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {extractingScreenshot ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Reading...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4 shrink-0" />
                        <span>Huawei Screenshot</span>
                      </>
                    )}
                  </StitchButton>
                  <StitchButton
                    variant="secondary"
                    size="sm"
                    disabled={importingJson || extractingScreenshot}
                    onClick={() => jsonInputRef.current?.click()}
                  >
                    {importingJson ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>
                          {exportProgress && exportProgress.total > 0
                            ? `Reading ${exportProgress.done}/${exportProgress.total}...`
                            : 'Importing...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <FileJson className="w-4 h-4 shrink-0" />
                        <span>Huawei Export</span>
                      </>
                    )}
                  </StitchButton>
                </div>
              </div>

              {pendingExportFiles && (
                <form
                  onSubmit={(e) => void handleSubmitExportPassword(e)}
                  className="rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] p-3.5 space-y-2.5"
                >
                  <div>
                    <p className="text-xs font-extrabold text-[var(--c-tertiary)]">
                      Enter your Huawei export password
                    </p>
                    <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                      It's the password you set when you requested your data. The ZIP is opened on
                      this device and only a small daily summary of steps, sleep, and workouts is
                      uploaded.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="sr-only" htmlFor="huawei-export-password">
                      Huawei export password
                    </label>
                    <input
                      id="huawei-export-password"
                      type="password"
                      autoComplete="off"
                      value={exportPassword}
                      onChange={(e) => setExportPassword(e.target.value)}
                      disabled={importingJson}
                      className="h-9 flex-1 min-w-[160px] rounded-[11px] border border-[var(--c-border-strong)] bg-[var(--c-card)] px-3 text-sm font-semibold text-[var(--c-tertiary)]"
                      autoFocus
                    />
                    <StitchButton type="submit" size="sm" disabled={importingJson || !exportPassword}>
                      {importingJson ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Import'}
                    </StitchButton>
                    <StitchButton
                      variant="ghost"
                      size="sm"
                      disabled={importingJson}
                      onClick={() => {
                        setPendingExportFiles(null);
                        setExportPassword('');
                        setScreenshotError(null);
                      }}
                    >
                      Cancel
                    </StitchButton>
                  </div>
                </form>
              )}

              {/* Color-Coded Sleep Quality Banner */}
              <div
                className={cn(
                  'rounded-[16px] p-3.5 border flex flex-wrap items-center justify-between gap-2',
                  sleepQuality?.tone === 'alert'
                    ? 'bg-[var(--c-alert-soft)] border-[var(--c-alert)]/30'
                    : sleepQuality?.tone === 'secondary'
                      ? 'bg-[var(--c-secondary-soft)] border-[var(--c-secondary)]/30'
                      : 'bg-[var(--c-card-pure)] border-[var(--c-border)]'
                )}
              >
                <div>
                  <p className="text-xs font-extrabold text-[var(--c-tertiary)]">
                    {sleepQuality?.label || 'No sleep logged yet'}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                    {sleepQuality?.shortHint ||
                      'Log your hours to unlock color-coded recovery pacing.'}
                  </p>
                </div>
                <span className="text-lg font-extrabold tabular-numbers text-[var(--c-tertiary)]">
                  {sleepQuality?.hoursFormatted || '—'}
                </span>
              </div>

              {screenshotError && (
                <div className="rounded-[12px] bg-[var(--c-alert-soft)] border border-[var(--c-alert)]/30 px-3 py-2 text-xs font-bold text-[var(--c-alert)] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{screenshotError}</span>
                </div>
              )}

              {/* Huawei Vision Extraction Confirmation Card */}
              {huaweiProposal && (
                <div className="rounded-[16px] bg-[var(--c-primary-soft)] border border-[var(--c-primary-btn)] p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-extrabold text-[var(--c-primary)] uppercase tracking-wider">
                        Huawei Health Preview · Confirm Before Saving
                      </p>
                      <p className="text-sm font-extrabold text-[var(--c-tertiary)] mt-1">
                        {formatSleepDuration(huaweiProposal.sleepMinutes)}
                        {huaweiProposal.sleepScore != null
                          ? ` · Sleep Score ${huaweiProposal.sleepScore}`
                          : ''}
                      </p>
                      <p className="text-xs font-semibold text-[var(--c-muted)] mt-0.5">
                        {huaweiProposal.summary}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] font-bold text-[var(--c-tertiary)]">
                    {huaweiProposal.bedtime && (
                      <span className="px-2.5 py-1 rounded-full bg-[var(--c-card-pure)]">
                        Bedtime {huaweiProposal.bedtime}
                      </span>
                    )}
                    {huaweiProposal.wakeTime && (
                      <span className="px-2.5 py-1 rounded-full bg-[var(--c-card-pure)]">
                        Wake {huaweiProposal.wakeTime}
                      </span>
                    )}
                    {huaweiProposal.sleepStages?.deepMin != null && (
                      <span className="px-2.5 py-1 rounded-full bg-[var(--c-card-pure)]">
                        Deep {huaweiProposal.sleepStages.deepMin}m
                      </span>
                    )}
                    {huaweiProposal.sleepStages?.remMin != null && (
                      <span className="px-2.5 py-1 rounded-full bg-[var(--c-card-pure)]">
                        REM {huaweiProposal.sleepStages.remMin}m
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StitchButton size="sm" onClick={() => void handleConfirmHuaweiProposal()}>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Confirm &amp; Save to {selectedDate}</span>
                    </StitchButton>
                    <StitchButton
                      size="sm"
                      variant="secondary"
                      onClick={() => setHuaweiProposal(null)}
                    >
                      Discard
                    </StitchButton>
                  </div>
                </div>
              )}

              {/* Manual Sleep Form */}
              <form onSubmit={handleSaveSleep} className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end">
                  <label className="space-y-1 min-w-0">
                    <span className="text-[11px] font-extrabold text-[var(--c-muted)]">Hours</span>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={sleepHours}
                      onChange={(e) => setSleepHours(e.target.value)}
                      placeholder="7"
                      className="w-full chest-input px-3 py-2 text-xs tabular-numbers"
                    />
                  </label>
                  <label className="space-y-1 min-w-0">
                    <span className="text-[11px] font-extrabold text-[var(--c-muted)]">Minutes</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={sleepMins}
                      onChange={(e) => setSleepMins(e.target.value)}
                      placeholder="30"
                      className="w-full chest-input px-3 py-2 text-xs tabular-numbers"
                    />
                  </label>
                  <label className="space-y-1 min-w-0">
                    <span className="text-[11px] font-extrabold text-[var(--c-muted)]">Bedtime</span>
                    <input
                      type="time"
                      value={bedtime}
                      onChange={(e) => setBedtime(e.target.value)}
                      className="w-full min-w-[120px] chest-input px-2.5 py-2 text-xs tabular-numbers"
                    />
                  </label>
                  <label className="space-y-1 min-w-0">
                    <span className="text-[11px] font-extrabold text-[var(--c-muted)]">Wake-up</span>
                    <input
                      type="time"
                      value={wakeTime}
                      onChange={(e) => setWakeTime(e.target.value)}
                      className="w-full min-w-[120px] chest-input px-2.5 py-2 text-xs tabular-numbers"
                    />
                  </label>
                </div>
                <div className="flex justify-end">
                  <StitchButton type="submit" size="sm" disabled={savingSleep} className="w-full sm:w-auto">
                    {savingSleep ? 'Saving...' : 'Save Sleep'}
                  </StitchButton>
                </div>
              </form>

              <p className="text-[11px] font-semibold text-[var(--c-muted)] flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--c-secondary)] shrink-0" />
                <span>
                  Screenshots are read strictly in memory and discarded immediately — never stored. Get the export ZIP from Huawei Health → Me → Profile Picture → Privacy Center → Request Your Data → Health; it's opened on this device and only a daily summary is uploaded.
                </span>
              </p>
            </StitchCard>
          </div>

          {/* Row 1a: Walking Streak 🔥 (ADR-027) */}
          {data && (
            <FitnessStreakCard
              fitness={data.fitness ?? null}
              onChanged={onRefresh}
              showToast={showToast}
            />
          )}

          {/* Row 1b: AI Day Recommendation (Energy Day Coach right on Dashboard!) */}
          <StitchCard className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <StitchMedallion tone="primary" size="md">
                  <Wand2 className="w-5 h-5" />
                </StitchMedallion>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base sm:text-lg font-extrabold text-[var(--c-tertiary)]">
                      AI Day Recommendation
                    </h2>
                    {dayPlan && (
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-[var(--c-secondary-soft)] text-[var(--c-secondary)]">
                        {dayPlan.source === 'gemini' ? 'Gemini AI' : 'Smart Pacing'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    Turns today’s sleep, energy level, and open tasks into a calm, realistic schedule
                  </p>
                </div>
              </div>
              <StitchButton
                size="sm"
                disabled={loadingDayPlan}
                onClick={() => void handleGenerateDayPlan()}
              >
                {loadingDayPlan ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Planning...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>{dayPlan ? 'Refresh Plan' : 'Plan My Day'}</span>
                  </>
                )}
              </StitchButton>
            </div>

            {dayPlan ? (
              <div className="space-y-3.5">
                <div className="rounded-[16px] bg-[var(--c-primary-soft)] border border-[var(--c-border-strong)] p-3.5 space-y-1">
                  <p className="text-[11px] font-extrabold text-[var(--c-primary)]">
                    {dayPlan.energyContext} · {formatSleepDuration(dayPlan.recommendedCapacityMinutes)} focus budget
                  </p>
                  <p className="text-xs font-bold text-[var(--c-tertiary)] leading-relaxed">
                    {dayPlan.summary}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                    Gentle habit cue: {dayPlan.gentleHabitFocus}
                  </p>
                </div>

                {dayPlan.suggestedBlocks.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {dayPlan.suggestedBlocks.map((b, idx) => (
                      <div
                        key={`dash-block-${b.title}-${idx}`}
                        className="rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-extrabold text-[var(--c-tertiary)] truncate">
                          {b.title}
                        </span>
                        <span className="text-[11px] font-bold text-[var(--c-muted)] tabular-numbers shrink-0">
                          {formatMinuteOfDay(b.startMinute)} – {formatMinuteOfDay(b.endMinute)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <StitchButton
                    variant="secondary"
                    size="sm"
                    disabled={applyingPlan}
                    onClick={() => void handleApplyPlan()}
                  >
                    <CheckCircle2 className="w-4 h-4 text-[var(--c-secondary)]" />
                    <span>{applyingPlan ? 'Applying...' : 'Apply to Planner → Today'}</span>
                  </StitchButton>
                  <button
                    type="button"
                    onClick={() => onSubTabChange('mood-patterns')}
                    className="text-xs font-extrabold text-[var(--c-primary-btn)] hover:underline cursor-pointer px-2"
                  >
                    View 14–60 day patterns →
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs font-semibold text-[var(--c-muted)] leading-relaxed">
                Tap <strong>Plan My Day</strong> to get a tailored focus budget, gentle time blocks, and task pacing based on your sleep and energy today — nothing changes in your Planner until you click Apply.
              </p>
            )}
          </StitchCard>

          {/* Row 2: Opt-In Menstrual Cycle Tracking (RA 10173 SPI) */}
          <StitchCard className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <StitchMedallion tone="primary" size="md">
                  <Heart className="w-5 h-5" />
                </StitchMedallion>
                <div>
                  <h2 className="text-lg font-extrabold text-[var(--c-tertiary)]">
                    Menstrual Cycle &amp; Phase Pacing
                  </h2>
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    Optional private wellness tracker — encrypted notes, hidden under Discrete Mode on Overview.
                  </p>
                </div>
              </div>

              {cycleSettings?.trackingEnabled && (
                <StitchButton
                  variant="secondary"
                  size="sm"
                  disabled={savingCycleSettings}
                  onClick={() => void handleToggleCycleTracking(false)}
                >
                  Pause Cycle Tracking
                </StitchButton>
              )}
            </div>

            {!cycleSettings?.trackingEnabled ? (
              /* Opt-in Consent Gate (RA 10173 SPI) */
              <div className="rounded-[18px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] p-5 space-y-4">
                <div className="space-y-1.5">
                  <p className="text-sm font-extrabold text-[var(--c-tertiary)]">
                    Turn on private cycle phase pacing?
                  </p>
                  <p className="text-xs font-semibold text-[var(--c-muted)] leading-relaxed">
                    Chestlist can estimate your Menstrual, Follicular, Ovulatory, and Luteal phases so your daily focus budget stays kind on lower-energy days. Cycle logs stay strictly tied to your account, optional notes are encrypted, and you can pause or delete logs anytime.
                  </p>
                </div>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[var(--c-primary-btn)]"
                  />
                  <span className="text-xs font-bold text-[var(--c-tertiary)] leading-relaxed">
                    I understand this is a personal wellness and planning tool (not medical advice) and I consent to storing my cycle dates privately in Chestlist.
                  </span>
                </label>

                <StitchButton
                  disabled={!consentChecked || savingCycleSettings}
                  onClick={() => void handleToggleCycleTracking(true)}
                >
                  {savingCycleSettings ? 'Enabling...' : 'Enable Cycle Tracking'}
                </StitchButton>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left: Status + Log Period + Settings */}
                <div className="lg:col-span-6 space-y-4">
                  {/* Phase Summary Banner */}
                  <div className="rounded-[18px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                          Current Estimate
                        </span>
                        <h3 className="text-xl font-extrabold text-[var(--c-tertiary)]">
                          {cycleStatus?.phase
                            ? discreteMode
                              ? cycleStatus.discreteLabel
                              : `${cycleStatus.phase} · Day ${cycleStatus.cycleDay}`
                            : 'Ready for your first log'}
                        </h3>
                      </div>
                      {cycleStatus?.nextPeriodDate && (
                        <div className="text-right">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--c-muted)] block">
                            Next Predicted
                          </span>
                          <span className="text-xs font-extrabold text-[var(--c-primary)] tabular-numbers">
                            {cycleStatus.nextPeriodDate}
                            {cycleStatus.daysUntilNextPeriod != null
                              ? ` (${cycleStatus.daysUntilNextPeriod}d)`
                              : ''}
                          </span>
                        </div>
                      )}
                    </div>
                    <p className="text-xs font-semibold text-[var(--c-muted)] leading-relaxed">
                      {cycleStatus?.phaseCue}
                    </p>
                  </div>

                  {/* Log a Period Start/End */}
                  <form
                    onSubmit={handleAddCycleLog}
                    className="rounded-[18px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-4 space-y-3"
                  >
                    <p className="text-xs font-extrabold text-[var(--c-tertiary)]">
                      Log Period Dates
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="space-y-1">
                        <span className="text-[11px] font-bold text-[var(--c-muted)]">Start date</span>
                        <input
                          type="date"
                          required
                          value={periodStart}
                          onChange={(e) => setPeriodStart(e.target.value)}
                          className="w-full chest-input px-3 py-2 text-xs"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-bold text-[var(--c-muted)]">
                          End date (optional)
                        </span>
                        <input
                          type="date"
                          value={periodEnd}
                          onChange={(e) => setPeriodEnd(e.target.value)}
                          className="w-full chest-input px-3 py-2 text-xs"
                        />
                      </label>
                    </div>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-[var(--c-muted)]">
                        Private note (AES-256 encrypted, optional)
                      </span>
                      <input
                        type="text"
                        value={periodNotes}
                        onChange={(e) => setPeriodNotes(e.target.value)}
                        placeholder="e.g., Mild fatigue — stayed hydrated"
                        maxLength={500}
                        className="w-full chest-input px-3 py-2 text-xs"
                      />
                    </label>
                    <StitchButton type="submit" size="sm" disabled={savingCycleLog}>
                      {savingCycleLog ? 'Saving...' : 'Save Period Log'}
                    </StitchButton>
                  </form>

                  {/* Cycle & Period Length Tuning */}
                  <div className="rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3.5 flex flex-wrap items-end gap-3">
                    <label className="space-y-1 flex-1 min-w-[110px]">
                      <span className="text-[11px] font-bold text-[var(--c-muted)]">
                        Avg cycle (20–45d)
                      </span>
                      <input
                        type="number"
                        min={20}
                        max={45}
                        value={avgCycleLength}
                        onChange={(e) => setAvgCycleLength(Number(e.target.value))}
                        className="w-full chest-input px-3 py-1.5 text-xs tabular-numbers"
                      />
                    </label>
                    <label className="space-y-1 flex-1 min-w-[110px]">
                      <span className="text-[11px] font-bold text-[var(--c-muted)]">
                        Avg period (2–10d)
                      </span>
                      <input
                        type="number"
                        min={2}
                        max={10}
                        value={avgPeriodLength}
                        onChange={(e) => setAvgPeriodLength(Number(e.target.value))}
                        className="w-full chest-input px-3 py-1.5 text-xs tabular-numbers"
                      />
                    </label>
                    <StitchButton
                      size="sm"
                      variant="secondary"
                      disabled={savingCycleSettings}
                      onClick={() => void handleSaveCycleLengths()}
                    >
                      Update
                    </StitchButton>
                  </div>
                </div>

                {/* Right: Monthly Phase Calendar + Recent Logs */}
                <div className="lg:col-span-6 space-y-4">
                  <div className="rounded-[18px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[var(--c-tertiary)] flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-[var(--c-primary)]" />
                        <span>Phase Map ({selectedDate.slice(0, 7)})</span>
                      </span>
                      <div className="flex flex-wrap gap-2 text-[10px] font-extrabold">
                        {Object.entries(PHASE_STYLES).map(([phaseName, st]) => (
                          <span key={phaseName} className="inline-flex items-center gap-1 text-[var(--c-muted)]">
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: st.dot }} />
                            {phaseName}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-7 gap-1.5">
                      {(data?.cycleCalendar ?? []).map((cell) => {
                        const style = cell.phase ? PHASE_STYLES[cell.phase] : null;
                        const isSelected = cell.date === selectedDate;
                        return (
                          <div
                            key={cell.date}
                            title={
                              cell.phase
                                ? `${cell.date}: ${discreteMode ? 'Wellness day' : `${cell.phase} (Day ${cell.cycleDay})`}`
                                : cell.date
                            }
                            className={cn(
                              'rounded-[10px] py-2 text-center border text-[11px] font-extrabold tabular-numbers',
                              isSelected ? 'ring-2 ring-[var(--c-primary-btn)]' : ''
                            )}
                            style={{
                              backgroundColor: style ? style.bg : 'var(--c-card)',
                              color: style ? style.ink : 'var(--c-muted)',
                              borderColor: cell.isLoggedPeriod
                                ? 'var(--c-primary-btn)'
                                : 'var(--c-border)',
                            }}
                          >
                            {Number(cell.date.slice(8, 10))}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Logged Periods History */}
                  {(data?.cycleLogs ?? []).length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                        Saved Period Logs
                      </p>
                      {(data?.cycleLogs ?? []).slice(0, 5).map((log) => (
                        <div
                          key={log.id}
                          className="rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-extrabold text-[var(--c-tertiary)] tabular-numbers">
                              {log.periodStartDate}
                              {log.periodEndDate ? ` → ${log.periodEndDate}` : ''}
                            </p>
                            {log.notes && (
                              <p className="text-[11px] font-semibold text-[var(--c-muted)] truncate">
                                {log.notes}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCycleLog(log.id)}
                            aria-label={`Delete log ${log.periodStartDate}`}
                            className="p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </StitchCard>

          {/* Row 3: Tier 2 Infinix Android Auto-Sync (MacroDroid / Tasker Webhook — ADR-018) */}
          <StitchCard className="space-y-4">
            <button
              type="button"
              onClick={() => void handleToggleSyncPanel()}
              aria-expanded={syncPanelOpen}
              className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <StitchMedallion tone="secondary" size="md">
                  <Smartphone className="w-5 h-5" />
                </StitchMedallion>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">
                      Infinix Android Auto-Sync (Optional)
                    </h2>
                    <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-[var(--c-secondary-soft)] text-[var(--c-secondary)]">
                      MacroDroid / Tasker
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    Send morning sleep &amp; step totals automatically from your Huawei watch + Android phone via a private token.
                  </p>
                </div>
              </div>
              {syncPanelOpen ? (
                <ChevronUp className="w-5 h-5 text-[var(--c-muted)] shrink-0" />
              ) : (
                <ChevronDown className="w-5 h-5 text-[var(--c-muted)] shrink-0" />
              )}
            </button>

            {syncPanelOpen && (
              <div className="pt-3 border-t border-[var(--c-border)] space-y-4">
                <div className="rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-xs font-extrabold text-[var(--c-tertiary)] flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-[var(--c-primary)]" />
                        <span>
                          {syncStatus?.configured
                            ? `Active Sync Token (${syncStatus.tokenPrefix})`
                            : 'No sync token active yet'}
                        </span>
                      </p>
                      <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                        {syncStatus?.lastSyncedAt
                          ? `Last synced: ${new Date(syncStatus.lastSyncedAt).toLocaleString()}`
                          : 'Stored only as a one-way SHA-256 hash — revoke anytime with one tap.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <StitchButton
                        type="button"
                        size="sm"
                        disabled={loadingSync}
                        onClick={() => void handleGenerateSyncToken()}
                      >
                        {loadingSync
                          ? 'Working...'
                          : syncStatus?.configured
                            ? 'Rotate Token'
                            : 'Generate Sync Token'}
                      </StitchButton>
                      {syncStatus?.configured && (
                        <StitchButton
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={loadingSync}
                          onClick={() => void handleRevokeSyncToken()}
                        >
                          Revoke
                        </StitchButton>
                      )}
                    </div>
                  </div>

                  {freshSyncToken && (
                    <div className="rounded-[12px] bg-[var(--c-primary-soft)] border border-[var(--c-primary-btn)] p-3 space-y-2">
                      <p className="text-[11px] font-extrabold text-[var(--c-primary)]">
                        Save this token now — for your privacy it is only shown once!
                      </p>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 text-[11px] font-bold bg-[var(--c-card-pure)] text-[var(--c-tertiary)] px-2.5 py-1.5 rounded-[8px] border border-[var(--c-border)] overflow-x-auto">
                          {freshSyncToken}
                        </code>
                        <StitchButton
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => void copyTextSafe(freshSyncToken, 'Sync token')}
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </StitchButton>
                      </div>
                    </div>
                  )}
                </div>

                {/* Copy-Paste MacroDroid / Tasker Setup Guide */}
                <div className="rounded-[16px] bg-[var(--c-soft)]/60 border border-[var(--c-border)] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[var(--c-tertiary)]">
                      Quick Setup for MacroDroid / Tasker (HTTP POST)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyTextSafe(
                          `${typeof window !== 'undefined' ? window.location.origin : ''}${syncStatus?.webhookPath || '/api/v1/energy-cycle/health-sync'}`,
                          'Webhook URL'
                        )
                      }
                      className="text-[11px] font-extrabold text-[var(--c-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy URL</span>
                    </button>
                  </div>
                  <p className="text-[11px] font-semibold text-[var(--c-muted)] leading-relaxed">
                    1. Send a <code className="font-bold text-[var(--c-tertiary)]">POST</code> request to{' '}
                    <code className="font-bold text-[var(--c-tertiary)]">
                      {syncStatus?.webhookPath || '/api/v1/energy-cycle/health-sync'}
                    </code>{' '}
                    with header{' '}
                    <code className="font-bold text-[var(--c-tertiary)]">X-Health-Sync-Token</code>.
                    <br />
                    2. Use this JSON body after Huawei Health syncs each morning:
                  </p>
                  <pre className="text-[11px] font-semibold bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border border-[var(--c-border)] rounded-[12px] p-3 overflow-x-auto">
{`{
  "sleepMinutes": 450,
  "bedtime": "23:10",
  "wakeTime": "06:40",
  "sleepScore": 84,
  "steps": 6200
}`}
                  </pre>
                </div>
              </div>
            )}
          </StitchCard>

          {/* Row 5: Tier 3 Direct Huawei Health Kit Cloud OAuth (ADR-018, ADR-020) */}
          <StitchCard className="space-y-4">
            <button
              type="button"
              onClick={() => void handleToggleHuaweiCloud()}
              aria-expanded={huaweiCloudOpen}
              className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <StitchMedallion tone="primary" size="md">
                  <Cloud className="w-5 h-5" />
                </StitchMedallion>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">
                      Direct Huawei Health Kit Cloud Sync
                    </h2>
                    <span
                      className={cn(
                        'text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full',
                        huaweiCloudStatus?.status === 'connected'
                          ? 'bg-[var(--c-secondary-soft)] text-[var(--c-secondary)]'
                          : huaweiCloudStatus?.status === 'reconnect_required'
                            ? 'bg-[var(--c-alert-soft)] text-[var(--c-alert)]'
                            : 'bg-[var(--c-primary-soft)] text-[var(--c-primary)]'
                      )}
                    >
                      {huaweiCloudStatus?.status === 'connected'
                        ? 'Connected'
                        : huaweiCloudStatus?.status === 'reconnect_required'
                          ? 'Reconnect Needed'
                          : 'Tier 3 Cloud OAuth'}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    Once connected, steps, sleep, resting heart rate, stress &amp; recorded walks sync automatically each time you open Chestlist, catching up on any days you missed.
                  </p>
                </div>
              </div>
              {huaweiCloudOpen ? (
                <ChevronUp className="w-5 h-5 text-[var(--c-muted)] shrink-0" />
              ) : (
                <ChevronDown className="w-5 h-5 text-[var(--c-muted)] shrink-0" />
              )}
            </button>

            {huaweiCloudOpen && (
              <div className="pt-3 border-t border-[var(--c-border)] space-y-4">
                {huaweiCloudError && (
                  <div className="rounded-[12px] bg-[var(--c-alert-soft)] border border-[var(--c-alert)]/30 px-3.5 py-2.5 text-xs font-bold text-[var(--c-alert)] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{huaweiCloudError}</span>
                  </div>
                )}

                <div className="rounded-[16px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-extrabold text-[var(--c-tertiary)]">
                      {huaweiCloudStatus?.status === 'connected'
                        ? 'Huawei Health Cloud Connected'
                        : huaweiCloudStatus?.status === 'reconnect_required'
                          ? 'Session expired — reconnect your Huawei account'
                          : 'Not connected yet'}
                    </p>
                    <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                      {huaweiCloudStatus?.lastSyncedAt
                        ? `Last cloud sync: ${new Date(huaweiCloudStatus.lastSyncedAt).toLocaleString()}`
                        : 'Minimum read-only scopes: sleep, steps, resting HR & stress. Tokens encrypted with AES-256-GCM.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {huaweiCloudStatus?.status === 'connected' ? (
                      <>
                        <StitchButton
                          type="button"
                          size="sm"
                          disabled={huaweiCloudSyncing || huaweiCloudLoading}
                          onClick={() => void handleSyncHuaweiCloud()}
                        >
                          <RefreshCw
                            className={cn('w-3.5 h-3.5', huaweiCloudSyncing && 'animate-spin')}
                          />
                          <span>{huaweiCloudSyncing ? 'Syncing...' : 'Sync now'}</span>
                        </StitchButton>
                        <StitchButton
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={huaweiCloudLoading || huaweiCloudSyncing}
                          onClick={() => void handleDisconnectHuaweiCloud()}
                        >
                          <Unlink className="w-3.5 h-3.5" />
                          <span>Disconnect</span>
                        </StitchButton>
                      </>
                    ) : (
                      <StitchButton
                        type="button"
                        size="sm"
                        disabled={huaweiCloudLoading}
                        onClick={() => void handleConnectHuaweiCloud()}
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>
                          {huaweiCloudLoading
                            ? 'Connecting...'
                            : huaweiCloudStatus?.status === 'reconnect_required'
                              ? 'Reconnect Huawei Health'
                              : 'Connect Huawei Health'}
                        </span>
                      </StitchButton>
                    )}
                  </div>
                </div>

                {/* Honest Guide for Infinix & Non-Huawei Android Phones */}
                <div className="rounded-[16px] bg-[var(--c-soft)]/60 border border-[var(--c-border)] p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[var(--c-tertiary)]">
                      Using an Infinix or Non-Huawei Android Phone?
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyTextSafe(
                          huaweiCloudStatus?.redirectUri ||
                            `${typeof window !== 'undefined' ? window.location.origin : ''}/api/v1/integrations/huawei/callback`,
                          'Callback Redirect URI'
                        )
                      }
                      className="text-[11px] font-extrabold text-[var(--c-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy Callback URI</span>
                    </button>
                  </div>
                  <p className="text-[11px] font-semibold text-[var(--c-tertiary)] leading-relaxed">
                    If your Huawei Health app only shows <strong>adidas Running</strong> and{' '}
                    <strong>Strava</strong> under <em>Data sharing and authorization</em>, that’s normal on non-Huawei phones — Huawei hides Health Kit unless Huawei AppGallery + HMS Core and a verified developer app are installed.
                  </p>
                  <ol className="list-decimal list-inside text-[11px] font-semibold text-[var(--c-muted)] space-y-1 leading-relaxed">
                    <li>
                      <strong className="text-[var(--c-tertiary)]">Easiest Daily Option:</strong> Use{' '}
                      <strong className="text-[var(--c-tertiary)]">Huawei Screenshot</strong> at the top of this page (2 taps, reads sleep duration, bedtime, wake-up &amp; stages).
                    </li>
                    <li>
                      <strong className="text-[var(--c-tertiary)]">Best Full History Option (Works on Infinix):</strong> In Huawei Health, tap{' '}
                      <strong className="text-[var(--c-tertiary)]">Me → your profile picture → Privacy center → Request your data → Health</strong>, download the ZIP Huawei emails you, and upload the JSON file with{' '}
                      <strong className="text-[var(--c-tertiary)]">Huawei JSON</strong> above!
                    </li>
                    <li>
                      <strong className="text-[var(--c-tertiary)]">Advanced Cloud OAuth:</strong> If you later install Huawei AppGallery + HMS Core and register an AppGallery Connect app, add{' '}
                      <code className="font-bold text-[var(--c-tertiary)]">HUAWEI_CLIENT_ID</code> &amp;{' '}
                      <code className="font-bold text-[var(--c-tertiary)]">HUAWEI_CLIENT_SECRET</code> in <code className="font-bold text-[var(--c-tertiary)]">.env</code> with the Callback URI below.
                    </li>
                  </ol>
                  <p className="text-[11px] font-semibold text-[var(--c-muted)] flex items-center gap-1.5 pt-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--c-secondary)] shrink-0" />
                    <span>
                      Callback URI:{' '}
                      <code className="font-bold text-[var(--c-tertiary)] break-all">
                        {huaweiCloudStatus?.redirectUri || '/api/v1/integrations/huawei/callback'}
                      </code>
                    </span>
                  </p>
                </div>
              </div>
            )}
          </StitchCard>
        </div>
      ) : (
        /* Mood & Patterns Sub-Tab */
        <div className="space-y-6">
          {/* Mood & Weather Check-in + One-Way Privacy Notice */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <StitchCard className="lg:col-span-7 space-y-4">
              <div className="flex items-center gap-2.5">
                <StitchMedallion tone="primary" size="sm">
                  <CloudSun className="w-4 h-4" />
                </StitchMedallion>
                <div>
                  <h2 className="text-lg font-extrabold text-[var(--c-tertiary)]">
                    Mood, Weather &amp; Note ({selectedDate})
                  </h2>
                  <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                    Moods are logged once, in the night check-in on Overview.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                  Moods from your night check-in
                </span>
                {(data?.todayCheckinMoods ?? []).length > 0 ? (
                  <ul className="flex flex-wrap gap-1.5" aria-label="Moods logged in the night check-in">
                    {(data?.todayCheckinMoods ?? []).map((label) => {
                      const emotion = EMOTIONS.find((e) => e.label === label);
                      return (
                        <li
                          key={label}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold border border-[var(--c-border)] bg-[var(--c-card-pure)] text-[var(--c-tertiary)]"
                        >
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: emotion?.color ?? 'var(--c-muted)' }}
                          />
                          {label}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    No moods logged for {selectedDate} yet.
                  </p>
                )}
                {onOpenCheckin && (
                  <StitchButton size="sm" variant="secondary" onClick={onOpenCheckin}>
                    Log moods in the night check-in
                  </StitchButton>
                )}
              </div>

              <div className="space-y-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                  Weather Outside
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {WEATHER_OPTIONS.map((w) => {
                    const active = selectedWeather === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setSelectedWeather(w)}
                        aria-pressed={active}
                        className={cn(
                          'px-3 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer',
                          active
                            ? 'bg-[var(--c-secondary)] text-white border-transparent'
                            : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border)] hover:bg-[var(--c-soft)]'
                        )}
                      >
                        {w}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                  Short Mood Note
                </span>
                <textarea
                  rows={2}
                  value={moodReflection}
                  onChange={(e) => setMoodReflection(e.target.value)}
                  placeholder="One calm line about how today feels..."
                  maxLength={600}
                  className="w-full chest-input px-3.5 py-2.5 text-xs resize-none"
                />
              </label>

              <StitchButton size="sm" disabled={savingMood} onClick={() => void handleSaveMoodWeather()}>
                {savingMood ? 'Saving...' : 'Save Weather & Note'}
              </StitchButton>
            </StitchCard>

            {/* 30-Day Mood & Weather Overview */}
            <StitchCard className="lg:col-span-5 space-y-4">
              <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">
                Recent Mood &amp; Weather Mix
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3">
                  <span className="text-[10px] font-extrabold uppercase text-[var(--c-muted)]">
                    Top Mood
                  </span>
                  <p className="text-base font-extrabold text-[var(--c-primary)] mt-1">
                    {patternStats?.topMood || '—'}
                  </p>
                </div>
                <div className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] p-3">
                  <span className="text-[10px] font-extrabold uppercase text-[var(--c-muted)]">
                    Avg Sleep
                  </span>
                  <p className="text-base font-extrabold tabular-numbers text-[var(--c-secondary)] mt-1">
                    {formatSleepDuration(patternStats?.avgSleepMinutes)}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {Object.entries(patternStats?.moodCounts ?? {}).length === 0 ? (
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    Save your first check-in to see your monthly mood breakdown.
                  </p>
                ) : (
                  Object.entries(patternStats?.moodCounts ?? {})
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 5)
                    .map(([mood, count]) => {
                      const pct = Math.round(
                        (count / Math.max(1, patternStats?.daysTracked || 1)) * 100
                      );
                      return (
                        <div key={mood} className="space-y-1">
                          <div className="flex justify-between text-xs font-bold">
                            <span className="text-[var(--c-tertiary)]">{mood}</span>
                            <span className="text-[var(--c-muted)] tabular-numbers">
                              {count}d ({pct}%)
                            </span>
                          </div>
                          <StitchProgressTrack value={pct} tone="primary" label={`${mood} mood frequency`} />
                        </div>
                      );
                    })
                )}
              </div>
            </StitchCard>
          </div>

          {/* Row 2: Gemini Energy Day Coach + 14-60 Day Pattern Insights */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Energy Day Coach */}
            <StitchCard className="lg:col-span-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <StitchMedallion tone="primary" size="sm">
                    <Wand2 className="w-4 h-4" />
                  </StitchMedallion>
                  <div>
                    <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">
                      Energy Day Coach
                    </h2>
                    <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                      Matches your Planner tasks to today’s real energy budget
                    </p>
                  </div>
                </div>
                <StitchButton
                  size="sm"
                  disabled={loadingDayPlan}
                  onClick={() => void handleGenerateDayPlan()}
                >
                  {loadingDayPlan ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Planning...</span>
                    </>
                  ) : (
                    <span>Plan My Day</span>
                  )}
                </StitchButton>
              </div>

              {dayPlan ? (
                <div className="space-y-3.5">
                  <div className="rounded-[16px] bg-[var(--c-primary-soft)] border border-[var(--c-border-strong)] p-3.5 space-y-1">
                    <p className="text-[11px] font-extrabold text-[var(--c-primary)]">
                      {dayPlan.energyContext} · {formatSleepDuration(dayPlan.recommendedCapacityMinutes)} focus budget
                    </p>
                    <p className="text-xs font-bold text-[var(--c-tertiary)] leading-relaxed">
                      {dayPlan.summary}
                    </p>
                    <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                      Gentle habit cue: {dayPlan.gentleHabitFocus}
                    </p>
                  </div>

                  {dayPlan.suggestedBlocks.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-muted)] flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Suggested Gentle Blocks</span>
                      </p>
                      {dayPlan.suggestedBlocks.map((b, idx) => (
                        <div
                          key={`${b.title}-${idx}`}
                          className="rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3 py-2 flex items-center justify-between text-xs"
                        >
                          <span className="font-extrabold text-[var(--c-tertiary)] truncate">
                            {b.title}
                          </span>
                          <span className="text-[11px] font-bold text-[var(--c-muted)] tabular-numbers shrink-0">
                            {formatMinuteOfDay(b.startMinute)} – {formatMinuteOfDay(b.endMinute)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {dayPlan.suggestedDeferrals.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                        Okay to slide to a stronger day
                      </p>
                      {dayPlan.suggestedDeferrals.map((d) => (
                        <p key={d.taskId} className="text-xs font-semibold text-[var(--c-muted)]">
                          • <span className="font-bold text-[var(--c-tertiary)]">{d.title}</span> →{' '}
                          {d.suggestedDate} ({d.reason})
                        </p>
                      ))}
                    </div>
                  )}

                  <StitchButton
                    variant="secondary"
                    size="sm"
                    disabled={applyingPlan}
                    onClick={() => void handleApplyPlan()}
                  >
                    <CheckCircle2 className="w-4 h-4 text-[var(--c-secondary)]" />
                    <span>{applyingPlan ? 'Applying...' : 'Apply to Planner → Today'}</span>
                  </StitchButton>
                </div>
              ) : (
                <p className="text-xs font-semibold text-[var(--c-muted)] leading-relaxed">
                  Click <strong>Plan My Day</strong> anytime to turn your sleep, energy level, and open tasks into a calm, realistic schedule — nothing changes until you click Apply.
                </p>
              )}
            </StitchCard>

            {/* 14–60 Day Personal Pattern Insights */}
            <StitchCard className="lg:col-span-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <StitchMedallion tone="secondary" size="sm">
                    <TrendingUp className="w-4 h-4" />
                  </StitchMedallion>
                  <div>
                    <h2 className="text-base font-extrabold text-[var(--c-tertiary)]">
                      Personal Rhythm Patterns
                    </h2>
                    <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                      14–60 day non-medical insights from your logs
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {([14, 30, 60] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setPatternDays(d)}
                      className={cn(
                        'px-2.5 py-1 rounded-[9px] text-[11px] font-extrabold border cursor-pointer',
                        patternDays === d
                          ? 'bg-[var(--c-secondary)] text-white border-transparent'
                          : 'bg-[var(--c-card-pure)] text-[var(--c-muted)] border-[var(--c-border)]'
                      )}
                    >
                      {d}d
                    </button>
                  ))}
                  <StitchButton
                    size="sm"
                    variant="secondary"
                    disabled={loadingPatterns}
                    onClick={() => void handleGeneratePatterns()}
                  >
                    {loadingPatterns ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Analyze'}
                  </StitchButton>
                </div>
              </div>

              {patternReport ? (
                <div className="space-y-3">
                  <p className="text-xs font-bold text-[var(--c-tertiary)] leading-relaxed rounded-[14px] bg-[var(--c-secondary-soft)] p-3.5">
                    {patternReport.summary}
                  </p>
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                      What stood out
                    </p>
                    <ul className="space-y-1">
                      {patternReport.observations.map((obs, idx) => (
                        <li key={idx} className="text-xs font-semibold text-[var(--c-tertiary)]">
                          • {obs}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                      Gentle ideas to try
                    </p>
                    <ul className="space-y-1">
                      {patternReport.gentleSuggestions.map((sug, idx) => (
                        <li key={idx} className="text-xs font-semibold text-[var(--c-muted)]">
                          • {sug}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <p className="text-xs font-semibold text-[var(--c-muted)] leading-relaxed">
                  Pick a 14, 30, or 60-day window and tap <strong>Analyze</strong> to spot how your sleep hours, weather, moods, and cycle rhythm line up with your strongest days.
                </p>
              )}
            </StitchCard>
          </div>
        </div>
      )}
    </div>
  );
};
