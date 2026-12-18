import { Hono, type MiddlewareHandler } from 'hono';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import type { ServerConfig } from '../../config.ts';
import { classifyExpenseLocally } from '@chestlist/domain/categorizer';
import {
  buildSpotifySearchUrl,
  CURATED_REAL_SONGS,
  normalizeTrackText,
  pickBestLiveTrackMatch,
  pickCuratedRealSongs,
  type LiveTrackHit,
} from '@chestlist/domain/songs';
import { parseLrcLyrics, parsePlainLyrics } from '@chestlist/domain/lyrics';
import {
  generateJsonWithFallbackProvider,
  isFallbackLlmConfigured,
} from '../../services/llmFallback.ts';
import { fetchSimilarTracks, fetchTagTopTracks } from '../../services/lastfm.ts';
import { getTrendingPh, type TrendingTrack } from '../../services/charts.ts';
import { readJsonBodySafe } from '../middleware.ts';
import {
  buildListeningPool,
  buildTasteSignals,
  listeningPoolTags,
  rankSongs,
  songKey,
  type CandidateOrigin,
  type PoolTrack,
} from '@chestlist/domain/songRanking';
import type { CatalogSong, DiaryMood, SongEnergy, SongLyricsResult } from '@chestlist/domain/types';

const PRIMARY_HEDGE_DELAY_MS = 1900;
const DEFAULT_TOTAL_TIMEOUT_MS = 7800;
const RETRY_TOTAL_TIMEOUT_MS = 11600;

const CATEGORIZE_SYSTEM_PROMPT = `You classify one personal expense for a Filipino student. Choose the best PRIMARY category, then the best SUBCATEGORY under it, using ONLY the provided list. The text may be English, Tagalog, Taglish or a Filipino dish, brand, place or app name, so use your general knowledge of Philippine food, brands, transport and culture to infer the type of expense even if you have never seen the exact words. Philippine ride-hailing, motorcycle taxi, and courier/delivery apps such as Angkas, JoyRide, Move It, Grab, InDrive (or "in drive"), and Lalamove are all under the 'transport' category whenever 'transport' is in the provided list (choose 'motor_taxi' for Angkas/JoyRide/Move It, 'grab_taxi' for Grab/InDrive/in drive, or null if no transport subcategory fits). Use the amount as a hint if given (for example a small amount is more likely a meal or fare). If a name could mean more than one thing (for example 'Bicol Express' could be a dish or a train), choose the most likely one and lower the confidence. If no subcategory fits, return null. If you cannot tell, return 'others' with low confidence. Reply with JSON only. Never invent a category or subcategory key.`;

const ALLOWED_MOODS = [
  'Happy',
  'Calm',
  'Excited',
  'Grateful',
  'Inspired',
  'Tired',
  'Anxious',
  'Sad',
  'Frustrated',
  'Yearning',
] as const;

const categorizeBodySchema = z.object({
  description: z.string().trim().min(1).max(240),
  merchant: z.string().trim().max(120).nullable().optional(),
  amountCentavos: z.number().finite().nonnegative().nullable().optional(),
  useSubcategories: z.boolean().optional().default(true),
  isRetry: z.boolean().optional().default(false),
  examples: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(120),
        categoryKey: z.string().trim().min(1).max(64),
        subcategoryKey: z.string().trim().max(64).nullable().optional(),
      })
    )
    .max(12)
    .optional()
    .default([]),
  categories: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(64),
        label: z.string().trim().min(1).max(64),
        subcategories: z
          .array(
            z.object({
              key: z.string().trim().min(1).max(64),
              label: z.string().trim().min(1).max(40),
            })
          )
          .max(40)
          .optional()
          .default([]),
      })
    )
    .min(1)
    .max(60),
});

const analyzeNoteBodySchema = z
  .object({
    content: z.string().optional(),
    text: z.string().optional(),
    personalContext: z.string().max(500).optional(),
  })
  .transform((val) => ({
    content: (val.content ?? val.text ?? '').trim().slice(0, 4000),
    personalContext: (val.personalContext ?? '').trim().slice(0, 500),
  }))
  .refine((val) => val.content.length > 0, {
    message: 'Diary note content is required.',
  });

type ServerAiErrorCode =
  | 'missing_api_key'
  | 'invalid_key'
  | 'invalid_model'
  | 'quota_exceeded'
  | 'timeout'
  | 'bad_response'
  | 'server_error';

function getThinkingConfigForModel(model: string) {
  const lower = model.toLowerCase();
  if (!/^gemini-[34]/.test(lower)) {
    return undefined;
  }
  if (lower.includes('flash-lite')) {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  return { thinkingLevel: ThinkingLevel.LOW };
}

function getFastThinkingConfig(model: string) {
  const lower = model.toLowerCase();
  if (/^gemini-[34]/.test(lower)) {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  if (/^gemini-2\.5/.test(lower)) {
    return { thinkingBudget: 0 };
  }
  return undefined;
}

function clampConfidence(val: unknown): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1, num));
}

function classifyGeminiError(err: unknown): {
  status: number;
  code: ServerAiErrorCode;
  message: string;
} {
  const errObj = err as { name?: string; message?: string; status?: number; code?: number } | null;
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const lower = rawMsg.toLowerCase();
  const rawStatus =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.code === 'number'
        ? errObj.code
        : undefined;

  if (
    errObj?.name === 'AbortError' ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('deadline_exceeded') ||
    rawStatus === 504
  ) {
    return { status: 504, code: 'timeout', message: 'AI request timed out.' };
  }

  if (
    rawStatus === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return { status: 429, code: 'quota_exceeded', message: 'AI rate limit or quota exceeded.' };
  }

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('api key expired') ||
    lower.includes('permission_denied') ||
    rawStatus === 401 ||
    rawStatus === 403
  ) {
    return {
      status: 403,
      code: 'invalid_key',
      message: 'Gemini API key is invalid or unauthorized.',
    };
  }

  if (
    rawStatus === 404 ||
    lower.includes('not_found') ||
    lower.includes('is not found for api version')
  ) {
    return {
      status: 502,
      code: 'invalid_model',
      message: 'Requested Gemini model is unavailable or unsupported.',
    };
  }

  return { status: 502, code: 'server_error', message: 'AI service failed.' };
}

