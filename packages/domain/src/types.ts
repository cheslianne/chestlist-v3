/**
 * Types for Chestlist - Minimalist pastel personal finance and life tracker
 * All monetary amounts are stored as integer centavos.
 */

export type ThemeName =
  | 'sand-terracotta'
  | 'blush-espresso'
  | 'pistachio-cream'
  | 'honeybee-amber'
  | 'sakura-blossom';

export type CategoryName = string;

export interface ExpenseSubcategory {
  id: string;
  categoryId: string;
  userId: string | null;
  key: string;
  label: string;
  sortOrder: number;
  isArchived: boolean;
}

export interface ExpenseCategory {
  id: string;
  userId: string | null;
  key: string;
  label: string;
  icon: string;
  color: string;
  textColor: string;
  sortOrder: number;
  isArchived: boolean;
  subcategories: ExpenseSubcategory[];
}

export interface LearnedCategoryRule {
  id: string;
  keyword: string;
  categoryId: string;
  subcategoryId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ExpenseCategorizationResult {
  categoryId: string | null;
  categoryKey: string | null;
  categoryLabel: string | null;
  subcategoryId: string | null;
  subcategoryKey: string | null;
  subcategoryLabel: string | null;
  categoryConfidence: number;
  subcategoryConfidence: number;
  newSubcategorySuggestion: string | null;
  source: 'learned_rule' | 'history' | 'cache' | 'ai' | 'none';
  needsManualPicker: boolean;
  aiFailed?: boolean;
  errorCode?: string;
  errorStatus?: number;
  errorMessage?: string;
}

export interface CategoryConfig {
  id?: string;
  key?: string;
  name: CategoryName;
  icon?: string;
  color: string; // Pastel background
  textColor: string; // Always dark #3A2E33
  limitCentavos: number;
}

export interface Expense {
  id: string;
  title: string;
  amountCentavos: number;
  category: CategoryName;
  categoryId?: string;
  subcategoryId?: string | null;
  subcategoryLabel?: string | null;
  categoryConfidence?: number | null;
  subcategoryConfidence?: number | null;
  categoryUserConfirmed?: boolean;
  merchant?: string | null;
  date: string; // ISO date string YYYY-MM-DD
  account?: string;
  note?: string;
  createdAt: number;
}

/** Alkansya style (ADR-052). 'treasure chest' and 'tin can' are older values, shown as a glass jar. */
export type ContainerSkin = 'glass jar' | 'bamboo' | 'piggy bank' | 'treasure chest' | 'tin can';

export interface GoalDeposit {
  id: string;
  goalId: string;
  /** Signed: a withdrawal is negative, so summing a goal's rows gives what is saved now. */
  amountCentavos: number;
  /** Missing on older rows, which are all deposits. */
  kind?: 'deposit' | 'withdrawal';
  date: string; // YYYY-MM-DD
  fromAccount?: string;
  createdAt: number;
}

export interface SavingsGoal {
  id: string;
  title: string;
  targetCentavos: number;
  startDate: string; // YYYY-MM-DD
  deadline: string; // YYYY-MM-DD
  backingAccount: string;
  containerSkin: ContainerSkin;
  deposits: GoalDeposit[];
  isCompleted?: boolean;
  note?: string;
  emoji?: string;

