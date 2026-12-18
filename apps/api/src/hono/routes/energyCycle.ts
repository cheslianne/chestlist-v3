import crypto from 'node:crypto';
import { Hono, type MiddlewareHandler } from 'hono';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import type { ServerConfig } from '../../config.ts';
import {
  generateJsonWithFallbackProvider,
  isFallbackLlmConfigured,
} from '../../services/llmFallback.ts';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import type { LifeStore } from '../../services/lifeStore.ts';
import type { PhaseFStore } from '../../services/phaseFStore.ts';
import type { CheckinStore } from '../../services/checkinStore.ts';
import { createHonoAuthMiddleware, readJsonBodySafe, type HonoAuthEnv } from '../middleware.ts';
import { checkinMoodLabelsByDate } from '@chestlist/domain/checkins';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import {
  buildCycleCalendarMap,
  clampCycleLength,
  clampPeriodLength,
  computeCycleStatus,
  CYCLE_NON_MEDICAL_DISCLAIMER,
} from '@chestlist/domain/cycle';
import {
  buildDeterministicDayPlan,
  CANONICAL_MOODS,
  classifySleepQuality,
  computeDailyFocusCapacityMinutes,
  computePersonalPatternStats,
  formatSleepDuration,
  type DayPlanProposal,
} from '@chestlist/domain/energy';
import {
  clampDailyStepGoal,
  computeFitnessStreak,
  dueWalkStreakRewards,
  nextWalkStreakMilestone,
  FITNESS_HISTORY_DAYS,
  MAX_DAILY_STEP_GOAL,
  MIN_DAILY_STEP_GOAL,
} from '@chestlist/domain/fitness';
import { parseHuaweiImport } from '@chestlist/domain/huawei';
import type {
  AiPatternReport,
  CycleSettings,
  FitnessDashboard,
  HuaweiSleepProposal,
} from '@chestlist/domain/types';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_SCREENSHOT_BYTES = 3 * 1024 * 1024; // 3 MB strict cap (SECURITY.md §8)

function getOptionalThinkingConfig(model: string) {
  return /^gemini-[34]/i.test(model) ? { thinkingLevel: ThinkingLevel.MINIMAL } : undefined;
}

const RECENT_ACTIVITIES_LIMIT = 5;

/**
 * Fitness streak is always measured against the real Manila "today" (not the date being viewed),
 * so browsing an older day never changes the 🔥 count.
 */
export type WalkStreakRewardStore = Pick<PhaseFStore, 'appendRewardEvent'>;

export async function buildFitnessDashboard(
  store: LifeStore,
  userId: string,
  today: string = getManilaDateString(),
  rewardStore?: WalkStreakRewardStore
): Promise<FitnessDashboard> {
  const fromDate = addCalendarDays(today, -(FITNESS_HISTORY_DAYS - 1));
  const [settings, stepDays, activities] = await Promise.all([
    store.getFitnessSettings(userId),
    store.listStepHistory(userId, fromDate, today),
    store.listFitnessActivities(userId, fromDate, today),
  ]);
  const streak = computeFitnessStreak({
    today,
    goalSteps: settings.dailyStepGoal,
    days: stepDays,
    activityDates: activities.map((a) => a.activityDate),
  });

  // Chesty Stars for streak milestones. Idempotent: the ledger's dedupe key (milestone + run
  // start date) means each milestone pays once per streak run, however often this runs.
  const newRewards: FitnessDashboard['newRewards'] = [];
  if (rewardStore) {
    for (const due of dueWalkStreakRewards(streak)) {
      try {
        const { inserted } = await rewardStore.appendRewardEvent(userId, {
          kind: 'walk_streak',
          deltaStars: due.stars,
          label: due.label,
          dedupeKey: due.dedupeKey,
        });
        if (inserted) newRewards.push({ days: due.days, stars: due.stars });
      } catch {
        // Rewards are a bonus; never let them break the fitness section.
      }
    }
  }

  return {
    settings,
    streak,
    recentActivities: activities.slice(0, RECENT_ACTIVITIES_LIMIT),
    nextMilestone: nextWalkStreakMilestone(streak.currentStreak),
    newRewards,
  };
}

const fitnessSettingsSchema = z.object({
  dailyStepGoal: z.number().int().min(MIN_DAILY_STEP_GOAL).max(MAX_DAILY_STEP_GOAL),
});

const DEFAULT_CYCLE_SETTINGS: CycleSettings = {
  trackingEnabled: false,
  avgCycleLength: 28,
  avgPeriodLength: 5,
  consentAcceptedAt: null,
};

export type HuaweiScreenshotExtractor = (
  imageBuffer: Buffer,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp'
) => Promise<HuaweiSleepProposal | null>;

/**
 * Verifies real image format by magic bytes (never trusts client MIME strings alone).
 * Supports JPEG, PNG, and WebP only.
 */