export function createHonoAiRouter(options: {
  config: ServerConfig;
  aiLimiter: MiddlewareHandler;
  authGuard?: MiddlewareHandler;
  /** Per-account daily AI limit (ADR-059); runs after auth on routes that call the model. */
  aiQuota?: MiddlewareHandler;
}) {
  const { config, aiLimiter, authGuard, aiQuota } = options;
  const router = new Hono();

  let cachedClient: GoogleGenAI | null = null;
  const getAiClient = (): GoogleGenAI | null => {
    if (!config.geminiApiKey) return null;
    if (!cachedClient) {
      cachedClient = new GoogleGenAI({
        apiKey: config.geminiApiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
          retryOptions: { attempts: 1 },
        },
      });
    }
    return cachedClient;
  };

  async function generateWithTimeoutAndFallback(
    ai: GoogleGenAI,
    buildParams: (
      model: string,
      abortSignal: AbortSignal
    ) => Parameters<GoogleGenAI['models']['generateContent']>[0],
    requestSignal: AbortSignal | undefined,
    opts?: { totalTimeoutMs?: number; hedgeDelayMs?: number }
  ) {
    const totalTimeoutMs = opts?.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
    const hedgeDelayMs = opts?.hedgeDelayMs ?? PRIMARY_HEDGE_DELAY_MS;
    const primaryModel = config.geminiPrimaryModel;
    const secondaryModel = config.geminiSecondaryModel;
    const canFallback = secondaryModel !== primaryModel;

    type GenResponse = Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;
    type LaunchResult =
      | { ok: true; response: GenResponse; err?: never }
      | { ok: false; response?: never; err: unknown };

    return new Promise<{ response: GenResponse; model: string }>((resolve, reject) => {
      let settled = false;
      let clientClosed = false;
      let totalTimedOut = false;

      const controllers = new Set<AbortController>();
      let hedgeTimer: ReturnType<typeof setTimeout> | null = null;
      let totalTimer: ReturnType<typeof setTimeout> | null = null;

      let primaryDone = false;
      let fallbackStarted = false;
      let fallbackDone = !canFallback;
      let primaryError: unknown = null;
      let fallbackError: unknown = null;

      const cleanup = () => {
        if (hedgeTimer) clearTimeout(hedgeTimer);
        if (totalTimer) clearTimeout(totalTimer);
        requestSignal?.removeEventListener('abort', onAbort);
        for (const ctrl of controllers) {
          if (!ctrl.signal.aborted) ctrl.abort();
        }
        controllers.clear();
      };

      const finishSuccess = (response: GenResponse, model: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ response, model });
      };

      const finishError = (err: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      const onAbort = () => {
        clientClosed = true;
        const closeErr = new Error('Client disconnected');
        closeErr.name = 'AbortError';
        finishError(closeErr);
      };
      if (requestSignal?.aborted) {
        onAbort();
        return;
      }
      requestSignal?.addEventListener('abort', onAbort, { once: true });

      totalTimer = setTimeout(() => {
        totalTimedOut = true;
        const timeoutErr = new Error('AI request timed out');
        timeoutErr.name = 'AbortError';
        finishError(timeoutErr);
      }, totalTimeoutMs);

      const launchModel = (model: string): Promise<LaunchResult> => {
        const ctrl = new AbortController();
        controllers.add(ctrl);
        return ai.models
          .generateContent(buildParams(model, ctrl.signal))
          .then((response): LaunchResult => ({ ok: true, response }))
          .catch((err): LaunchResult => ({ ok: false, err }))
          .finally(() => {
            controllers.delete(ctrl);
          });
      };

      const startFallback = (reason: string) => {
        if (!canFallback || fallbackStarted || settled || clientClosed || totalTimedOut) return;
        fallbackStarted = true;
        fallbackDone = false;
        if (hedgeTimer) clearTimeout(hedgeTimer);
        console.warn('[Chestlist][AI] Launching fallback model:', {
          primaryModel,
          fallbackModel: secondaryModel,
          reason,
        });
        void launchModel(secondaryModel).then((result) => {
          fallbackDone = true;
          if (settled) return;
          if (result.ok && result.response) {
            finishSuccess(result.response, secondaryModel);
            return;
          }
          fallbackError = result.err;
          if (primaryDone) finishError(primaryError || fallbackError);
        });
      };

      if (canFallback && hedgeDelayMs > 0 && hedgeDelayMs < totalTimeoutMs) {
        hedgeTimer = setTimeout(() => {
          startFallback(`primary exceeded ${hedgeDelayMs}ms`);
        }, hedgeDelayMs);
      }

      void launchModel(primaryModel).then((result) => {
        primaryDone = true;
        if (settled) return;
        if (result.ok && result.response) {
          finishSuccess(result.response, primaryModel);
          return;
        }
        primaryError = result.err;
        const classified = classifyGeminiError(primaryError);
        // Each Gemini model has its own quota, so a 429 still tries the second model.
        if (classified.code === 'invalid_key') {
          finishError(primaryError);
          return;
        }
        if (canFallback && !fallbackStarted) {
          startFallback(classified.code);
          return;
        }
        if (fallbackDone) finishError(fallbackError || primaryError);
      });
    });
  }

  const aiGuard: MiddlewareHandler = async (c, next) => {
    if (authGuard) {
      let authed = false;
      const authRes = await authGuard(c, async () => {
        authed = true;
      });
      if (!authed) return authRes;
    }
    return aiLimiter(c, next);
  };

  /** For routes that call the model: auth, then the per-account daily count, then the per-minute limit. */
  const aiAuth: MiddlewareHandler = authGuard ?? (async (_c, next) => next());
  const aiQuotaStep: MiddlewareHandler = aiQuota ?? (async (_c, next) => next());

  router.post('/categorize-expense', aiAuth, aiQuotaStep, aiLimiter, async (c) => {
    const startedAt = Date.now();
    const rawBody = await readJsonBodySafe(c);
    const parsedBody = categorizeBodySchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return c.json(
        {
          error: 'bad_request',
          message: 'Description and categories are required.',
        },
        400
      );
    }

    const {
      description,
      merchant,
      amountCentavos,
      useSubcategories,
      isRetry,
      examples,
      categories,
    } = parsedBody.data;

    const buildLocalFallbackResponse = (): Response | null => {
      const localMatch = classifyExpenseLocally({
        description,
        merchant,
        useSubcategories,
        categories,
      });
      if (!localMatch) return null;
      return c.json(
        {
          category: localMatch.categoryKey,
          category_confidence: localMatch.categoryConfidence,
          subcategory: localMatch.subcategoryKey,
          subcategory_confidence: localMatch.subcategoryConfidence,
          new_subcategory_suggestion: null,
          source: 'smart_local',
        },
        200
      );
    };

    const categoryKeys = categories.map((cat) => cat.key);
    const categoryListText = categories
      .map((cat) => {
        if (!useSubcategories || cat.subcategories.length === 0)
          return `- ${cat.key} (${cat.label})`;
        const subsText = cat.subcategories.map((s) => `${s.key} (${s.label})`).join(', ');
        return `- ${cat.key} (${cat.label}): [${subsText}]`;
      })
      .join('\n');

    // Only keep examples that point at categories that still exist
    const validExamples = examples.filter((ex) => categoryKeys.includes(ex.categoryKey));

    const promptParts: string[] = [`Expense description: "${description}"`];
    if (merchant) promptParts.push(`Merchant: "${merchant}"`);
    if (amountCentavos && amountCentavos > 0) {
      promptParts.push(`Amount: PHP ${(amountCentavos / 100).toFixed(2)}`);
    }
    promptParts.push(`Subcategories enabled: ${useSubcategories ? 'yes' : 'no'}`);
    promptParts.push(`Available categories and subcategories:\n${categoryListText}`);
    if (validExamples.length > 0) {
      const lines = validExamples.map(
        (ex) =>
          `- "${ex.description}" -> ${ex.categoryKey}${
            useSubcategories && ex.subcategoryKey ? ` / ${ex.subcategoryKey}` : ''
          }`
      );
      promptParts.push(
        `This user's own past categorizations (follow their personal conventions when the new expense is similar, they override general knowledge):\n${lines.join('\n')}`
      );
    }
    const userPrompt = promptParts.join('\n');

    /** Validates any model's JSON against the user's real categories, then returns the response. */
    const buildModelResponse = (
      parsed: Record<string, unknown>,
      source: 'gemini' | 'fallback_ai',
      usedModel: string
    ): Response | null => {
      const rawCat = typeof parsed.category === 'string' ? parsed.category.trim() : '';
      const matchedCat =
        categories.find((cat) => cat.key.toLowerCase() === rawCat.toLowerCase()) ||
        categories.find((cat) => cat.label.toLowerCase() === rawCat.toLowerCase());
      if (!matchedCat) return null;

      let validatedSubcategoryKey: string | null = null;
      let subcategoryConfidence = 0;
      if (useSubcategories) {
        const rawSub = typeof parsed.subcategory === 'string' ? parsed.subcategory.trim() : '';
        if (rawSub && rawSub.toLowerCase() !== 'null') {
          const matchedSub =
            matchedCat.subcategories.find((s) => s.key.toLowerCase() === rawSub.toLowerCase()) ||
            matchedCat.subcategories.find((s) => s.label.toLowerCase() === rawSub.toLowerCase());
          if (matchedSub) {
            validatedSubcategoryKey = matchedSub.key;
            subcategoryConfidence = clampConfidence(parsed.subcategory_confidence);
          }
        }
      }

      console.info('[Chestlist][AI]', {
        feature: 'categorize_expense',
        model: usedModel,
        examples: validExamples.length,
        latencyMs: Date.now() - startedAt,
        status: 'ok',
      });

      return c.json(
        {
          category: matchedCat.key,
          category_confidence: clampConfidence(parsed.category_confidence),
          subcategory: validatedSubcategoryKey,
          subcategory_confidence: subcategoryConfidence,
          new_subcategory_suggestion: null,
          source,
        },
        200
      );
    };

    /** Expense text is not private diary content, so the backup provider may see it. */
    const tryFallbackProvider = async (): Promise<Response | null> => {
      const fallback = await generateJsonWithFallbackProvider(config.fallbackLlm, {
        system: `${CATEGORIZE_SYSTEM_PROMPT}\nReturn JSON with keys: category (one of: ${categoryKeys.join(', ')}), category_confidence (0-1), subcategory (a subcategory key or null), subcategory_confidence (0-1).`,
        user: userPrompt,
        temperature: 0.1,
        maxTokens: 200,
        timeoutMs: isRetry ? 9000 : 6000,
      });
      if (!fallback) return null;
      return buildModelResponse(fallback.json, 'fallback_ai', fallback.model);
    };

    const ai = getAiClient();
    if (!ai) {
      const fallbackRes = await tryFallbackProvider();
      if (fallbackRes) return fallbackRes;
      const localRes = buildLocalFallbackResponse();
      if (localRes) return localRes;
      return c.json(
        {
          error: 'missing_api_key',
          message: 'No AI provider is configured on the server.',
        },
        503
      );
    }

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        category: { type: Type.STRING, enum: categoryKeys },
        category_confidence: { type: Type.NUMBER },
        subcategory: { type: Type.STRING, nullable: true },
        subcategory_confidence: { type: Type.NUMBER },
      },
      required: ['category', 'category_confidence', 'subcategory', 'subcategory_confidence'],
    };

    try {
      const { response, model: usedModel } = await generateWithTimeoutAndFallback(
        ai,
        (model, abortSignal) => {
          const thinkingConfig = getThinkingConfigForModel(model);
          return {
            model,
            contents: userPrompt,
            config: {
              abortSignal,
              temperature: 0.1,
              systemInstruction: CATEGORIZE_SYSTEM_PROMPT,
              responseMimeType: 'application/json',
              responseSchema,
              ...(thinkingConfig ? { thinkingConfig } : {}),
            },
          };
        },
        c.req.raw.signal,
        {
          totalTimeoutMs: isRetry ? RETRY_TOTAL_TIMEOUT_MS : DEFAULT_TOTAL_TIMEOUT_MS,
          hedgeDelayMs: PRIMARY_HEDGE_DELAY_MS,
        }
      );

      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse((response.text || '').trim()) as Record<string, unknown>;
      } catch {
        parsed = null;
      }

      if (parsed && typeof parsed === 'object') {
        const modelRes = buildModelResponse(parsed, 'gemini', usedModel);
        if (modelRes) return modelRes;
      }
      const fallbackRes = await tryFallbackProvider();
      if (fallbackRes) return fallbackRes;
      const localRes = buildLocalFallbackResponse();
      if (localRes) return localRes;
      return c.json(
        {
          category: null,
          category_confidence: 0,
          subcategory: null,
          subcategory_confidence: 0,
          new_subcategory_suggestion: null,
        },
        200
      );
    } catch (err) {
      const classified = classifyGeminiError(err);
      if (c.req.raw.signal.aborted) {
        return c.body(null, 504);
      }
      console.warn('[Chestlist][AI] Gemini categorize fallback triggered:', {
        code: classified.code,
        status: classified.status,
        primaryModel: config.geminiPrimaryModel,
      });
      const fallbackRes = await tryFallbackProvider();
      if (fallbackRes) return fallbackRes;
      const localRes = buildLocalFallbackResponse();
      if (localRes) return localRes;
      return c.json(
        {
          error: classified.code,
          message: classified.message,
        },
        classified.status as 403 | 429 | 502 | 504
      );
    }
  });

  router.post('/analyze-note', aiAuth, aiQuotaStep, aiLimiter, async (c) => {
    const startedAt = Date.now();
    const rawBody = await readJsonBodySafe(c);
    const parsedBody = analyzeNoteBodySchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return c.json(
        {
          error: 'bad_request',
          message: 'Diary note content is required.',
        },
        400
      );
    }

    const notePrompt = parsedBody.data.personalContext
      ? `User context:\n${parsedBody.data.personalContext}\n\nEntry:\n"${parsedBody.data.content}"`
      : `Entry:\n"${parsedBody.data.content}"`;
    const analyzeInstruction =
      'Read a short diary entry (English, Tagalog, or Taglish). Return JSON with mood (enum), language, energy (low/medium/high), 1-3 short themes (distinguish warm mutual kilig/affection from heartbreak), and one warm concise reflection sentence.';

    const buildAnalysisResponse = (parsed: Record<string, unknown>, usedModel: string) => {
      console.info('[Chestlist][AI]', {
        feature: 'analyze_note',
        model: usedModel,
        latencyMs: Date.now() - startedAt,
        status: 'ok',
      });

      const moodStr = typeof parsed.mood === 'string' ? parsed.mood : '';
      const langStr = typeof parsed.language === 'string' ? parsed.language : '';
      const energyStr = typeof parsed.energy === 'string' ? parsed.energy : '';

      return c.json(
        {
          mood: (ALLOWED_MOODS as readonly string[]).includes(moodStr) ? moodStr : 'Calm',
          language: ['English', 'Tagalog', 'Taglish'].includes(langStr) ? langStr : 'English',
          summary: typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 180) : '',
          energy: ['low', 'medium', 'high'].includes(energyStr) ? energyStr : 'medium',
          themes: Array.isArray(parsed.themes)
            ? parsed.themes.filter((t): t is string => typeof t === 'string').slice(0, 3)
            : [],
        },
        200
      );
    };

    // 1. Groq first: Zero Data Retention account, so it may read the entry.
    if (isFallbackLlmConfigured(config.groqLlm)) {
      const groq = await generateJsonWithFallbackProvider(config.groqLlm, {
        system: `${analyzeInstruction}
Keys: "mood" (one of ${ALLOWED_MOODS.join(', ')}), "language" (English, Tagalog or Taglish), "summary" (the reflection sentence), "energy" (low, medium or high), "themes" (array of 1-3 short strings).`,
        user: notePrompt,
        temperature: 0.3,
        maxTokens: 300,
        timeoutMs: 6000,
      });
      if (c.req.raw.signal.aborted) return c.body(null, 504);
      if (groq && typeof groq.json.mood === 'string') {
        return buildAnalysisResponse(groq.json, `groq:${groq.model}`);
      }
    }

    // 2. Gemini as the backup.
    const ai = getAiClient();
    if (!ai) {
      return c.json(
        {
          error: 'missing_api_key',
          message: 'No AI service is available right now.',
        },
        503
      );
    }

    const analyzeSchema = {
      type: Type.OBJECT,
      properties: {
        mood: { type: Type.STRING, enum: [...ALLOWED_MOODS] },
        language: { type: Type.STRING, enum: ['English', 'Tagalog', 'Taglish'] },
        summary: { type: Type.STRING },
        energy: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
        themes: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['mood', 'language', 'summary', 'energy', 'themes'],
    };

    try {
      const { response, model: usedModel } = await generateWithTimeoutAndFallback(
        ai,
        (model, abortSignal) => {
          const thinkingConfig = getFastThinkingConfig(model);
          return {
            model,
            contents: notePrompt,
            config: {
              abortSignal,
              maxOutputTokens: 220,
              temperature: 0.3,
              systemInstruction: analyzeInstruction,
              responseMimeType: 'application/json',
              responseSchema: analyzeSchema,
              ...(thinkingConfig ? { thinkingConfig } : {}),
            },
          };
        },
        c.req.raw.signal,
        {
          totalTimeoutMs: 7500,
          hedgeDelayMs: 1800,
        }
      );

      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
      } catch {
        parsed = null;
      }

      if (!parsed || typeof parsed !== 'object') {
        return c.json(
          {
            error: 'bad_response',
            message: 'Invalid JSON returned from AI model.',
          },
          502
        );
      }

      return buildAnalysisResponse(parsed, usedModel);
    } catch (err) {
      const classified = classifyGeminiError(err);
      console.warn('[Chestlist][AI] Gemini analyze-note failed:', {
        code: classified.code,
        status: classified.status,
        primaryModel: config.geminiPrimaryModel,
      });
      return c.json(
        {
          error: classified.code,
          message: classified.message,
        },
        classified.status as 403 | 429 | 502 | 504
      );
    }
  });

  const ALLOWED_SONG_LANG_PREFS = [
    'All',
    'Mixed',
    'OPM',
    'Western',
    'Korean',
    'Chinese',
    'Japanese',
  ] as const;

  const ALLOWED_CATALOG_LANGUAGES = [
    'OPM',
    'English',
    'Western',
    'Korean',
    'Chinese',
    'Japanese',
    'Global',
  ] as const;

  const recommendSongsSchema = z.object({
    content: z.string().max(4000).optional().default(''),
    mood: z.enum(ALLOWED_MOODS).optional().default('Calm'),
    energy: z.enum(['low', 'medium', 'high']).optional(),
    themes: z.array(z.string().max(60)).max(6).optional().default([]),
    language: z.enum(['English', 'Tagalog', 'Taglish']).optional(),
    summary: z.string().max(300).optional(),
    songLanguagePreference: z.enum(ALLOWED_SONG_LANG_PREFS).optional().default('All'),
    tasteProfile: z
      .object({
        favoriteArtists: z.array(z.string().max(80)).max(30).optional().default([]),
        favoriteGenres: z.array(z.string().max(80)).max(20).optional().default([]),
        favoriteSongs: z.array(z.string().max(100)).max(40).optional().default([]),
        avoidVibes: z.array(z.string().max(80)).max(20).optional().default([]),
        personalContext: z.string().max(500).optional().default(''),
      })
      .optional(),
    likedSongs: z
      .array(
        z.object({
          title: z.string().max(120),
          artist: z.string().max(120),
          mood: z.string().max(40).optional(),
        })
      )
      .max(25)
      .optional()
      .default([]),
    dislikedSongs: z
      .array(
        z.object({
          title: z.string().max(120),
          artist: z.string().max(120),
        })
      )
      .max(30)
      .optional()
      .default([]),
    skippedSongs: z
      .array(
        z.object({
          title: z.string().max(120),
          artist: z.string().max(120),
        })
      )
      .max(30)
      .optional()
      .default([]),
    listeningTaste: z
      .object({
        topArtists: z.array(z.string().max(120)).max(30).optional().default([]),
        topTracks: z
          .array(z.object({ title: z.string().max(120), artist: z.string().max(120) }))
          .max(30)
          .optional()
          .default([]),
      })
      .optional(),
    excludeTitles: z.array(z.string().max(120)).max(24).optional().default([]),
  });

  const SONG_SWATCHES = ['#D9C5CE', '#EBD3C5', '#D2DCE2', '#D6E2CE', '#EFE0CA', '#DFD2E3'];

  // Fast 24-hour LRU cache for verified live tracks (eliminates redundant iTunes/Deezer calls)
  const liveTrackCache = new Map<string, { hit: LiveTrackHit | null; expiresAt: number }>();
  const TRACK_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  const TRACK_CACHE_MAX = 600;

  // Fast 2-minute response cache for identical diary note + taste requests (0ms on drawer reopen)
  const songRecCache = new Map<
    string,
    {
      payload: {
        songs: CatalogSong[];
        summary: string;
        source: 'groq' | 'gemini' | 'fallback_ai' | 'curated';
        personalized: boolean;
      };
      expiresAt: number;
    }
  >();
  const REC_CACHE_TTL_MS = 2 * 60 * 1000;

  function setCachedTrack(key: string, hit: LiveTrackHit | null) {
    if (liveTrackCache.size >= TRACK_CACHE_MAX) {
      const oldestKey = liveTrackCache.keys().next().value;
      if (oldestKey) liveTrackCache.delete(oldestKey);
    }
    liveTrackCache.set(key, { hit, expiresAt: Date.now() + TRACK_CACHE_TTL_MS });
  }

  // Apple allows ~20 search calls a minute per IP; over that it answers 403 and good songs
  // looked "not found". Keep a small budget and treat a refused lookup as "unknown".
  const ITUNES_CALLS_PER_MINUTE = 18;
  const itunesCallTimes: number[] = [];
  function takeItunesSlot(): boolean {
    const now = Date.now();
    while (itunesCallTimes.length && now - itunesCallTimes[0] > 60_000) itunesCallTimes.shift();
    if (itunesCallTimes.length >= ITUNES_CALLS_PER_MINUTE) return false;
    itunesCallTimes.push(now);
    return true;
  }

  /** Song hits, [] when the catalog answered with nothing, or null when the lookup failed/was skipped. */
  async function queryItunes(
    query: string,
    limit: number,
    country = 'PH',
    timeoutMs = 1800
  ): Promise<LiveTrackHit[] | null> {
    if (!takeItunesSlot()) return null;
    try {
      const url = `https://itunes.apple.com/search?media=music&entity=song&country=${country}&limit=${limit}&term=${encodeURIComponent(query)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) return null;
      const json = (await r.json()) as {
        results?: Array<{
          trackId?: number;
          trackName?: string;
          artistName?: string;
          collectionName?: string;
          trackTimeMillis?: number;
          previewUrl?: string;
          artworkUrl100?: string;
          trackViewUrl?: string;
        }>;
      };
      return (json.results ?? [])
        .filter((item) => item.trackName && item.artistName)
        .map((item) => ({
          provider: 'itunes' as const,
          id: `itunes-${item.trackId ?? Math.random().toString(36).slice(2)}`,
          title: String(item.trackName),
          artist: String(item.artistName),
          album: String(item.collectionName || 'Single'),
          durationMs: Number(item.trackTimeMillis) || 210000,
          previewUrl:
            typeof item.previewUrl === 'string' && item.previewUrl ? item.previewUrl : null,
          artworkUrl: typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : null,
          externalUrl:
            typeof item.trackViewUrl === 'string'
              ? item.trackViewUrl
              : buildSpotifySearchUrl(String(item.trackName), String(item.artistName)),
        }));
    } catch {
      return null;
    }
  }

  async function queryDeezer(
    query: string,
    limit: number,
    timeoutMs = 1800
  ): Promise<LiveTrackHit[] | null> {
    try {
      const url = `https://api.deezer.com/search?limit=${limit}&q=${encodeURIComponent(query)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) return null;
      const body = (await r
        .clone()
        .json()
        .catch(() => null)) as { error?: unknown } | null;
      if (body && body.error) return null; // Deezer reports quota errors with HTTP 200
      const json = (await r.json()) as {
        data?: Array<{
          id?: number;
          title?: string;
          duration?: number;
          preview?: string;
          link?: string;
          artist?: { name?: string };
          album?: { title?: string; cover_medium?: string };
        }>;
      };
      return (json.data ?? [])
        .filter((item) => item.title && item.artist?.name)
        .map((item) => ({
          provider: 'deezer' as const,
          id: `deezer-${item.id ?? Math.random().toString(36).slice(2)}`,
          title: String(item.title),
          artist: String(item.artist?.name || ''),
          album: String(item.album?.title || 'Single'),
          durationMs: (Number(item.duration) || 210) * 1000,
          previewUrl: typeof item.preview === 'string' && item.preview ? item.preview : null,
          artworkUrl: typeof item.album?.cover_medium === 'string' ? item.album.cover_medium : null,
          externalUrl:
            typeof item.link === 'string'
              ? item.link
              : buildSpotifySearchUrl(String(item.title), String(item.artist?.name || '')),
        }));
    } catch {
      return null;
    }
  }

  function getPrimaryArtist(artist: string): string {
    return (
      artist.replace(/\s*(?:feat\.?|ft\.?|featuring|with|&|,|x)\s+.*/i, '').trim() || artist.trim()
    );
  }

  /**
   * Looks a song up: Deezer first (roomy limits), iTunes only when Deezer has no good match.
   * `checked` is false when no catalog could answer, so callers can tell "not found" from
   * "couldn't look it up".
   */
  async function resolveTrackDetailed(
    title: string,
    artist: string,
    langHint?: string,
    timeoutMs = 1800
  ): Promise<{ hit: LiveTrackHit | null; checked: boolean }> {
    if (config.nodeEnv === 'test') return { hit: null, checked: false };

    const cleanTitle = normalizeTrackText(title) || title.trim();
    const primaryArtist = getPrimaryArtist(artist);
    const cacheKey = `${cleanTitle}::${normalizeTrackText(primaryArtist)}`;
    const cached = liveTrackCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && (cached.hit?.previewUrl || timeoutMs <= 1800)) {
      return { hit: cached.hit, checked: true };
    }

    const searchTerm = `${title.replace(/\s*\([^)]*\)/g, '').trim()} ${primaryArtist}`.trim();
    const limit = timeoutMs > 2000 ? 8 : 5;
    const pick = (hits: LiveTrackHit[]) => {
      const playable = hits.filter((h) => Boolean(h.previewUrl));
      return (
        (playable.length > 0 ? pickBestLiveTrackMatch(title, primaryArtist, playable, 28) : null) ??
        pickBestLiveTrackMatch(title, primaryArtist, hits, 28)
      );
    };

    let checked = false;
    const hits: LiveTrackHit[] = [];
    const deezer = await queryDeezer(searchTerm, limit, timeoutMs);
    if (deezer) {
      checked = true;
      hits.push(...deezer);
    }
    let best = pick(hits);

    if (!best?.previewUrl) {
      const country =
        langHint === 'Korean' || langHint === 'Chinese' || langHint === 'Japanese' ? 'US' : 'PH';
      const itunes = await queryItunes(searchTerm, limit, country, timeoutMs);
      if (itunes) {
        checked = true;
        hits.push(...itunes);
        best = pick(hits);
      }
    }

    if (best) setCachedTrack(cacheKey, best);
    return { hit: best, checked };
  }

  async function resolveVerifiedTrack(
    title: string,
    artist: string,
    langHint?: string,
    timeoutMs = 1800
  ): Promise<LiveTrackHit | null> {
    return (await resolveTrackDetailed(title, artist, langHint, timeoutMs)).hit;
  }

  async function searchLiveCatalog(query: string, limit = 10): Promise<LiveTrackHit[]> {
    if (config.nodeEnv === 'test') return [];
    const [itunesRes, deezerRes] = await Promise.allSettled([
      queryItunes(query, limit, 'PH'),
      queryDeezer(query, Math.min(limit, 8)),
    ]);
    const itunesHits = (itunesRes.status === 'fulfilled' ? itunesRes.value : null) ?? [];
    const deezerHits = (deezerRes.status === 'fulfilled' ? deezerRes.value : null) ?? [];

    // Interleave & dedupe so OPM, Western, Korean, Chinese & Japanese searches return rich results
    const seen = new Set<string>();
    const merged: LiveTrackHit[] = [];
    for (const hit of [...itunesHits, ...deezerHits]) {
      const key = `${normalizeTrackText(hit.title)}::${normalizeTrackText(hit.artist)}`;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(hit);
      if (merged.length >= limit) break;
    }
    return merged;
  }

  router.post('/recommend-songs', aiAuth, aiQuotaStep, aiLimiter, async (c) => {
    const rawBody = await readJsonBodySafe(c);
    const parsedBody = recommendSongsSchema.safeParse(rawBody ?? {});
    if (!parsedBody.success) {
      return c.json(
        {
          error: 'bad_request',
          message: 'Invalid song recommendation request.',
        },
        400
      );
    }

    const {
      content,
      mood,
      energy,
      themes,
      language,
      summary,
      songLanguagePreference,
      tasteProfile,
      likedSongs,
      dislikedSongs,
      skippedSongs,
      listeningTaste,
      excludeTitles,
    } = parsedBody.data;
    const effectiveEnergy: SongEnergy = energy ?? 'medium';
    const isWideMix = songLanguagePreference === 'All' || songLanguagePreference === 'Mixed';

    const cacheKey =
      excludeTitles.length === 0 && config.nodeEnv !== 'test'
        ? JSON.stringify({
            c: content.trim().slice(0, 400),
            m: mood,
            e: effectiveEnergy,
            p: songLanguagePreference,
            a: tasteProfile?.favoriteArtists ?? [],
            g: tasteProfile?.favoriteGenres ?? [],
            s: (tasteProfile?.favoriteSongs ?? []).slice(0, 8),
            d: dislikedSongs.length,
            k: skippedSongs.length,
            sp: (listeningTaste?.topArtists ?? []).slice(0, 5),
            l: likedSongs.length,
          })
        : '';

    if (cacheKey) {
      const cachedRec = songRecCache.get(cacheKey);
      if (cachedRec && cachedRec.expiresAt > Date.now()) {
        return c.json(cachedRec.payload, 200);
      }
    }

    const blockedTitles = new Set(
      [
        ...dislikedSongs.map((s) => normalizeTrackText(s.title)),
        ...excludeTitles.map((t) => normalizeTrackText(t)),
      ].filter(Boolean)
    );

    interface SongCandidate {
      title: string;
      artist: string;
      language: CatalogSong['language'];
      whyItFits: string;
      origin: CandidateOrigin;
      aiRank?: number;
      fromListeningPool?: boolean;
      isTrending?: boolean;
      album?: string;
      durationMs?: number;
      coverColor?: string;
    }

    const AI_CANDIDATE_COUNT = 12;
    const FINAL_SONG_COUNT = 6;

    const tasteSignals = buildTasteSignals({
      mood,
      likedSongs,
      dislikedSongs,
      skippedSongs,
      favoriteArtists: tasteProfile?.favoriteArtists,
      listening: listeningTaste,
    });

    let candidates: SongCandidate[] = [];
    let resolvedSummary = summary?.trim() || '';
    let source: 'groq' | 'gemini' | 'fallback_ai' | 'curated' = 'curated';

    // 1. Real-world candidates, fetched in parallel (each returns [] fast on failure):
    //    - Last.fm: mood/language tags + songs similar to ones you loved (or play most on Spotify)
    //    - Philippines Top Songs this week (Instagram-style popularity signal)
    const fetchExternal = config.nodeEnv !== 'test';
    const sameMoodSeeds = likedSongs
      .filter((s) => s.mood && s.mood.toLowerCase() === mood.toLowerCase())
      .slice(-2)
      .map((s) => ({ title: s.title, artist: s.artist }));
    const seeds =
      sameMoodSeeds.length > 0 ? sameMoodSeeds : (listeningTaste?.topTracks ?? []).slice(0, 2);
    const tags =
      fetchExternal && config.lastfmApiKey
        ? listeningPoolTags({
            mood: mood as DiaryMood,
            energy: effectiveEnergy,
            languagePreference: songLanguagePreference,
          })
        : [];
    const [trendingAll, ...lastfmPools] = await Promise.all([
      fetchExternal ? getTrendingPh() : Promise.resolve([] as TrendingTrack[]),
      ...tags.map((tag) => fetchTagTopTracks(config.lastfmApiKey, tag, 30)),
      ...(fetchExternal && config.lastfmApiKey
        ? seeds.map((seed) => fetchSimilarTracks(config.lastfmApiKey, seed, 15))
        : []),
    ]);
    const blockedSongKeys = new Set(dislikedSongs.map((d) => songKey(d.title, d.artist)));
    const listeningPool: PoolTrack[] = buildListeningPool(
      lastfmPools,
      blockedSongKeys,
      blockedTitles
    );
    const trending = trendingAll
      .filter((t) => isWideMix || t.language === 'Global' || t.language === songLanguagePreference)
      .filter(
        (t) =>
          !blockedSongKeys.has(songKey(t.title, t.artist)) &&
          !blockedTitles.has(normalizeTrackText(t.title))
      )
      .slice(0, 30);
    const trendingKeys = new Set(trending.map((t) => songKey(t.title, t.artist)));
    const poolKeys = new Set(listeningPool.map((t) => songKey(t.title, t.artist)));

    // 2. AI ranks AI_CANDIDATE_COUNT real songs for this entry (Gemini first, backup provider second)
    const favoriteArtists = tasteProfile?.favoriteArtists ?? [];
    const favoriteGenres = tasteProfile?.favoriteGenres ?? [];
    const favoriteSongs = tasteProfile?.favoriteSongs ?? [];
    const avoidVibes = tasteProfile?.avoidVibes ?? [];
    const personalContext = tasteProfile?.personalContext ?? '';

    const langInstruction = isWideMix
      ? 'GLOBAL WIDE MIX: blend songs across MULTIPLE languages, including OPM, English/Western, Korean (K-Pop/K-R&B/K-Indie/K-Drama OST), and Chinese (Mandopop/C-Indie) or Japanese tracks that truly match the vibe.'
      : songLanguagePreference === 'OPM'
        ? '100% OPM (Filipino artists).'
        : songLanguagePreference === 'Western'
          ? '100% English / Western artists.'
          : songLanguagePreference === 'Korean'
            ? '100% Korean artists (K-Pop, K-R&B, K-Indie, K-Drama OST).'
            : songLanguagePreference === 'Chinese'
              ? '100% Chinese / Mandopop / Taiwanese indie artists. Use common English/Pinyin + Chinese titles so iTunes/Deezer finds them easily.'
              : '100% Japanese artists (J-Pop, City Pop, Indie, Anime OST).';

    const sharedPromptLines = [
      `Detected Mood: ${mood} | Energy: ${effectiveEnergy}${language ? ` | Entry language: ${language}` : ''}`,
      themes.length > 0 ? `Detected Themes: ${themes.join(', ')}` : '',
      `Music scope: ${langInstruction}`,
      // Trending songs are NOT offered here: popularity pulled love songs into unrelated entries.
      // They have their own "Trending in PH" tab.
      listeningTaste &&
      (listeningTaste.topArtists.length > 0 || listeningTaste.topTracks.length > 0)
        ? `What this user actually plays on Spotify lately (taste hint, secondary to the entry): artists ${listeningTaste.topArtists
            .slice(0, 10)
            .join(', ')}; songs ${listeningTaste.topTracks
            .slice(0, 8)
            .map((t) => `${t.title} - ${t.artist}`)
            .join('; ')}`
        : '',
      listeningPool.length > 0
        ? `Candidate pool from real listener data (prefer songs from this pool whenever they truly fit; you may add others you are certain exist):\n${listeningPool
            .map((t) => `${t.title} - ${t.artist}`)
            .join('\n')}`
        : '',
      excludeTitles.length > 0 ? `Exclude already shown: ${excludeTitles.join(', ')}` : '',
      dislikedSongs.length > 0
        ? `NEVER suggest (disliked): ${dislikedSongs
            .slice(-12)
            .map((s) => `${s.title} - ${s.artist}`)
            .join('; ')}`
        : '',
      avoidVibes.length > 0 ? `Avoid vibes: ${avoidVibes.join(', ')}` : '',
      favoriteArtists.length > 0
        ? `Secondary taste hint (tie-breaker only): ${favoriteArtists.join(', ')}`
        : '',
      favoriteGenres.length > 0 ? `Secondary genre hint: ${favoriteGenres.join(', ')}` : '',
      favoriteSongs.length > 0
        ? `Secondary vibe reference: ${favoriteSongs.slice(0, 10).join('; ')}`
        : '',
      likedSongs.length > 0
        ? `Songs this user loved before (with the mood they were in): ${likedSongs
            .slice(-8)
            .map((s) => `${s.title} - ${s.artist}${s.mood ? ` (${s.mood})` : ''}`)
            .join('; ')}`
        : '',
    ].filter(Boolean);

    const songSystemPrompt = `You are a careful music curator. Recommend exactly ${AI_CANDIDATE_COUNT} REAL, widely-streamed studio songs for a private diary entry, ordered from BEST fit to weakest.
Rules:
0. First work out what the entry is ABOUT (work/OJT, school, family, friends, romance, health, money, self) and the exact feeling. Use love songs ONLY when the entry is about romance or someone the writer loves; never just because the mood is happy or sweet.
1. The entry's specific story and feelings come first. A song fits only if its actual lyrics and emotional arc match: relief or a kind boss/teacher -> songs about relief, gratitude, breathing easy; finishing a chapter or milestone -> songs about growth, pride, moving forward; burnout -> gentle grounding songs; celebration -> genuinely joyful songs; missing someone you love -> warm affectionate songs, NOT breakup songs.
2. Only name songs you are certain exist, with the exact official title and primary artist as listed on Apple Music/Deezer. If unsure a song exists, leave it out. No covers, karaoke, remixes or invented titles.
3. Taste hints are tie-breakers only. At most 2 songs per artist.
4. Follow the Music scope strictly.
5. whyItFits: under 100 characters, naming the feeling or moment in the entry that the song's lyrics match.
Return JSON: {"summary": string, "songs": [{"title", "artist", "language" (one of ${ALLOWED_CATALOG_LANGUAGES.join(', ')}), "whyItFits"}]}`;

    const acceptAiSongs = (rawSongs: unknown): SongCandidate[] => {
      if (!Array.isArray(rawSongs)) return [];
      const seen = new Set<string>();
      const out: SongCandidate[] = [];
      for (const raw of rawSongs) {
        const s = raw as {
          title?: unknown;
          artist?: unknown;
          language?: unknown;
          whyItFits?: unknown;
        };
        if (typeof s?.title !== 'string' || typeof s?.artist !== 'string') continue;
        const title = s.title.trim();
        const artist = s.artist.trim();
        const key = normalizeTrackText(title);
        if (!title || !artist || !key || seen.has(key) || blockedTitles.has(key)) continue;
        const rawLang = typeof s.language === 'string' ? s.language : 'Global';
        const safeLang = (ALLOWED_CATALOG_LANGUAGES as readonly string[]).includes(rawLang)
          ? (rawLang as CatalogSong['language'])
          : 'Global';
        const lang = safeLang === 'English' ? 'Western' : safeLang;
        if (!isWideMix && lang !== songLanguagePreference) continue;
        seen.add(key);
        out.push({
          title,
          artist,
          language: lang,
          whyItFits:
            typeof s.whyItFits === 'string' && s.whyItFits.trim()
              ? s.whyItFits.trim().slice(0, 150)
              : `Matches your ${mood.toLowerCase()} entry.`,
          origin: 'ai',
          aiRank: out.length,
          fromListeningPool: poolKeys.has(songKey(title, artist)),
          isTrending: trendingKeys.has(songKey(title, artist)),
        });
        if (out.length >= AI_CANDIDATE_COUNT) break;
      }
      return out;
    };

    // The full diary prompt, shared by Groq and Gemini (both may read the entry).
    const diaryPrompt = [
      content.trim()
        ? `PRIMARY - Diary entry (match songs specifically to what happened and how the writer feels):\n"${content.trim().slice(0, 1400)}"`
        : '',
      ...sharedPromptLines,
      personalContext ? `Optional background context: ${personalContext}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    // 1. Groq first: stronger free models, Zero Data Retention, no training on the entry.
    if (isFallbackLlmConfigured(config.groqLlm) && (content.trim().length > 0 || mood)) {
      const groq = await generateJsonWithFallbackProvider(config.groqLlm, {
        system: songSystemPrompt,
        user: diaryPrompt,
        temperature: 0.4,
        maxTokens: 1400,
        timeoutMs: 9000,
      });
      if (groq) {
        candidates = acceptAiSongs(groq.json.songs);
        if (candidates.length > 0) {
          source = 'groq';
          const groqSummary = groq.json.summary;
          if (!resolvedSummary && typeof groqSummary === 'string' && groqSummary.trim()) {
            resolvedSummary = groqSummary.trim().slice(0, 180);
          }
        }
      }
    }

    // 2. Gemini as the backup.
    const ai = getAiClient();
    if (
      candidates.length === 0 &&
      !c.req.raw.signal.aborted &&
      ai &&
      (content.trim().length > 0 || mood)
    ) {
      const songRecSchema = {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          songs: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                artist: { type: Type.STRING },
                language: { type: Type.STRING, enum: [...ALLOWED_CATALOG_LANGUAGES] },
                whyItFits: { type: Type.STRING },
              },
              required: ['title', 'artist', 'language', 'whyItFits'],
            },
          },
        },
        required: ['summary', 'songs'],
      };

      try {
        const { response } = await generateWithTimeoutAndFallback(
          ai,
          (model, abortSignal) => {
            const thinkingConfig = getThinkingConfigForModel(model);
            return {
              model,
              contents: diaryPrompt,
              config: {
                abortSignal,
                maxOutputTokens: 2400,
                temperature: 0.4,
                systemInstruction: songSystemPrompt,
                responseMimeType: 'application/json',
                responseSchema: songRecSchema,
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            };
          },
          c.req.raw.signal,
          // Song knowledge is much better on the main model; give it time before the lite one.
          { totalTimeoutMs: 13000, hedgeDelayMs: 8000 }
        );
        const aiJson = JSON.parse((response.text || '{}').trim()) as {
          summary?: string;
          songs?: unknown;
        };
        candidates = acceptAiSongs(aiJson.songs);
        if (candidates.length > 0) {
          source = 'gemini';
          if (!resolvedSummary && typeof aiJson.summary === 'string' && aiJson.summary.trim()) {
            resolvedSummary = aiJson.summary.trim().slice(0, 180);
          }
        }
      } catch {
        // Fall through to the backup provider, then curated songs
      }
    }

    if (
      candidates.length === 0 &&
      !c.req.raw.signal.aborted &&
      (summary?.trim() || themes.length > 0 || mood)
    ) {
      // 3. Privacy: the generic backup provider only sees mood, themes and the short summary,
      //    never the diary text.
      const fallbackPrompt = [
        summary?.trim() ? `Entry summary (no raw text shared): ${summary.trim()}` : '',
        ...sharedPromptLines,
      ]
        .filter(Boolean)
        .join('\n');
      const fallback = await generateJsonWithFallbackProvider(config.fallbackLlm, {
        system: songSystemPrompt,
        user: fallbackPrompt,
        temperature: 0.4,
        maxTokens: 1400,
        timeoutMs: 7000,
      });
      if (fallback) {
        candidates = acceptAiSongs(fallback.json.songs);
        if (candidates.length > 0) {
          source = 'fallback_ai';
          const fbSummary = fallback.json.summary;
          if (!resolvedSummary && typeof fbSummary === 'string' && fbSummary.trim()) {
            resolvedSummary = fbSummary.trim().slice(0, 180);
          }
        }
      }
    }

    // 4. Hand-picked real songs as backup candidates (never invented, so never dropped)
    const curated = pickCuratedRealSongs({
      mood: mood as DiaryMood,
      energy: effectiveEnergy,
      content,
      themes,
      languagePreference: songLanguagePreference,
      detectedLanguage: language,
      limit: 8,
      favoriteArtists: tasteProfile?.favoriteArtists,
      favoriteGenres: tasteProfile?.favoriteGenres,
      likedSongs,
      dislikedSongs,
      excludeTitles,
    });
    for (const c of curated) {
      const normTitle = normalizeTrackText(c.title);
      if (blockedTitles.has(normTitle)) continue;
      if (candidates.some((existing) => normalizeTrackText(existing.title) === normTitle)) continue;
      candidates.push({
        title: c.title,
        artist: c.artist,
        language: c.language,
        whyItFits: c.whyItFits,
        origin: 'curated',
        album: c.album,
        durationMs: c.durationMs,
        coverColor: c.coverColor,
      });
    }

    // 5. Verify every candidate against iTunes + Deezer in parallel
    const resolved = await Promise.all(
      candidates.map(async (cand, idx) => {
        const { hit: best, checked } = await resolveTrackDetailed(
          cand.title,
          cand.artist,
          cand.language
        );
        const coverColor = cand.coverColor || SONG_SWATCHES[idx % SONG_SWATCHES.length];
        const song: CatalogSong = best
          ? {
              id: best.id,
              title: best.title,
              artist: best.artist,
              album: best.album,
              durationMs: best.durationMs,
              energy: effectiveEnergy,
              moods: [mood as DiaryMood],
              language: cand.language,
              whyItFits: cand.whyItFits,
              coverColor,
              previewUrl: best.previewUrl,
              artworkUrl: best.artworkUrl,
              externalUrl: best.externalUrl,
              provider: best.provider,
            }
          : {
              id: `curated-${idx}-${cand.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
              title: cand.title,
              artist: cand.artist,
              album: cand.album || 'Single',
              durationMs: cand.durationMs || 215000,
              energy: effectiveEnergy,
              moods: [mood as DiaryMood],
              language: cand.language,
              whyItFits: cand.whyItFits,
              coverColor,
              previewUrl: null,
              artworkUrl: null,
              externalUrl: buildSpotifySearchUrl(cand.title, cand.artist),
              provider: 'curated',
            };
        return {
          song,
          verified: Boolean(best),
          checked,
          origin: cand.origin,
          aiRank: cand.aiRank,
          fromListeningPool: cand.fromListeningPool,
          isTrending: cand.isTrending,
          hasPreview: Boolean(best?.previewUrl),
          title: song.title,
          artist: song.artist,
        };
      })
    );

    // 6. Drop AI songs only when a catalog answered and didn't have them (likely invented).
    //    A lookup that failed or was rate-limited says nothing about the song, so it stays.
    const trustworthy = resolved.filter((r) => r.origin === 'curated' || r.verified || !r.checked);

    // 7. Rank by AI fit + real listening data + your own likes/skips/dislikes, max 2 per artist
    const ranked = rankSongs(trustworthy, tasteSignals, {
      limit: FINAL_SONG_COUNT,
      maxPerArtist: 2,
    });
    const finalSongs: CatalogSong[] = ranked.map((r) => r.song);

    console.info('[Chestlist][AI]', {
      feature: 'recommend_songs',
      source,
      aiCandidates: candidates.filter((c) => c.origin === 'ai').length,
      fromListeningPool: candidates.filter((c) => c.fromListeningPool).length,
      trending: candidates.filter((c) => c.isTrending).length,
      spotifyTaste: Boolean(listeningTaste?.topArtists.length),
      droppedNotFound: resolved.length - trustworthy.length,
      keptUnchecked: resolved.filter((r) => r.origin === 'ai' && !r.verified && !r.checked).length,
      aiInFinal: ranked.filter((r) => r.origin === 'ai').length,
    });

    const payload = {
      songs: finalSongs,
      summary:
        resolvedSummary ||
        `Real songs hand-picked for your ${mood.toLowerCase()} diary reflection.`,
      source,
      personalized: Boolean(
        (tasteProfile?.favoriteArtists?.length ?? 0) > 0 ||
        (tasteProfile?.favoriteGenres?.length ?? 0) > 0 ||
        (tasteProfile?.favoriteSongs?.length ?? 0) > 0 ||
        likedSongs.length > 0
      ),
    };

    if (cacheKey) {
      if (songRecCache.size >= 100) {
        const oldest = songRecCache.keys().next().value;
        if (oldest) songRecCache.delete(oldest);
      }
      songRecCache.set(cacheKey, { payload, expiresAt: Date.now() + REC_CACHE_TTL_MS });
    }

    return c.json(payload, 200);
  });

  router.get('/trending-songs', aiGuard, async (c) => {
    const tracks = config.nodeEnv === 'test' ? [] : await getTrendingPh();
    const songs: CatalogSong[] = tracks.map((t, idx) => ({
      id: `itunes-${t.appleId}`,
      title: t.title,
      artist: t.artist,
      album: t.album || 'Single',
      durationMs: t.durationMs || 210000,
      energy: 'medium',
      moods: [],
      language: t.language,
      whyItFits: `#${t.rank} in the Philippines this week`,
      coverColor: SONG_SWATCHES[idx % SONG_SWATCHES.length],
      previewUrl: t.previewUrl,
      artworkUrl: t.artworkUrl,
      externalUrl: t.url || buildSpotifySearchUrl(t.title, t.artist),
      provider: 'itunes',
    }));
    return c.json({ songs, updatedAt: Date.now() }, 200);
  });

  router.get('/search-songs', aiGuard, async (c) => {
    const q = (c.req.query('q') ?? '').trim().slice(0, 120);
    if (!q) {
      return c.json({ songs: [...CURATED_REAL_SONGS.slice(0, 8)] }, 200);
    }

    const liveHits = await searchLiveCatalog(q, 10);
    if (liveHits.length > 0) {
      const mapped: CatalogSong[] = liveHits.map((hit, idx) => ({
        id: hit.id,
        title: hit.title,
        artist: hit.artist,
        album: hit.album,
        durationMs: hit.durationMs,
        energy: 'medium',
        moods: ['Calm'],
        language: 'Global',
        whyItFits: 'Live catalog match — tap play to preview or + to attach.',
        coverColor: SONG_SWATCHES[idx % SONG_SWATCHES.length],
        previewUrl: hit.previewUrl,
        artworkUrl: hit.artworkUrl,
        externalUrl: hit.externalUrl,
        provider: hit.provider,
      }));
      return c.json({ songs: mapped }, 200);
    }

    const lower = q.toLowerCase();
    const localMatches = CURATED_REAL_SONGS.filter(
      (s) =>
        s.title.toLowerCase().includes(lower) ||
        s.artist.toLowerCase().includes(lower) ||
        s.album.toLowerCase().includes(lower)
    );
    return c.json({ songs: localMatches }, 200);
  });

  // 24-hour LRU cache for song lyrics (LRCLIB — free public synced & plain lyrics)
  const lyricsCache = new Map<string, { result: SongLyricsResult; expiresAt: number }>();
  const LYRICS_CACHE_MAX = 400;

  interface LrcLibRecord {
    trackName?: string;
    artistName?: string;
    duration?: number;
    syncedLyrics?: string | null;
    plainLyrics?: string | null;
  }

  function parseLrcLibRecord(rec: LrcLibRecord): SongLyricsResult | null {
    const syncedRaw = typeof rec.syncedLyrics === 'string' ? rec.syncedLyrics.trim() : '';
    const plainRaw = typeof rec.plainLyrics === 'string' ? rec.plainLyrics.trim() : '';
    const durationSec =
      typeof rec.duration === 'number' && Number.isFinite(rec.duration) && rec.duration > 0
        ? Math.round(rec.duration)
        : null;

    if (syncedRaw) {
      const lines = parseLrcLyrics(syncedRaw);
      if (lines.length > 0) {
        return { synced: true, lines, durationSec, source: 'lrclib' };
      }
    }
    if (plainRaw) {
      const lines = parsePlainLyrics(plainRaw);
      if (lines.length > 0) {
        return { synced: false, lines, durationSec, source: 'lrclib' };
      }
    }
    return null;
  }

  async function fetchLyricsFromLrcLib(
    title: string,
    artist: string,
    album?: string
  ): Promise<SongLyricsResult> {
    const empty: SongLyricsResult = { synced: false, lines: [], durationSec: null, source: 'none' };
    if (config.nodeEnv === 'test') return empty;

    const cacheKey = `${normalizeTrackText(title)}::${normalizeTrackText(artist)}`;
    const cached = lyricsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }

    const headers = { 'User-Agent': 'Chestlist/4.0 (Personal Diary Music Companion)' };

    const saveCache = (result: SongLyricsResult) => {
      if (lyricsCache.size >= LYRICS_CACHE_MAX) {
        const oldest = lyricsCache.keys().next().value;
        if (oldest) lyricsCache.delete(oldest);
      }
      lyricsCache.set(cacheKey, { result, expiresAt: Date.now() + TRACK_CACHE_TTL_MS });
    };

    try {
      // 1. Exact lookup first (fastest & cleanest)
      const params = new URLSearchParams({ track_name: title, artist_name: artist });
      if (album && album.toLowerCase() !== 'single') params.set('album_name', album);
      const exactRes = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
        headers,
        signal: AbortSignal.timeout(2400),
      });
      if (exactRes.ok) {
        const rec = (await exactRes.json()) as LrcLibRecord;
        const parsed = parseLrcLibRecord(rec);
        if (parsed) {
          saveCache(parsed);
          return parsed;
        }
      }
    } catch {
      // fall through to search endpoint
    }

    try {
      // 2. Fuzzy search fallback (handles feat./remastered/translated titles across OPM/K-Pop/C-Pop/J-Pop)
      const cleanTitle = normalizeTrackText(title) || title;
      const cleanArtist = normalizeTrackText(artist) || artist;
      const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`.trim())}`;
      const searchRes = await fetch(searchUrl, {
        headers,
        signal: AbortSignal.timeout(2600),
      });
      if (searchRes.ok) {
        const hits = (await searchRes.json()) as LrcLibRecord[];
        if (Array.isArray(hits) && hits.length > 0) {
          // Prefer entries with synced lyrics whose title & artist match closely
          const ranked = hits
            .map((h) => {
              const normHTitle = normalizeTrackText(h.trackName || '');
              const normHArtist = normalizeTrackText(h.artistName || '');
              let score = 0;
              if (normHTitle === cleanTitle) score += 40;
              else if (normHTitle.includes(cleanTitle) || cleanTitle.includes(normHTitle))
                score += 20;
              if (
                normHArtist === cleanArtist ||
                normHArtist.includes(cleanArtist) ||
                cleanArtist.includes(normHArtist)
              ) {
                score += 35;
              }
              if (h.syncedLyrics) score += 15;
              else if (h.plainLyrics) score += 5;
              return { h, score };
            })
            .filter((item) => item.score >= 25)
            .sort((a, b) => b.score - a.score);

          for (const item of ranked) {
            const parsed = parseLrcLibRecord(item.h);
            if (parsed) {
              saveCache(parsed);
              return parsed;
            }
          }
        }
      }
    } catch {
      // ignore network / timeout gracefully
    }

    saveCache(empty);
    return empty;
  }

  router.get('/song-lyrics', aiGuard, async (c) => {
    const title = (c.req.query('title') ?? '').trim().slice(0, 140);
    const artist = (c.req.query('artist') ?? '').trim().slice(0, 140);
    const rawAlbum = (c.req.query('album') ?? '').trim().slice(0, 140);
    const album = rawAlbum || undefined;

    if (!title || !artist) {
      return c.json(
        {
          error: 'bad_request',
          message: 'Song title and artist are required.',
        },
        400
      );
    }

    const result = await fetchLyricsFromLrcLib(title, artist, album);
    return c.json(result, 200);
  });

  router.get('/song-preview', aiGuard, async (c) => {
    const title = (c.req.query('title') ?? '').trim().slice(0, 140);
    const artist = (c.req.query('artist') ?? '').trim().slice(0, 140);

    if (!title || !artist) {
      return c.json(
        {
          error: 'bad_request',
          message: 'Song title and artist are required.',
        },
        400
      );
    }

    const best = await resolveVerifiedTrack(title, artist, undefined, 3200);
    return c.json(
      {
        previewUrl: best?.previewUrl ?? null,
        artworkUrl: best?.artworkUrl ?? null,
        externalUrl: best?.externalUrl ?? null,
        durationMs: best?.durationMs ?? null,
        provider: best?.provider ?? null,
      },
      200
    );
  });

  return router;
}