  // Dynamically computed in data layer (api.ts):
  savedCentavos: number;
  remainingCentavos: number;
  daysLeft: number;
  totalDays: number;
  daysElapsed: number;
  percentage: number;
  requiredPerDayCentavos: number;
  requiredPerWeekCentavos: number;
  isOffPace: boolean;
  isDeadlinePassed: boolean;
}

export type DebtType = 'Pay later' | 'Personal' | 'Loan' | 'Other';
export type DebtStatus = 'paid' | 'overdue' | 'due soon' | 'active';

export interface DebtPayment {
  id: string;
  debtId: string;
  amountCentavos: number;
  date: string;
  time?: string;
  channel: 'GCash' | 'Maya' | 'Bank' | 'Cash' | 'Other';
  paidFromAccount?: string;
  notes?: string;
  transactionId?: string;
  createdAt: number;
}

export interface DebtItem {
  id: string;
  title: string;
  creditor?: string;
  lender?: string; // backward compat alias
  type: DebtType;
  totalCentavos: number;
  amountCentavos: number; // backward compat alias
  paidCentavos: number;
  remainingCentavos: number;
  percentagePaid: number;
  dueDate: string;
  dueTime?: string;
  remindersEnabled: boolean;
  notes?: string;
  payments: DebtPayment[];
  status: DebtStatus;
  daysLeft: number;
  isDueSoon: boolean;
  isDueToday: boolean;
  isOverdue: boolean;
  isArchived?: boolean;
  /** Optional number of installments (ADR-053); null when she didn't set one. */
  installmentCount?: number | null;
}

export type AccountType =
  | 'Bank'
  | 'E-wallet'
  | 'Digital bank'
  | 'Cash stash';

export type TransactionSource = 'Manual' | 'Paste import' | 'CSV' | 'System';

export interface AccountTransaction {
  id: string;
  accountId: string;
  toAccountId?: string;
  type:
    | 'expense'
    | 'savings_deposit'
    | 'debt_payment'
    | 'adjustment'
    | 'transfer_in'
    | 'transfer_out'
    | 'income';
  direction: 'inflow' | 'outflow';
  amountCentavos: number;
  description: string;
  note?: string;
  date: string; // YYYY-MM-DD
  time?: string;
  category?: CategoryName;
  categoryId?: string;
  subcategoryId?: string | null;
  categoryConfidence?: number | null;
  subcategoryConfidence?: number | null;
  categoryUserConfirmed?: boolean;
  merchant?: string | null;
  source?: TransactionSource;
  referenceNumber?: string;
  createdAt: number;
}

export interface AccountWallet {
  id: string;
  name: string;
  nickname?: string;
  type: AccountType;
  openingBalanceCentavos: number;
  balanceCentavos: number;
  accountNumber?: string; // full number (fake sample, e.g. "09171234821")
  last4?: string; // e.g. "4821"
  lastConfirmedDate: string; // YYYY-MM-DD
  isStale: boolean; // confirmed > 7 days ago
  color: string; // pastel card swatch
  textColor?: string;
  icon?: string;
  isArchived?: boolean;
  transactions?: AccountTransaction[];
  backingGoalIds?: string[]; // goal ids backed by this account
}

export interface ParsedMessageResult {
  amountCentavos: number;
  merchant: string;
  direction: 'debit' | 'credit';
  category: CategoryName;
  suggestedAccountId?: string;
  suggestedAccountName: string;
  referenceNumber: string;
  isDuplicate: boolean;
}

export type ChecklistCategory = 'General' | 'School Activity';
export type ChecklistStatus = 'Not started' | 'In progress' | 'Done';

export interface ChecklistItem {
  id: string;
  title: string;
  category: ChecklistCategory;
  status: ChecklistStatus;
  dueDate?: string; // YYYY-MM-DD
  completedAt?: number;
  sortOrder: number;
  wasStartedBefore?: boolean;
  // Backward compatibility alias
  text?: string;
  completed?: boolean;
}

export interface ChecklistProgressInfo {
  total: number;
  completed: number;
  percentage: number;
  label: string; // e.g. "50% (3 of 6 tasks)"
  mascotState: 1 | 2 | 3 | 4 | 5;
  mascotCaption: string;
}

export type DiaryMood =
  | 'Happy'
  | 'Calm'
  | 'Excited'
  | 'Grateful'
  | 'Inspired'
  | 'Tired'
  | 'Anxious'
  | 'Sad'
  | 'Frustrated'
  | 'Yearning';

export interface DiarySticker {
  id: string;
  key: string;
  x: number; // percentage (0 to 90)
  y: number; // percentage (0 to 90)
  rotation: number; // degrees (-15 to 15)
}

export type SongLanguage = 'All' | 'Mixed' | 'OPM' | 'Western' | 'Korean' | 'Chinese' | 'Japanese';
export type SongEnergy = 'low' | 'medium' | 'high';
export type CatalogSongLanguage =
  | 'OPM'
  | 'Western'
  | 'English'
  | 'Korean'
  | 'Chinese'
  | 'Japanese'
  | 'Global';

export interface CatalogSong {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  energy: SongEnergy;
  moods: DiaryMood[];
  language: CatalogSongLanguage;
  whyItFits: string;
  coverColor: string;
  previewUrl?: string | null;
  artworkUrl?: string | null;
  externalUrl?: string | null;
  provider?: 'itunes' | 'deezer' | 'curated' | 'mock';
}

export interface SongLyricLine {
  timeSec: number | null;
  text: string;
}

export interface SongLyricsResult {
  synced: boolean;
  lines: SongLyricLine[];
  durationSec: number | null;
  source: 'lrclib' | 'none';
}

export interface AttachedSong {
  provider: 'spotify' | 'itunes' | 'deezer' | 'curated' | 'mock';
  trackId: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  externalUrl: string | null;
  previewUrl?: string | null;
  artworkUrl?: string | null;
  coverColor?: string;
  /** Official Spotify URI (e.g., spotify:track:...) when matched for full-song Premium playback */
  spotifyUri?: string | null;
  /** Whether clipStartSec/clipEndSec refers to the full Spotify track or the 30s preview */
  clipSource?: 'spotify' | 'preview';
  /** User-selected relatable lyric line(s) from the song */
  relatableLyric?: string | null;
  /** Timestamp (in seconds) of the relatable lyric inside the full track, if synced */
  lyricTimestampSec?: number | null;
  /** Chosen start second inside the full song (Spotify) or 30s preview */
  clipStartSec?: number | null;
  /** Chosen end second inside the full song (Spotify) or 30s preview */
  clipEndSec?: number | null;
  /** Visual card mode picked in the Instagram-style music clip scrubber */
  clipStyle?: 'card' | 'lyric' | 'minimal';
}

export interface SongFeedbackRecord {
  trackId: string;
  action: 'picked' | 'skipped' | 'liked' | 'disliked';
  mood: DiaryMood;
  timestamp: number;
  title?: string;
  artist?: string;
}

export interface AiTasteProfile {
  favoriteArtists: string[];
  favoriteGenres: string[];
  favoriteSongs: string[];
  avoidVibes: string[];
  personalContext: string;
  updatedAt: number;
}

export type DiaryMoodSource = 'auto' | 'user' | 'ai' | 'estimate';
export type DiaryDetectedLanguage = 'English' | 'Tagalog' | 'Taglish';

export interface DiaryEntry {
  id: string;
  title?: string;
  date: string; // YYYY-MM-DD
  formattedDate?: string;
  content: string;
  wordCount: number;
  mood: DiaryMood;
  moodSource: DiaryMoodSource;
  detectedLanguage?: DiaryDetectedLanguage;
  aiSummary?: string;
  aiEnergy?: SongEnergy;
  aiThemes?: string[];
  analyzedHash?: string;
  location?: string;
  stickers: DiarySticker[];
  attachedSong?: AttachedSong;
  createdAt: number;
  updatedAt: number;
  // Backward compatibility fields
  body?: string;
  category?: string;
}

export interface NotesPinState {
  pinHash: string;
  isConfigured: boolean;
  failedAttempts: number;
  lockedUntil: number; // ms timestamp
  lockoutDurationLevel: number; // 0, 1 (60s), 2 (300s), 3 (900s)
}

// Backward-compat alias for existing references
export type LifeNote = DiaryEntry;

export interface DebtReminder {
  debt: DebtItem;
  type: 'due_soon' | 'due_today';
  message: string;
}

export interface FinancialHealthOverview {
  weeklyBudgetCentavos: number;
  budgetLeftCentavos: number;
  budgetSpentCentavos: number;
  totalSavedCentavos: number;
  savingsGoalsCount: number;
  totalDebtCentavos: number;
  activeDebtsCount: number;
  allAccountsTotalCentavos: number;
  weekRangeLabel: string;
  targetFreeDate?: string;
  targetFreeDateLabel?: string;
  activeReminders: DebtReminder[];
  dueSoonDebt?: DebtItem;
  hasStaleAccounts?: boolean;
  allAccountsLastUpdated?: string;
}

export type SpendingStyle =
  | 'I plan ahead'
  | 'I spend as I go'
  | 'I save first'
  | "I'm still figuring it out";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  theme: ThemeName;
  colorMode?: ColorMode;
  iconPackTree?: TreeIconPack;
  spendingStyle?: SpendingStyle;
  discreteMode?: boolean;
  showFinanceOnCalendar?: boolean;
  createdAt: number;
}