export function detectVerifiedImageMime(
  buf: Buffer
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF .... WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

const dailyEnergySchema = z.object({
  sleepMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  bedtime: z.string().regex(TIME_RE).nullable().optional(),
  wakeTime: z.string().regex(TIME_RE).nullable().optional(),
  sleepScore: z.number().int().min(0).max(100).nullable().optional(),
  sleepStages: z
    .object({
      deepMin: z.number().int().min(0).max(1440).optional(),
      lightMin: z.number().int().min(0).max(1440).optional(),
      remMin: z.number().int().min(0).max(1440).optional(),
      awakeMin: z.number().int().min(0).max(1440).optional(),
    })
    .nullable()
    .optional(),
  restingHr: z.number().int().min(30).max(220).nullable().optional(),
  stressScore: z.number().int().min(0).max(100).nullable().optional(),
  steps: z.number().int().min(0).max(200000).nullable().optional(),
  energyLevel: z.enum(['rest', '30', '50', '100']).nullable().optional(),
  mood: z.enum(CANONICAL_MOODS).nullable().optional(),
  weather: z
    .enum(['Sunny', 'Partly Cloudy', 'Cloudy', 'Rainy', 'Stormy', 'Breezy'])
    .nullable()
    .optional(),
  moodReflection: z.string().max(600).optional(),
  source: z.enum(['manual', 'huawei_screenshot', 'webhook', 'huawei_api']).optional(),
});

const cycleSettingsSchema = z.object({
  trackingEnabled: z.boolean(),
  avgCycleLength: z.number().int().min(20).max(45).optional(),
  avgPeriodLength: z.number().int().min(2).max(10).optional(),
  consentAccepted: z.boolean().optional(),
});

const cycleLogSchema = z
  .object({
    periodStartDate: z.string().regex(DATE_RE),
    periodEndDate: z.string().regex(DATE_RE).nullable().optional(),
    notes: z.string().max(500).optional(),
  })
  .refine((data) => !data.periodEndDate || data.periodEndDate >= data.periodStartDate, {
    message: 'Period end date must be on or after the start date.',
  });

const screenshotBodySchema = z.object({
  imageBase64: z.string().min(16).max(5_200_000),
});

const dayPlanBodySchema = z.object({
  date: z.string().regex(DATE_RE).optional(),
  discreteMode: z.boolean().optional().default(false),
});

const patternsBodySchema = z.object({
  days: z.number().int().min(14).max(60).optional().default(30),
  endDate: z.string().regex(DATE_RE).optional(),
});

const SLEEP_SCREENSHOT_PROMPT =
  'Extract sleep metrics from this Huawei Health sleep screenshot. Return JSON only. If this image is not a sleep summary or sleep hours cannot be read, set readable to false.';
const SLEEP_SCREENSHOT_INSTRUCTION =
  'You read a Huawei Health mobile sleep screen screenshot for a personal wellness planner. Extract total sleep in minutes, bedtime (HH:MM 24h or null), wakeTime (HH:MM 24h or null), sleepScore (0-100 or null), sleep stage minutes if visible (deepMin, lightMin, remMin, awakeMin), confidence (0..1), and a short 1-sentence friendly summary. Never provide medical advice.';

/** Cleans one AI reading of a Huawei sleep screenshot; null when it isn't a readable sleep summary. */
export function normalizeSleepExtraction(
  parsed: Record<string, unknown>
): HuaweiSleepProposal | null {
  if (!parsed.readable || typeof parsed.sleepMinutes !== 'number' || parsed.sleepMinutes <= 0) {
    return null;
  }

  const sleepMinutes = Math.max(15, Math.min(1440, Math.round(parsed.sleepMinutes)));
  const bedtime =
    typeof parsed.bedtime === 'string' && TIME_RE.test(parsed.bedtime.trim())
      ? parsed.bedtime.trim()
      : null;
  const wakeTime =
    typeof parsed.wakeTime === 'string' && TIME_RE.test(parsed.wakeTime.trim())
      ? parsed.wakeTime.trim()
      : null;
  const sleepScore =
    typeof parsed.sleepScore === 'number' && Number.isFinite(parsed.sleepScore)
      ? Math.max(0, Math.min(100, Math.round(parsed.sleepScore)))
      : null;

  const stages = {
    deepMin:
      typeof parsed.deepMin === 'number' && parsed.deepMin >= 0
        ? Math.round(parsed.deepMin)
        : undefined,
    lightMin:
      typeof parsed.lightMin === 'number' && parsed.lightMin >= 0
        ? Math.round(parsed.lightMin)
        : undefined,
    remMin:
      typeof parsed.remMin === 'number' && parsed.remMin >= 0
        ? Math.round(parsed.remMin)
        : undefined,
    awakeMin:
      typeof parsed.awakeMin === 'number' && parsed.awakeMin >= 0
        ? Math.round(parsed.awakeMin)
        : undefined,
  };
  const hasStages = Object.values(stages).some((v) => typeof v === 'number');

  return {
    sleepMinutes,
    bedtime,
    wakeTime,
    sleepScore,
    sleepStages: hasStages ? stages : null,
    confidence:
      typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0.85,
    summary:
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 180)
        : `Detected ${formatSleepDuration(sleepMinutes)} of sleep from your Huawei Health screenshot.`,
  };
}

function createDefaultHuaweiExtractor(config: ServerConfig): HuaweiScreenshotExtractor {
  let client: GoogleGenAI | null = null;
  const getClient = () => {
    if (!config.geminiApiKey) return null;
    if (!client) {
      client = new GoogleGenAI({ apiKey: config.geminiApiKey });
    }
    return client;
  };

  return async (imageBuffer, mimeType) => {
    // 1. Groq vision first (Zero Data Retention); read in memory, never stored (ADR-036).
    if (isFallbackLlmConfigured(config.groqLlm) && config.groqVisionModel) {
      const groq = await generateJsonWithFallbackProvider(
        { ...config.groqLlm, models: [config.groqVisionModel] },
        {
          system: `${SLEEP_SCREENSHOT_INSTRUCTION}
Keys: "readable" (boolean), "sleepMinutes" (integer), "bedtime" (HH:MM or null), "wakeTime" (HH:MM or null), "sleepScore" (integer or null), "deepMin", "lightMin", "remMin", "awakeMin" (integers or null), "confidence" (0..1), "summary" (string).`,
          user: SLEEP_SCREENSHOT_PROMPT,
          imageDataUrl: `data:${mimeType};base64,${imageBuffer.toString('base64')}`,
          temperature: 0.1,
          maxTokens: 500,
          timeoutMs: 15000,
        }
      );
      if (groq) {
        // A clear "not a sleep screen" answer is final; Gemini would not read it either.
        return normalizeSleepExtraction(groq.json);
      }
    }

    // 2. Gemini as the backup.
    const ai = getClient();
    if (!ai) {
      const err = new Error('GEMINI_API_KEY is not configured for screenshot reading.');
      err.name = 'MissingApiKeyError';
      throw err;
    }

    const modelsToTry = Array.from(
      new Set([config.geminiPrimaryModel, config.geminiSecondaryModel])
    );

    let lastError: unknown = null;
    for (const model of modelsToTry) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const thinkingConfig = getOptionalThinkingConfig(model);
        const response = await ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: SLEEP_SCREENSHOT_PROMPT,
                },
                {
                  inlineData: {
                    mimeType,
                    data: imageBuffer.toString('base64'),
                  },
                },
              ],
            },
          ],
          config: {
            abortSignal: controller.signal,
            systemInstruction: SLEEP_SCREENSHOT_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                readable: { type: Type.BOOLEAN },
                sleepMinutes: { type: Type.INTEGER },
                bedtime: { type: Type.STRING, nullable: true },
                wakeTime: { type: Type.STRING, nullable: true },
                sleepScore: { type: Type.INTEGER, nullable: true },
                deepMin: { type: Type.INTEGER, nullable: true },
                lightMin: { type: Type.INTEGER, nullable: true },
                remMin: { type: Type.INTEGER, nullable: true },
                awakeMin: { type: Type.INTEGER, nullable: true },
                confidence: { type: Type.NUMBER },
                summary: { type: Type.STRING },
              },
              required: ['readable', 'sleepMinutes', 'confidence', 'summary'],
            },
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        });

        const parsed = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
        return normalizeSleepExtraction(parsed);
      } catch (err) {
        lastError = err;
      } finally {
        clearTimeout(timeout);
      }
    }

    throw lastError instanceof Error ? lastError : new Error('Could not read Huawei screenshot.');
  };
}