export interface AuthSession {
  isAuthenticated: boolean;
  user: UserProfile | null;
}

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
  spendingStyle: SpendingStyle;
  alkansyaName: string;
  firstAccount?: {
    name: string;
    type: AccountType;
    startingBalanceCentavos: number;
  };
  theme: ThemeName;
  notesPin?: string;
}

export interface LoginInput {
  email: string;
  password: string;
  keepSignedIn?: boolean;
}

export interface SignUpResult {
  user: UserProfile | null;
  requiresEmailConfirmation: boolean;
}

// =============================================================================
// Phase B — 5-UI Stitch Navigation & Life Core Types
// =============================================================================

export type PrimarySpace =
  | 'overview'
  | 'planner'
  | 'energy-cycle'
  | 'finances'
  | 'keepsakes'
  | 'library'
  | 'learning'
  | 'bucket-list';
export type PlannerSubTab = 'today' | 'calendar' | 'habits' | 'goals' | 'meals';
export type EnergyCycleSubTab = 'dashboard' | 'mood-patterns' | 'trackers';
export type FinancesSubTab = 'budget' | 'savings' | 'debt-wallet' | 'cravings';
export type KeepsakesSubTab = 'diary' | 'bookshelf' | 'achievements';

export type EnergyLevel = 'rest' | '30' | '50' | '100';
export type WeatherKind = 'Sunny' | 'Partly Cloudy' | 'Cloudy' | 'Rainy' | 'Stormy' | 'Breezy';
export type CyclePhase = 'Menstrual' | 'Follicular' | 'Ovulatory' | 'Luteal';
export type TaskPriority = 'very_high' | 'high' | 'medium' | 'low';
export type TaskStatus = 'not_started' | 'in_progress' | 'done';
export type LifeArea = 'finances' | 'career' | 'growth' | 'health' | 'relationships' | 'home';
export type UnaccomplishedDisposition = 'moved_next_week' | 'inbox' | 'archived';

export interface SleepStages {
  deepMin?: number;
  lightMin?: number;
  remMin?: number;
  awakeMin?: number;
}

export interface DailyEnergyLog {
  id: string;
  logDate: string; // YYYY-MM-DD
  sleepMinutes: number | null;
  bedtime: string | null; // HH:MM
  wakeTime: string | null; // HH:MM
  sleepScore: number | null;
  sleepStages: SleepStages | null;
  restingHr: number | null;
  stressScore: number | null;
  steps: number | null;
  energyLevel: EnergyLevel | null;
  recommendedCapacityMinutes: number | null;
  mood: DiaryMood | null;
  weather: WeatherKind | null;
  moodReflection: string;
  source: 'manual' | 'huawei_screenshot' | 'webhook' | 'huawei_api';
  updatedAt: string;
}

export type FitnessActivityKind = 'walk' | 'run' | 'hike' | 'cycle' | 'other';

/** A recorded workout (walk, run, hike, ride). GPS tracks are never stored. */
export interface FitnessActivity {
  id: string;
  externalId: string;
  activityDate: string; // YYYY-MM-DD (Asia/Manila)
  kind: FitnessActivityKind;
  startAt: string; // ISO timestamp
  durationMinutes: number;
  distanceMeters: number | null;
  steps: number | null;
  source: 'huawei_export' | 'huawei_api' | 'manual';
}

export interface FitnessSettings {
  dailyStepGoal: number;
}

export interface FitnessWeekDay {
  date: string;
  steps: number | null;
  activityCount: number;
  done: boolean;
}

export interface FitnessStreakSummary {
  goalSteps: number;
  currentStreak: number;
  bestStreak: number;
  todaySteps: number | null;
  todayDone: boolean;
  streakAtRisk: boolean;
  /** First day of the current streak run (null when there is no current streak). */
  currentStreakStartDate: string | null;
  lastActiveDate: string | null;
  last7Days: FitnessWeekDay[];
}

export interface WalkStreakMilestone {
  days: number;
  stars: number;
}

export interface FitnessDashboard {
  settings: FitnessSettings;
  streak: FitnessStreakSummary;
  recentActivities: FitnessActivity[];
  /** Next Chesty Stars milestone for the current streak (null after the last one). */
  nextMilestone: WalkStreakMilestone | null;
  /** Milestones whose Stars were just awarded by this request (for a celebration toast). */
  newRewards: WalkStreakMilestone[];
}