export function createHonoEnergyCycleRouter(options: {
  config: ServerConfig;
  store: LifeStore;
  verifyToken: TokenVerifier;
  aiLimiter: MiddlewareHandler;
  /** Per-account daily AI limit (ADR-059); runs after auth on routes that call the model. */
  aiQuota?: MiddlewareHandler;
  huaweiScreenshotExtractor?: HuaweiScreenshotExtractor;
  /** Chesty Stars ledger for walking-streak milestones (optional). */
  rewardStore?: WalkStreakRewardStore;
  /** Night check-in moods feed Mood & Patterns (ADR-034). */
  checkinStore?: CheckinStore;
}) {
  const { config, store, verifyToken, aiLimiter, rewardStore, checkinStore } = options;
  const aiQuota: MiddlewareHandler = options.aiQuota ?? (async (_c, next) => next());
  const auth = createHonoAuthMiddleware(verifyToken);
  const checkinMoods = async (userId: string, from: string, to: string) =>
    checkinStore
      ? checkinMoodLabelsByDate(await checkinStore.listCheckins(userId, from, to).catch(() => []))
      : {};
  const extractHuaweiScreenshot =
    options.huaweiScreenshotExtractor ?? createDefaultHuaweiExtractor(config);

  const router = new Hono<HonoAuthEnv>();

  // 1. Unified Energy & Cycle Dashboard
  router.get('/dashboard', auth, async (c) => {
    try {
      const userId = c.get('auth').userId;
      const rawDate = (c.req.query('date') ?? '').trim();
      const date = DATE_RE.test(rawDate) ? rawDate : getManilaDateString();
      const [yearStr, monthStr] = date.split('-');
      const fromDate = addCalendarDays(date, -29);

      const [
        dailyLog,
        recentLogs,
        cycleSettings,
        cycleLogs,
        latestDayPlan,
        latestPatternReport,
        fitness,
        moodsByDate,
      ] = await Promise.all([
        store.getDailyEnergyLog(userId, date),
        store.listDailyEnergyLogs(userId, fromDate, date),
        store.getCycleSettings(userId),
        store.listCycleLogs(userId),
        store.getLatestAiEnergyInsight(userId, 'day_plan'),
        store.getLatestAiEnergyInsight(userId, 'pattern_report'),
        // Optional section: a fitness failure (e.g. migration not applied yet) must never
        // take down the rest of Energy & Cycle.
        buildFitnessDashboard(store, userId, undefined, rewardStore).catch(() => null),
        checkinMoods(userId, fromDate, date),
      ]);

      const cycleStatus = computeCycleStatus(date, cycleSettings, cycleLogs);
      const cycleCalendar = buildCycleCalendarMap(
        Number(yearStr),
        Number(monthStr),
        cycleSettings,
        cycleLogs
      );
      const sleepQuality = classifySleepQuality(dailyLog?.sleepMinutes);
      const recommendedCapacityMinutes = computeDailyFocusCapacityMinutes({
        energyLevel: dailyLog?.energyLevel,
        sleepMinutes: dailyLog?.sleepMinutes,
        cyclePhase: cycleStatus.phase,
      });
      const patternStats = computePersonalPatternStats(recentLogs, moodsByDate);

      return c.json(
        {
          data: {
            date,
            dailyLog,
            sleepQuality,
            recommendedCapacityMinutes,
            cycleSettings,
            cycleStatus,
            cycleLogs,
            cycleCalendar,
            recentLogs,
            patternStats,
            todayCheckinMoods: moodsByDate[date] ?? [],
            moodsByDate,
            latestDayPlan: latestDayPlan?.payload ?? null,
            latestPatternReport: latestPatternReport?.payload ?? null,
            fitness,
            disclaimer: CYCLE_NON_MEDICAL_DISCLAIMER,
          },
          error: null,
        },
        200
      );
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'ENERGY_DASHBOARD_ERROR',
            message: 'Could not load Energy & Cycle right now. Please try again.',
          },
        },
        500
      );
    }
  });

  // 2. Upsert Daily Sleep, Energy, Mood & Weather Log
  router.put('/daily/:date', auth, async (c) => {
    const date = String(c.req.param('date') || '');
    if (!DATE_RE.test(date)) {
      return c.json(
        {
          data: null,
          error: { code: 'INVALID_DATE', message: 'Please use a valid YYYY-MM-DD date.' },
        },
        400
      );
    }

    const rawBody = await readJsonBodySafe(c);
    const parsed = dailyEnergySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          data: null,
          error: {
            code: 'INVALID_INPUT',
            message: 'Please check your sleep, energy, or mood values and try again.',
          },
        },
        400
      );
    }

    try {
      const userId = c.get('auth').userId;
      const [existing, cycleSettings, cycleLogs] = await Promise.all([
        store.getDailyEnergyLog(userId, date),
        store.getCycleSettings(userId),
        store.listCycleLogs(userId),
      ]);
      const cycleStatus = computeCycleStatus(date, cycleSettings, cycleLogs);

      const nextEnergy =
        parsed.data.energyLevel !== undefined
          ? parsed.data.energyLevel
          : (existing?.energyLevel ?? null);
      const nextSleep =
        parsed.data.sleepMinutes !== undefined
          ? parsed.data.sleepMinutes
          : (existing?.sleepMinutes ?? null);

      const recommendedCapacityMinutes = computeDailyFocusCapacityMinutes({
        energyLevel: nextEnergy,
        sleepMinutes: nextSleep,
        cyclePhase: cycleStatus.phase,
      });

      const saved = await store.upsertDailyEnergyLog(userId, date, {
        ...parsed.data,
        recommendedCapacityMinutes,
      });

      return c.json(
        {
          data: {
            dailyLog: saved,
            sleepQuality: classifySleepQuality(saved.sleepMinutes),
            recommendedCapacityMinutes,
          },
          error: null,
        },
        200
      );
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'ENERGY_SAVE_ERROR',
            message: 'Could not save your Energy & Cycle check-in.',
          },
        },
        500
      );
    }
  });

  // 3. Cycle Settings (Opt-in RA 10173 SPI)
  router.get('/cycle/settings', auth, async (c) => {
    try {
      const settings = await store.getCycleSettings(c.get('auth').userId);
      return c.json(
        {
          data: { settings, disclaimer: CYCLE_NON_MEDICAL_DISCLAIMER },
          error: null,
        },
        200
      );
    } catch {
      return c.json(
        {
          data: null,
          error: { code: 'CYCLE_SETTINGS_ERROR', message: 'Could not load cycle settings.' },
        },
        500
      );
    }
  });

  router.put('/cycle/settings', auth, async (c) => {
    const rawBody = await readJsonBodySafe(c);
    const parsed = cycleSettingsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          data: null,
          error: {
            code: 'INVALID_CYCLE_SETTINGS',
            message: 'Cycle length must be 20–45 days and period length 2–10 days.',
          },
        },
        400
      );
    }

    try {
      const userId = c.get('auth').userId;
      const existing = await store.getCycleSettings(userId);
      const consentAcceptedAt = parsed.data.consentAccepted
        ? existing.consentAcceptedAt || new Date().toISOString()
        : existing.consentAcceptedAt;

      if (parsed.data.trackingEnabled && !consentAcceptedAt) {
        return c.json(
          {
            data: null,
            error: {
              code: 'CONSENT_REQUIRED',
              message:
                'Please review and accept the privacy consent before turning on menstrual cycle tracking.',
            },
          },
          400
        );
      }

      const saved = await store.upsertCycleSettings(userId, {
        trackingEnabled: parsed.data.trackingEnabled,
        avgCycleLength: clampCycleLength(parsed.data.avgCycleLength ?? existing.avgCycleLength),
        avgPeriodLength: clampPeriodLength(parsed.data.avgPeriodLength ?? existing.avgPeriodLength),
        consentAcceptedAt,
      });

      const logs = await store.listCycleLogs(userId);
      const today = getManilaDateString();
      return c.json(
        {
          data: {
            settings: saved,
            cycleStatus: computeCycleStatus(today, saved, logs),
            disclaimer: CYCLE_NON_MEDICAL_DISCLAIMER,
          },
          error: null,
        },
        200
      );
    } catch {
      return c.json(
        {
          data: null,
          error: { code: 'CYCLE_SETTINGS_SAVE_ERROR', message: 'Could not save cycle settings.' },
        },
        500
      );
    }
  });

  // 4. Cycle Logs (Period start/end + AES-256-GCM encrypted notes)
  router.get('/cycle/logs', auth, async (c) => {
    try {
      const userId = c.get('auth').userId;
      const [settings, logs] = await Promise.all([
        store.getCycleSettings(userId),
        store.listCycleLogs(userId),
      ]);
      const today = getManilaDateString();
      const [yearStr, monthStr] = today.split('-');
      return c.json(
        {
          data: {
            logs,
            cycleStatus: computeCycleStatus(today, settings, logs),
            cycleCalendar: buildCycleCalendarMap(Number(yearStr), Number(monthStr), settings, logs),
          },
          error: null,
        },
        200
      );
    } catch {
      return c.json(
        {
          data: null,
          error: { code: 'CYCLE_LOGS_ERROR', message: 'Could not load cycle logs.' },
        },
        500
      );
    }
  });

  router.post('/cycle/logs', auth, async (c) => {
    const rawBody = await readJsonBodySafe(c);
    const parsed = cycleLogSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          data: null,
          error: {
            code: 'INVALID_CYCLE_LOG',
            message: parsed.error.issues[0]?.message || 'Please enter a valid period date.',
          },
        },
        400
      );
    }

    try {
      const userId = c.get('auth').userId;
      const settings = await store.getCycleSettings(userId);
      if (!settings.trackingEnabled) {
        return c.json(
          {
            data: null,
            error: {
              code: 'CYCLE_TRACKING_DISABLED',
              message: 'Turn on menstrual cycle tracking first before logging period dates.',
            },
          },
          403
        );
      }

      const log = await store.upsertCycleLog(userId, parsed.data);
      const allLogs = await store.listCycleLogs(userId);
      const today = getManilaDateString();
      return c.json(
        {
          data: {
            log,
            cycleStatus: computeCycleStatus(today, settings, allLogs),
          },
          error: null,
        },
        201
      );
    } catch {
      return c.json(
        {
          data: null,
          error: { code: 'CYCLE_LOG_SAVE_ERROR', message: 'Could not save period log.' },
        },
        500
      );
    }
  });

  router.delete('/cycle/logs/:id', auth, async (c) => {
    try {
      const deleted = await store.deleteCycleLog(
        c.get('auth').userId,
        String(c.req.param('id') || '')
      );
      if (!deleted) {
        return c.json(
          {
            data: null,
            error: { code: 'CYCLE_LOG_NOT_FOUND', message: 'Period log not found.' },
          },
          404
        );
      }
      return c.json({ data: { deleted: true }, error: null }, 200);
    } catch {
      return c.json(
        {
          data: null,
          error: { code: 'CYCLE_LOG_DELETE_ERROR', message: 'Could not remove period log.' },
        },
        500
      );
    }
  });

  // 5. Huawei Health Sleep Screenshot Import (RAM-only, magic-byte verified, never stored)
  router.post('/import-huawei-screenshot', auth, aiQuota, aiLimiter, async (c) => {
    const rawBody = await readJsonBodySafe(c);
    const parsed = screenshotBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          data: null,
          error: {
            code: 'INVALID_SCREENSHOT_PAYLOAD',
            message: 'Please choose a clear JPEG, PNG, or WebP screenshot up to 3 MB.',
          },
        },
        400
      );
    }

    const raw = parsed.data.imageBase64.trim();
    const commaIdx = raw.indexOf(',');
    const pureBase64 = raw.startsWith('data:') && commaIdx > 0 ? raw.slice(commaIdx + 1) : raw;

    let buf: Buffer;
    try {
      buf = Buffer.from(pureBase64, 'base64');
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'INVALID_BASE64',
            message: 'Could not read that image file. Please try another screenshot.',
          },
        },
        400
      );
    }

    try {
      if (buf.length < 16 || buf.length > MAX_SCREENSHOT_BYTES) {
        return c.json(
          {
            data: null,
            error: {
              code: 'SCREENSHOT_TOO_LARGE',
              message: 'Please upload a screenshot smaller than 3 MB.',
            },
          },
          413
        );
      }

      const verifiedMime = detectVerifiedImageMime(buf);
      if (!verifiedMime) {
        return c.json(
          {
            data: null,
            error: {
              code: 'INVALID_IMAGE_FORMAT',
              message: 'Only real JPEG, PNG, or WebP screenshots are accepted.',
            },
          },
          400
        );
      }

      const proposal = await extractHuaweiScreenshot(buf, verifiedMime);
      if (!proposal) {
        return c.json(
          {
            data: null,
            error: {
              code: 'UNREADABLE_SCREENSHOT',
              message:
                'We could not read sleep hours from that screenshot. Try the Huawei Health Sleep summary screen or enter your hours manually.',
            },
          },
          422
        );
      }

      return c.json(
        {
          data: {
            proposal,
            disclaimer: CYCLE_NON_MEDICAL_DISCLAIMER,
          },
          error: null,
        },
        200
      );
    } catch (err) {
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'MissingApiKeyError') {
        return c.json(
          {
            data: null,
            error: {
              code: 'AI_UNAVAILABLE',
              message:
                'Screenshot reader is not connected right now — you can enter your sleep hours directly below.',
            },
          },
          503
        );
      }
      return c.json(
        {
          data: null,
          error: {
            code: 'SCREENSHOT_EXTRACT_FAILED',
            message:
              'Could not read the screenshot right now. Please try again or enter hours manually.',
          },
        },
        502
      );
    } finally {
      // Immediately wipe image bytes from RAM; never write screenshots to disk or Storage
      buf.fill(0);
    }
  });

  // 5b. Bulk Import Official Huawei Health Export JSON (Works on ALL Android phones incl. Infinix!)
  router.post('/import-huawei-json', auth, async (c) => {
    const body = await readJsonBodySafe(c);
    const rawExport =
      body && typeof body === 'object' && 'exportData' in (body as Record<string, unknown>)
        ? (body as Record<string, unknown>).exportData
        : body;

    const { days: parsedDays, activities } = parseHuaweiImport(rawExport);
    if (parsedDays.length === 0 && activities.length === 0) {
      return c.json(
        {
          data: null,
          error: {
            code: 'NO_HUAWEI_RECORDS_FOUND',
            message:
              'We could not find steps, sleep, heart rate, stress, or workouts in that file. Choose the HUAWEI_HEALTH ZIP from your Huawei data download.',
          },
        },
        400
      );
    }

    try {
      const userId = c.get('auth').userId;
      const sortedDates = parsedDays.map((d) => d.logDate).sort();
      const [cycleSettings, cycleLogs, existingLogs] = await Promise.all([
        store.getCycleSettings(userId).catch(() => DEFAULT_CYCLE_SETTINGS),
        store.listCycleLogs(userId).catch(() => []),
        sortedDates.length > 0
          ? store.listDailyEnergyLogs(userId, sortedDates[0], sortedDates[sortedDates.length - 1])
          : Promise.resolve([]),
      ]);
      const existingByDate = new Map(existingLogs.map((log) => [log.logDate, log]));

      const importedCount = await store.upsertDailyEnergyLogsBulk(
        userId,
        parsedDays.map((day) => {
          const existing = existingByDate.get(day.logDate);
          const cycleStatus = computeCycleStatus(day.logDate, cycleSettings, cycleLogs);
          return {
            logDate: day.logDate,
            patch: {
              sleepMinutes: day.sleepMinutes ?? undefined,
              bedtime: day.bedtime ?? undefined,
              wakeTime: day.wakeTime ?? undefined,
              sleepScore: day.sleepScore ?? undefined,
              sleepStages: day.sleepStages ?? undefined,
              restingHr: day.restingHr ?? undefined,
              stressScore: day.stressScore ?? undefined,
              steps: day.steps ?? undefined,
              recommendedCapacityMinutes: computeDailyFocusCapacityMinutes({
                energyLevel: existing?.energyLevel ?? null,
                sleepMinutes: day.sleepMinutes ?? existing?.sleepMinutes ?? null,
                cyclePhase: cycleStatus.phase,
              }),
              source: 'huawei_api',
            },
          };
        })
      );

      const activitiesImported =
        activities.length > 0
          ? await store.upsertFitnessActivities(
              userId,
              activities.map((a) => ({
                externalId: a.externalId,
                activityDate: a.date,
                kind: a.kind,
                startAt: a.startAt,
                durationMinutes: a.durationMinutes,
                distanceMeters: a.distanceMeters,
                steps: a.steps,
                source: 'huawei_export',
              }))
            )
          : 0;

      return c.json(
        {
          data: {
            importedCount,
            activitiesImported,
            latestDate: sortedDates[sortedDates.length - 1] ?? null,
            earliestDate: sortedDates[0] ?? null,
            dates: [...sortedDates].reverse(),
          },
          error: null,
        },
        200
      );
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'HUAWEI_JSON_IMPORT_ERROR',
            message: 'Could not save imported Huawei Health records right now.',
          },
        },
        500
      );
    }
  });

  // 5c. Fitness Streak (ADR-027): current/best 🔥 streak + personal daily step goal
  router.get('/fitness', auth, async (c) => {
    try {
      return c.json(
        {
          data: await buildFitnessDashboard(store, c.get('auth').userId, undefined, rewardStore),
          error: null,
        },
        200
      );
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'FITNESS_LOAD_ERROR',
            message: 'Could not load your walking streak right now.',
          },
        },
        500
      );
    }
  });

  router.put('/fitness/settings', auth, async (c) => {
    const rawBody = await readJsonBodySafe(c);
    const parsed = fitnessSettingsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          data: null,
          error: {
            code: 'INVALID_STEP_GOAL',
            message: `Choose a daily step goal between ${MIN_DAILY_STEP_GOAL.toLocaleString('en-US')} and ${MAX_DAILY_STEP_GOAL.toLocaleString('en-US')}.`,
          },
        },
        400
      );
    }
    try {
      const userId = c.get('auth').userId;
      await store.upsertFitnessSettings(userId, {
        dailyStepGoal: clampDailyStepGoal(parsed.data.dailyStepGoal),
      });
      return c.json(
        { data: await buildFitnessDashboard(store, userId, undefined, rewardStore), error: null },
        200
      );
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'FITNESS_SETTINGS_ERROR',
            message: 'Could not save your step goal right now.',
          },
        },
        500
      );
    }
  });

  // 6. Gemini Energy Day Coach ("Plan my day") — deterministic math + optional Gemini refinement
  router.post('/day-plan', auth, aiQuota, aiLimiter, async (c) => {
    const rawBody = await readJsonBodySafe(c);
    const parsed = dayPlanBodySchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      return c.json(
        {
          data: null,
          error: { code: 'INVALID_REQUEST', message: 'Please pass a valid YYYY-MM-DD date.' },
        },
        400
      );
    }

    try {
      const userId = c.get('auth').userId;
      const date = parsed.data.date || getManilaDateString();

      // Resilient reads so Day Coach still works even if a user hasn't run newer optional migrations yet
      const [dailyLog, cycleSettings, cycleLogs, tasks] = await Promise.all([
        store.getDailyEnergyLog(userId, date).catch(() => null),
        store.getCycleSettings(userId).catch(() => DEFAULT_CYCLE_SETTINGS),
        store.listCycleLogs(userId).catch(() => []),
        store.listTasks(userId).catch(() => []),
      ]);

      const cycleStatus = computeCycleStatus(date, cycleSettings, cycleLogs);
      const openTasks = tasks
        .filter((t) => t.status !== 'done')
        .map((t) => ({
          id: t.id,
          title: t.title,
          priority: t.priority,
          estimatedMinutes: t.estimatedMinutes,
          isTopThree: t.isTopThree,
          dueDate: t.dueDate,
        }));

      let proposal: DayPlanProposal = buildDeterministicDayPlan({
        date,
        energyLevel: dailyLog?.energyLevel,
        sleepMinutes: dailyLog?.sleepMinutes,
        cyclePhase: cycleStatus.phase,
        cycleDay: cycleStatus.cycleDay,
        discreteMode: parsed.data.discreteMode,
        tasks: openTasks,
      });

      // Enrich the warm summary & gentle habit focus: Groq first, Gemini as the backup (ADR-036).
      const dayPlanSystem =
        'You are a warm, calm, non-medical daily pacing coach for a student/young adult. Write a concise, reassuring 1-2 sentence day summary and a 1-sentence gentle habit suggestion matched to their sleep and energy budget. Never give medical advice, never shame missed tasks. Return JSON only.';
      const dayPlanPrompt = JSON.stringify({
        date,
        energyContext: proposal.energyContext,
        recommendedCapacityMinutes: proposal.recommendedCapacityMinutes,
        suggestedTopTasks: proposal.suggestedTop3TaskIds.map(
          (id) => openTasks.find((t) => t.id === id)?.title || ''
        ),
        deferredCount: proposal.suggestedDeferrals.length,
      });
      let refined = false;
      if (isFallbackLlmConfigured(config.groqLlm)) {
        const groq = await generateJsonWithFallbackProvider(config.groqLlm, {
          system: `${dayPlanSystem}\nKeys: "summary" (string), "gentleHabitFocus" (string).`,
          user: `Personal pacing context:\n${dayPlanPrompt}`,
          temperature: 0.5,
          maxTokens: 400,
          timeoutMs: 8000,
        });
        const g = groq?.json;
        if (g && typeof g.summary === 'string' && g.summary.trim()) {
          proposal = {
            ...proposal,
            summary: g.summary.trim().slice(0, 260),
            gentleHabitFocus:
              typeof g.gentleHabitFocus === 'string' && g.gentleHabitFocus.trim()
                ? g.gentleHabitFocus.trim().slice(0, 220)
                : proposal.gentleHabitFocus,
            source: 'groq',
          };
          refined = true;
        }
      }
      if (!refined && config.geminiApiKey) {
        const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
        const modelsToTry = Array.from(
          new Set([config.geminiPrimaryModel, config.geminiSecondaryModel])
        );
        const prompt = JSON.stringify({
          date,
          energyContext: proposal.energyContext,
          recommendedCapacityMinutes: proposal.recommendedCapacityMinutes,
          suggestedTopTasks: proposal.suggestedTop3TaskIds.map(
            (id) => openTasks.find((t) => t.id === id)?.title || ''
          ),
          deferredCount: proposal.suggestedDeferrals.length,
        });

        for (const model of modelsToTry) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          try {
            const thinkingConfig = getOptionalThinkingConfig(model);
            const response = await ai.models.generateContent({
              model,
              contents: `Personal pacing context:\n${prompt}`,
              config: {
                abortSignal: controller.signal,
                systemInstruction:
                  'You are a warm, calm, non-medical daily pacing coach for a student/young adult. Write a concise, reassuring 1-2 sentence day summary and a 1-sentence gentle habit suggestion matched to their sleep and energy budget. Never give medical advice, never shame missed tasks. Return JSON only.',
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    summary: { type: Type.STRING },
                    gentleHabitFocus: { type: Type.STRING },
                  },
                  required: ['summary', 'gentleHabitFocus'],
                },
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            });

            const aiJson = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
            if (typeof aiJson.summary === 'string' && aiJson.summary.trim()) {
              proposal = {
                ...proposal,
                summary: aiJson.summary.trim().slice(0, 260),
                gentleHabitFocus:
                  typeof aiJson.gentleHabitFocus === 'string' && aiJson.gentleHabitFocus.trim()
                    ? aiJson.gentleHabitFocus.trim().slice(0, 220)
                    : proposal.gentleHabitFocus,
                source: 'gemini',
              };
              break;
            }
          } catch {
            // Try fallback model or keep deterministic plan gracefully
          } finally {
            clearTimeout(timer);
          }
        }
      }

      await store
        .saveAiEnergyInsight(userId, {
          kind: 'day_plan',
          windowStart: date,
          windowEnd: date,
          payload: proposal as unknown as Record<string, unknown>,
        })
        .catch(() => {});

      return c.json({ data: { plan: proposal }, error: null }, 200);
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'DAY_PLAN_ERROR',
            message: 'Could not prepare today’s gentle plan. Please try again.',
          },
        },
        500
      );
    }
  });

  // 7. 14–60 Day Personal Pattern Insights (Non-medical)
  router.post('/patterns', auth, aiQuota, aiLimiter, async (c) => {
    const rawBody = await readJsonBodySafe(c);
    const parsed = patternsBodySchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      return c.json(
        {
          data: null,
          error: {
            code: 'INVALID_PATTERN_WINDOW',
            message: 'Choose a pattern window between 14 and 60 days.',
          },
        },
        400
      );
    }

    try {
      const userId = c.get('auth').userId;
      const windowEnd = parsed.data.endDate || getManilaDateString();
      const windowStart = addCalendarDays(windowEnd, -(parsed.data.days - 1));

      const [logs, cycleSettings, cycleLogs, moodsByDate] = await Promise.all([
        store.listDailyEnergyLogs(userId, windowStart, windowEnd).catch(() => []),
        store.getCycleSettings(userId).catch(() => DEFAULT_CYCLE_SETTINGS),
        store.listCycleLogs(userId).catch(() => []),
        checkinMoods(userId, windowStart, windowEnd),
      ]);

      const stats = computePersonalPatternStats(logs, moodsByDate);
      let report: AiPatternReport = {
        windowStart,
        windowEnd,
        daysTracked: stats.daysTracked,
        avgSleepMinutes: stats.avgSleepMinutes,
        topMood: stats.topMood,
        topWeather: stats.topWeather,
        moodCounts: stats.moodCounts,
        weatherCounts: stats.weatherCounts,
        summary:
          stats.daysTracked >= 3
            ? `Across ${stats.daysTracked} check-in days, your rhythm looks clearest when sleep stays near 7–9 hours.`
            : 'Keep checking in for a few more days — your sleep, energy, and mood patterns will bloom here automatically.',
        observations: stats.highlights,
        gentleSuggestions: [
          'Protect lighter days (Rest or 30%) for 1 small essential so your weekly momentum stays calm.',
          'Try logging your bedtime or importing a Huawei Health sleep screenshot right after waking up.',
        ],
        source: 'deterministic',
        disclaimer: CYCLE_NON_MEDICAL_DISCLAIMER,
      };

      // Groq first, Gemini as the backup (ADR-036). Only aggregated numbers are sent.
      const summaryInput = {
        windowDays: parsed.data.days,
        daysTracked: stats.daysTracked,
        avgSleepMinutes: stats.avgSleepMinutes,
        sweetSpotSleepDays: stats.sweetSpotSleepDays,
        topMood: stats.topMood,
        topWeather: stats.topWeather,
        highEnergyDaysCount: stats.highEnergyDaysCount,
        restDaysCount: stats.restDaysCount,
        cycleTrackingEnabled: cycleSettings.trackingEnabled,
        loggedPeriodsCount: cycleSettings.trackingEnabled ? cycleLogs.length : 0,
      };
      const patternsSystem =
        'You summarize personal sleep, energy, and mood pacing patterns warmly in plain English. Never provide medical advice or diagnoses. Return JSON with summary (1-2 sentences), observations (2-3 short bullets), and gentleSuggestions (2 practical planning ideas).';
      const strings = (v: unknown, max: number) =>
        Array.isArray(v)
          ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, max)
          : null;
      let refined = false;
      if (logs.length >= 2 && isFallbackLlmConfigured(config.groqLlm)) {
        const groq = await generateJsonWithFallbackProvider(config.groqLlm, {
          system: `${patternsSystem}\nKeys: "summary" (string), "observations" (array of strings), "gentleSuggestions" (array of strings).`,
          user: `Aggregated wellness rhythm summary:\n${JSON.stringify(summaryInput)}`,
          temperature: 0.5,
          maxTokens: 600,
          timeoutMs: 9000,
        });
        const g = groq?.json;
        if (g && typeof g.summary === 'string' && g.summary.trim()) {
          report = {
            ...report,
            summary: g.summary.trim().slice(0, 260),
            observations: strings(g.observations, 4) ?? report.observations,
            gentleSuggestions: strings(g.gentleSuggestions, 3) ?? report.gentleSuggestions,
            source: 'groq',
          };
          refined = true;
        }
      }
      if (!refined && config.geminiApiKey && logs.length >= 2) {
        const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
        const modelsToTry = Array.from(
          new Set([config.geminiPrimaryModel, config.geminiSecondaryModel])
        );

        for (const model of modelsToTry) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 9000);
          try {
            const thinkingConfig = getOptionalThinkingConfig(model);
            const response = await ai.models.generateContent({
              model,
              contents: `Aggregated wellness rhythm summary:\n${JSON.stringify(summaryInput)}`,
              config: {
                abortSignal: controller.signal,
                systemInstruction:
                  'You summarize personal sleep, energy, and mood pacing patterns warmly in plain English. Never provide medical advice or diagnoses. Return JSON with summary (1-2 sentences), observations (2-3 short bullets), and gentleSuggestions (2 practical planning ideas).',
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    summary: { type: Type.STRING },
                    observations: { type: Type.ARRAY, items: { type: Type.STRING } },
                    gentleSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['summary', 'observations', 'gentleSuggestions'],
                },
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            });

            const aiJson = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
            if (typeof aiJson.summary === 'string' && aiJson.summary.trim()) {
              report = {
                ...report,
                summary: aiJson.summary.trim().slice(0, 260),
                observations: Array.isArray(aiJson.observations)
                  ? aiJson.observations
                      .filter(
                        (item): item is string => typeof item === 'string' && item.trim().length > 0
                      )
                      .slice(0, 4)
                  : report.observations,
                gentleSuggestions: Array.isArray(aiJson.gentleSuggestions)
                  ? aiJson.gentleSuggestions
                      .filter(
                        (item): item is string => typeof item === 'string' && item.trim().length > 0
                      )
                      .slice(0, 3)
                  : report.gentleSuggestions,
                source: 'gemini',
              };
              break;
            }
          } catch {
            // Try fallback model or keep deterministic report
          } finally {
            clearTimeout(timer);
          }
        }
      }

      await store
        .saveAiEnergyInsight(userId, {
          kind: 'pattern_report',
          windowStart,
          windowEnd,
          payload: report as unknown as Record<string, unknown>,
        })
        .catch(() => {});

      return c.json({ data: { report }, error: null }, 200);
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'PATTERN_INSIGHTS_ERROR',
            message: 'Could not generate pattern insights right now.',
          },
        },
        500
      );
    }
  });

  // 8. Tier 2 Infinix Android Health Sync Webhook (ADR-018, SECURITY.md §3 & §7)
  const hashHealthSyncToken = (rawToken: string): string =>
    crypto.createHash('sha256').update(rawToken.trim()).digest('hex');

  const healthSyncWebhookSchema = z.object({
    logDate: z.string().regex(DATE_RE).optional(),
    sleepMinutes: z.number().int().min(0).max(1440).nullable().optional(),
    bedtime: z.string().regex(TIME_RE).nullable().optional(),
    wakeTime: z.string().regex(TIME_RE).nullable().optional(),
    sleepScore: z.number().int().min(0).max(100).nullable().optional(),
    sleepStages: z
      .object({
        deepMin: z.number().int().min(0).max(1440).optional(),
        lightMin: z.number().int().min(0).max(1440).optional(),
        remMin: z.number().int().min(0).max(1440).optional(),
        awakeMin: z.number().int().min(0).max(1440).optional(),
      })
      .nullable()
      .optional(),
    restingHr: z.number().int().min(30).max(220).nullable().optional(),
    stressScore: z.number().int().min(0).max(100).nullable().optional(),
    steps: z.number().int().min(0).max(200000).nullable().optional(),
  });

  router.get('/health-sync/status', auth, async (c) => {
    try {
      const tokenRecord = await store.getHealthSyncToken(c.get('auth').userId);
      return c.json(
        {
          data: {
            configured: Boolean(tokenRecord),
            tokenPrefix: tokenRecord?.tokenPrefix ?? null,
            lastSyncedAt: tokenRecord?.lastSyncedAt ?? null,
            webhookPath: '/api/v1/energy-cycle/health-sync',
          },
          error: null,
        },
        200
      );
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'HEALTH_SYNC_STATUS_ERROR',
            message: 'Could not check your Android sync status right now.',
          },
        },
        500
      );
    }
  });

  router.post('/health-sync/token', auth, async (c) => {
    try {
      const rawToken = `cl_hs_${crypto.randomBytes(24).toString('hex')}`;
      const tokenHash = hashHealthSyncToken(rawToken);
      const tokenPrefix = `${rawToken.slice(0, 12)}••••`;

      const saved = await store.saveHealthSyncToken(c.get('auth').userId, tokenHash, tokenPrefix);

      // Plaintext token is returned ONCE right here so user can paste into MacroDroid / Tasker.
      return c.json(
        {
          data: {
            token: rawToken,
            tokenPrefix: saved.tokenPrefix,
            lastSyncedAt: saved.lastSyncedAt,
            webhookPath: '/api/v1/energy-cycle/health-sync',
          },
          error: null,
        },
        201
      );
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'HEALTH_SYNC_TOKEN_ERROR',
            message: 'Could not generate a sync token right now.',
          },
        },
        500
      );
    }
  });

  router.delete('/health-sync/token', auth, async (c) => {
    try {
      await store.revokeHealthSyncToken(c.get('auth').userId);
      return c.json(
        {
          data: {
            configured: false,
            tokenPrefix: null,
            lastSyncedAt: null,
            webhookPath: '/api/v1/energy-cycle/health-sync',
          },
          error: null,
        },
        200
      );
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'HEALTH_SYNC_REVOKE_ERROR',
            message: 'Could not revoke your sync token right now.',
          },
        },
        500
      );
    }
  });

  router.post('/health-sync', aiLimiter, async (c) => {
    const rawHeader = c.req.header('x-health-sync-token') || '';
    if (!rawHeader || rawHeader.length < 16 || rawHeader.length > 128) {
      return c.json(
        {
          data: null,
          error: {
            code: 'HEALTH_SYNC_UNAUTHORIZED',
            message: 'Valid X-Health-Sync-Token header is required.',
          },
        },
        401
      );
    }

    const rawBody = await readJsonBodySafe(c);
    const parsed = healthSyncWebhookSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      return c.json(
        {
          data: null,
          error: {
            code: 'INVALID_HEALTH_SYNC_PAYLOAD',
            message: 'Health sync payload contains out-of-range or invalid values.',
          },
        },
        400
      );
    }

    try {
      const tokenHash = hashHealthSyncToken(rawHeader);
      const userId = await store.findUserIdByHealthSyncTokenHash(tokenHash);
      if (!userId) {
        return c.json(
          {
            data: null,
            error: {
              code: 'HEALTH_SYNC_UNAUTHORIZED',
              message: 'Health sync token is invalid or has been revoked.',
            },
          },
          401
        );
      }

      const logDate = parsed.data.logDate || getManilaDateString();
      const [existing, cycleSettings, cycleLogs] = await Promise.all([
        store.getDailyEnergyLog(userId, logDate),
        store.getCycleSettings(userId),
        store.listCycleLogs(userId),
      ]);

      const mergedSleep =
        parsed.data.sleepMinutes !== undefined
          ? parsed.data.sleepMinutes
          : (existing?.sleepMinutes ?? null);
      const cycleStatus = computeCycleStatus(logDate, cycleSettings, cycleLogs);
      const recommendedCapacityMinutes = computeDailyFocusCapacityMinutes({
        energyLevel: existing?.energyLevel ?? null,
        sleepMinutes: mergedSleep,
        cyclePhase: cycleStatus.phase,
      });

      const saved = await store.upsertDailyEnergyLog(userId, logDate, {
        sleepMinutes: parsed.data.sleepMinutes,
        bedtime: parsed.data.bedtime,
        wakeTime: parsed.data.wakeTime,
        sleepScore: parsed.data.sleepScore,
        sleepStages: parsed.data.sleepStages,
        restingHr: parsed.data.restingHr,
        stressScore: parsed.data.stressScore,
        steps: parsed.data.steps,
        recommendedCapacityMinutes,
        source: 'webhook',
      });

      await store.touchHealthSyncLastSynced(userId);

      // Never log raw biometric values (SECURITY.md §7)
      return c.json(
        {
          data: {
            synced: true,
            logDate: saved.logDate,
            source: saved.source,
            recommendedCapacityMinutes: saved.recommendedCapacityMinutes,
          },
          error: null,
        },
        200
      );
    } catch {
      return c.json(
        {
          data: null,
          error: {
            code: 'HEALTH_SYNC_SAVE_ERROR',
            message: 'Could not save synced health data right now.',
          },
        },
        500
      );
    }
  });

  return router;
}