/** A read-only event from a connected Google Calendar feed, split per Asia/Manila day. */
export interface ExternalCalendarEvent {
  id: string;
  title: string;
  location: string | null;
  date: string; // YYYY-MM-DD
  allDay: boolean;
  /** Minutes from midnight; null when the event started on an earlier day or is all-day. */
  startMinute: number | null;
  /** Minutes from midnight; null when the event continues past this day or is all-day. */
  endMinute: number | null;
  /** Source calendar (Google Calendar API), e.g. "Holidays in the Philippines". */
  calendarName?: string | null;
  /** Source calendar colour from Google, e.g. "#0b8043". */
  color?: string | null;
  kind?: 'event' | 'birthday';
}

export interface GoogleCalendarSource {
  name: string;
  color: string | null;
}

export interface GoogleCalendarStatus {
  connected: boolean;
  calendarName: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  eventCount: number;
  /** 'api' = signed in with Google (all calendars, birthdays); 'ical' = one secret link. */
  method?: 'api' | 'ical' | null;
  /** Server has Google OAuth credentials, so "Connect with Google" is available. */
  apiConfigured?: boolean;
  /** Google signed Chestlist out (e.g. access removed); reconnect to resume syncing. */
  needsReconnect?: boolean;
  calendars?: GoogleCalendarSource[];
}

export interface CycleSettings {
  trackingEnabled: boolean;
  avgCycleLength: number;
  avgPeriodLength: number;
  consentAcceptedAt: string | null;
}

export interface CycleLog {
  id: string;
  periodStartDate: string;
  periodEndDate: string | null;
  notes?: string;
  /** Where the period came from (ADR-047); manual entries are never overwritten by Huawei. */
  source?: 'manual' | 'huawei_api';
  createdAt: string;
}

export interface HuaweiSleepProposal {
  sleepMinutes: number;
  bedtime: string | null;
  wakeTime: string | null;
  sleepScore: number | null;
  sleepStages: SleepStages | null;
  confidence: number;
  summary: string;
}

export interface PlannerProject {
  id: string;
  title: string;
  lifeArea: LifeArea;
  color: string;
  targetDate: string | null;
  status: 'active' | 'completed' | 'archived';
  sortOrder: number;
  createdAt: string;
  /** The goal this project serves (ADR-063); null when it stands alone. */
  goalId?: string | null;
}

/** One line read off a grocery receipt (ADR-063). Prices are whole centavos. */
export interface ReceiptLine {
  name: string;
  priceCentavos: number;
}

/** What the receipt reader found; she checks and edits it before anything is logged. */
export interface ReceiptScan {
  store: string | null;
  date: string | null; // YYYY-MM-DD when printed, else null
  items: ReceiptLine[];
  totalCentavos: number | null;
}

export interface PlannerTask {
  id: string;
  projectId: string | null;
  title: string;
  category: string;
  priority: TaskPriority;
  status: TaskStatus;
  wasStartedBefore: boolean;
  isTopThree: boolean;
  scheduledDate: string | null; // YYYY-MM-DD or null = Inbox
  dueDate: string | null;
  estimatedMinutes: number | null;
  completedAt: string | null;
  deferredFromWeek: string | null;
  sortOrder: number;
  createdAt: string;
}

export interface DailyPlan {
  id: string;
  planDate: string;
  affirmation: string;
  hydrationTarget: number;
  hydrationCups: number;
  dailyNotes: string;
  eodWin: string;
  eodGratitude: string;
  eodTomorrowPlan: string;
  topFocus: string;
  updatedAt: string;
}

export interface TimeBlock {
  id: string;
  planDate: string;
  taskId: string | null;
  title: string;
  lifeArea: LifeArea | null;
  /** Shared activity category name (ADR-048). */
  category?: string | null;
  priority: TaskPriority;
  startMinute: number;
  endMinute: number;
  color: string;
  source: 'manual' | 'ics_import' | 'ai_plan';
  externalIcsUid?: string | null;
  isCompleted: boolean;
}

export interface UnaccomplishedSnapshotItem {
  taskId: string;
  title: string;
  priority: TaskPriority;
  scheduledDate?: string | null;
  dueDate?: string | null;
  disposition: UnaccomplishedDisposition;
}

export interface WeeklyReview {
  id: string;
  weekStart: string;
  resetDate: string;
  status: 'open' | 'completed';
  tasksCompletedCount: number;
  tasksUnaccomplishedCount: number;
  unaccomplishedItems: UnaccomplishedSnapshotItem[];
  habitCompletionPct: number;
  avgSleepMinutes: number | null;
  topMood: string | null;
  totalSpentCentavos: number;
  closingBalanceCentavos: number;
  nextWeekFocus: string;
  reflectionNote: string;
  completedAt: string | null;
}

export interface AiPatternReport {
  windowStart: string;
  windowEnd: string;
  daysTracked: number;
  avgSleepMinutes: number | null;
  topMood: string | null;
  topWeather: string | null;
  moodCounts: Record<string, number>;
  weatherCounts: Record<string, number>;
  summary: string;
  observations: string[];
  gentleSuggestions: string[];
  source: 'groq' | 'gemini' | 'deterministic';
  disclaimer: string;
}

// =============================================================================
// Phase C — Habits & Growing Forest, Life Compass, Goals & Word of the Year
// =============================================================================

export type HabitCadence = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type CompassDimension =
  | 'current_reality'
  | 'ideal_vision'
  | 'non_negotiable'
  | 'challenge'
  | 'opportunity';
export type GoalStatus = 'not_started' | 'in_progress' | 'achieved';

export interface HabitRecord {
  id: string;
  title: string;
  cadence: HabitCadence;
  weeklyGoalCount: number;
  /** Daily habits only: due weekdays, 0 = Sunday … 6 = Saturday; null = every day (ADR-041). */
  daysOfWeek: number[] | null;
  lifeArea: LifeArea;
  /** Shared activity category name (ADR-048). */
  category?: string | null;
  icon: string;
  color: string;
  isArchived: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface HabitLogRecord {
  id: string;
  habitId: string;
  logDate: string; // YYYY-MM-DD
  completed: boolean;
  durationMinutes: number | null;
  note: string;
  createdAt: string;
}

export interface MonthlyLearningRecord {
  id: string;
  year: number;
  month: number;
  learnings: string[];
  habitReflection: string;
  moodReflection: string;
  reminders: string[];
  updatedAt: string;
}

export interface LifeCompassItem {
  id: string;
  lifeArea: LifeArea;
  dimension: CompassDimension;
  title: string;
  description: string;
  icon: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface LifeSubgoal {
  id: string;
  goalId: string;
  title: string;
  completed: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface LifeGoal {
  id: string;
  title: string;
  lifeArea: LifeArea;
  year: number;
  month: number | null;
  status: GoalStatus;
  targetDate: string | null;
  createdAt: string;
  subgoals: LifeSubgoal[];
}

export interface VisionBoardYear {
  id: string;
  year: number;
  wordOfYear: string;
  yearlyFocus: string;
  bigVision: string[];
  nonNegotiables: string[];
  gratitudeIntentions: string[];
  /** Short-lived private link to the uploaded vision board photo (ADR-051); null when none. */
  boardPhotoUrl?: string | null;
  updatedAt: string;
}

// =============================================================================
// Phase D — Focus Timer, Warm Dark Mode, .ics Calendar Import & Android Sync
// =============================================================================

export type ColorMode = 'light' | 'dark';
export type TreeIconPack = 'botanical' | 'sakura' | 'pine';

/** Focus timer labels (ADR-031): what the time was for. */
export type FocusCategory = 'studies' | 'work' | 'learning';

export interface FocusSessionRecord {
  id: string;
  sessionDate: string; // YYYY-MM-DD
  timeBlockId: string | null;
  taskId: string | null;
  label: string;
  /** null for sessions logged before labels existed. */
  category?: FocusCategory | null;
  durationSeconds: number;
  startedAt: string;
  endedAt: string;
}

export interface PlannedVsActualReport {
  date: string;
  plannedMinutes: number;
  actualMinutes: number;
  sessionsCount: number;
  completedBlocksCount: number;
  totalBlocksCount: number;
  ratioPct: number;
  tone: 'steady' | 'gentle' | 'open';
  summary: string;
}

export interface IcsPreviewEvent {
  externalIcsUid: string;
  planDate: string; // YYYY-MM-DD
  title: string;
  startMinute: number;
  endMinute: number;
  isRecurring: boolean;
}

export interface HealthSyncStatus {
  configured: boolean;
  tokenPrefix: string | null;
  lastSyncedAt: string | null;
  webhookPath: string;
}

// =============================================================================
// Phase E — Keepsakes -> Unlocked Monthly Photo Bookshelf (ADR-017, R-47)
// =============================================================================

export type BookSpinePattern = 'linen' | 'stripes' | 'dots' | 'ribbon';
export type MemoryFrameStyle = 'instant_print' | 'postage_stamp' | 'clean_minimal';

export interface MemoryPhotoRecord {
  id: string;
  dayId: string;
  storageKey: string;
  thumbKey: string;
  imageUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
  byteSize: number;
  sortOrder: number;
  createdAt: string;
}

export interface MemoryDayRecord {
  id: string;
  bookId: string;
  memoryDate: string; // YYYY-MM-DD
  accentColor: string;
  stickerKey: string;
  frameStyle: MemoryFrameStyle;
  caption: string;
  isFavorite: boolean;
  photos: MemoryPhotoRecord[];
  updatedAt: string;
}

export interface MemoryBookRecord {
  id: string;
  year: number;
  month: number;
  title: string;
  spineColor: string;
  spinePattern: BookSpinePattern;
  favoriteQuote: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryBookSummary {
  id: string | null;
  year: number;
  month: number;
  title: string;
  spineColor: string;
  spinePattern: BookSpinePattern;
  favoriteQuote: string;
  dayCount: number;
  photoCount: number;
  favoriteCount: number;
  coverThumbUrl: string | null;
  hasCustomMeta: boolean;
}

export interface MonthlyBookDetailPayload {
  book: MemoryBookRecord;
  days: MemoryDayRecord[];
}

// =============================================================================
// Phase F — Direct Huawei Health Kit OAuth & Chesty Companion (R-32..R-34)
// =============================================================================

export type HuaweiConnectionStatus = 'connected' | 'reconnect_required' | 'disconnected';

export interface HuaweiIntegrationStatus {
  oauthConfigured: boolean;
  status: HuaweiConnectionStatus;
  scopes: string[];
  lastSyncedAt: string | null;
  redirectUri: string;
}

export type ChestyClosetSlot = 'hat' | 'accessory' | 'aura';
export type RewardEventKind =
  | 'daily_checkin'
  | 'habit_bloom'
  | 'sunday_reset'
  | 'savings_deposit'
  | 'closet_unlock'
  | 'walk_streak'
  | 'bonus';

export interface ChestyStageInfo {
  stage: 1 | 2 | 3 | 4 | 5;
  name: string;
  minLifetimeStars: number;
  nextStageStars: number | null;
  caption: string;
}

export interface ChestyClosetItem {
  id: string;
  slot: ChestyClosetSlot;
  label: string;
  description: string;
  costStars: number;
}

export interface RewardEventRecord {
  id: string;
  kind: RewardEventKind;
  deltaStars: number;
  label: string;
  dedupeKey: string | null;
  createdAt: string;
}

export interface CompanionProfile {
  name: string;
  currentStreak: number;
  bestStreak: number;
  lastCheckinDate: string | null;
  equippedHat: string | null;
  equippedAccessory: string | null;
  equippedAura: string | null;
}

export interface CompanionDashboardPayload {
  todayStr: string;
  companion: CompanionProfile;
  checkedInToday: boolean;
  starsBalance: number;
  lifetimeStars: number;
  stageInfo: ChestyStageInfo;
  progressToNextPct: number;
  starsNeededForNext: number;
  unlockedItemIds: string[];
  catalog: ChestyClosetItem[];
  recentEvents: RewardEventRecord[];
}







// =============================================================================
// Daily check-ins (morning + night) — Trackers & Wrapped (ADR-030)
// =============================================================================

export type EmotionKey =
  | 'excited'
  | 'happy'
  | 'sad'
  | 'stressed'
  | 'nervous'
  | 'annoyed'
  | 'bored'
  | 'tired'
  | 'productive'
  | 'unwell'
  | 'normal';

export interface CheckinPriority {
  text: string;
  done: boolean;
}

export interface CheckinSong {
  title: string;
  artist: string;
}

export interface DailyCheckin {
  logDate: string; // YYYY-MM-DD (Asia/Manila)
  // Morning
  sleepQuality: number | null; // 1–5
  energy: number | null; // 1–5
  priorities: CheckinPriority[]; // up to 3
  // Night
  emotions: EmotionKey[]; // moods ticked (0–3)
  criedCount: number | null; // null = not answered, 0 = didn't cry
  positive: string;
  song: CheckinSong | null;
  waterGlasses: number | null;
  screenTimeMinutes: number | null;
  habits: { studied: boolean | null; prayed: boolean | null; read: boolean | null };
  bookTitle: string;
  moments: { friends: boolean | null; newPlace: boolean | null; fastFood: boolean | null };
  morningDoneAt: string | null;
  nightDoneAt: string | null;
  updatedAt: string | null;
}

/** Values Chestlist already knows for a day (from Huawei Health), shown beside the check-in. */
export interface CheckinAutoValues {
  sleepMinutes: number | null;
  deepSleepMinutes: number | null;
  steps: number | null;
  /** Cups from the Planner's Hydration Tracker (shared with the check-in's water). */
  hydrationCups: number | null;
}

export interface CheckinDayPayload {
  checkin: DailyCheckin;
  auto: CheckinAutoValues;
  /** Chesty's daily check-in streak (shared with the companion). */
  streak: { current: number; best: number };
  /** Stars just awarded by this save (night check-in), else 0. */
  starsAwarded?: number;
  /** Most recent book title from an earlier day, to pre-fill "Currently reading". */
  lastBookTitle?: string;
  /** No connection: this is the copy kept on the device (ADR-037). */
  offline?: boolean;
  /** This save waits on the device and syncs when back online. */
  queued?: boolean;
}

/** One compact day for the year grids: no free text. */
export interface CheckinGridDay {
  logDate: string;
  sleepQuality: number | null;
  energy: number | null;
  emotions: EmotionKey[];
  criedCount: number | null;
  waterGlasses: number | null;
  screenTimeMinutes: number | null;
  habits: DailyCheckin['habits'];
  moments: DailyCheckin['moments'];
  prioritiesTotal: number;
  prioritiesDone: number;
  sleepMinutes: number | null;
  steps: number | null;
  /** Planner habits ticked that day (habit ids). */
  habitsDone: string[];
  /** Focus timer minutes by label that day. */
  focus: { studies: number; work: number; learning: number };
}

export interface CheckinYearPayload {
  year: number;
  days: CheckinGridDay[];
  /** Planner daily habits, for one year grid each. */
  habits: { id: string; title: string; color: string }[];
}

// =============================================================================
// Achievements + Cravings vs actual buys (ADR-031)
// =============================================================================

export type AchievementKind = 'certificate' | 'course' | 'milestone' | 'award' | 'other';

export interface Achievement {
  id: string;
  title: string;
  kind: AchievementKind;
  achievedOn: string; // YYYY-MM-DD
  proofUrl: string | null;
  /** Private, short-lived link to her proof photo, if she added one (ADR-063). */
  proofPhotoUrl?: string | null;
  note: string;
  createdAt: string;
}

export type CravingStatus = 'waiting' | 'bought' | 'resisted';

export interface Craving {
  id: string;
  item: string;
  price: number;
  wantedOn: string; // YYYY-MM-DD
  status: CravingStatus;
  decidedOn: string | null;
  createdAt: string;
}

export interface CravingTotals {
  year: number;
  boughtCount: number;
  boughtTotal: number;
  resistedCount: number;
  resistedTotal: number;
  waitingCount: number;
}

// Letter to future me (ADR-032)
export interface FutureLetterStatus {
  year: number;
  written: boolean;
  writtenOn: string | null;
  opensOn: string; // YYYY-MM-DD (December 1 of the year)
  isOpen: boolean;
  /** Only present once the letter is open (on/after opensOn). */
  body: string | null;
  wordCount: number | null;
}

// =============================================================================
// Planner routines (ADR-056)
// =============================================================================

export interface RoutineItem {
  id: string;
  title: string;
  sortOrder: number;
  /** Ticked on the date the list was loaded for. */
  done: boolean;
}

export interface Routine {
  id: string;
  name: string;
  /** Icon key: 'sun' | 'moon' | 'star' | 'heart' | 'book' | 'drop'. */
  icon: string;
  sortOrder: number;
  items: RoutineItem[];
}


// Meals (ADR-063): planned meals per day and slot, plus a grocery list.
export type MealSlot = 'breakfast' | 'lunch' | 'merienda' | 'dinner' | 'midnight_snack';

export interface PlannedMeal {
  id: string;
  date: string; // YYYY-MM-DD
  slot: MealSlot;
  title: string;
}

export interface GroceryItem {
  id: string;
  name: string;
  priceCentavos: number;
  bought: boolean;
  sortOrder: number;
}

export interface MealWeekPayload {
  weekStart: string;
  meals: PlannedMeal[];
  groceries: GroceryItem[];
}
