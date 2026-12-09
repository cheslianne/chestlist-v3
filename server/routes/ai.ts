import { Router, type Request, type RequestHandler, type Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import type { ServerConfig } from '../config.ts';
import { classifyExpenseLocally } from '../../src/domain/categorizer.ts';

const PRIMARY_HEDGE_DELAY_MS = 1900;
const DEFAULT_TOTAL_TIMEOUT_MS = 7800;
const RETRY_TOTAL_TIMEOUT_MS = 11600;
const NOTE_ATTEMPT_TIMEOUT_MS = 10000;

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
  })
  .transform((val) => ({
    content: (val.content ?? val.text ?? '').trim().slice(0, 4000),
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

export function createAiRouter(options: {
  config: ServerConfig;
  aiLimiter: RequestHandler;
  authGuard?: RequestHandler;
}): Router {
  const { config, aiLimiter, authGuard } = options;
  const router = Router();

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
    res: Response,
    opts?: { totalTimeoutMs?: number; hedgeDelayMs?: number }
  ) {
    const totalTimeoutMs = opts?.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
    const hedgeDelayMs = opts?.hedgeDelayMs ?? PRIMARY_HEDGE_DELAY_MS;
    const primaryModel = config.geminiPrimaryModel;
    const secondaryModel = config.geminiSecondaryModel;
    const canFallback = secondaryModel !== primaryModel;

    type GenResponse = Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;
    type LaunchResult = { ok: true; response: GenResponse; err?: never } | { ok: false; response?: never; err: unknown };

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
        res.off('close', onClose);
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

      const onClose = () => {
        if (!res.writableEnded) {
          clientClosed = true;
          const closeErr = new Error('Client disconnected');
          closeErr.name = 'AbortError';
          finishError(closeErr);
        }
      };
      res.on('close', onClose);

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
        if (classified.code === 'quota_exceeded' || classified.code === 'invalid_key') {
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

  const guards: RequestHandler[] = [aiLimiter];
  if (authGuard) guards.unshift(authGuard);

  router.post('/categorize-expense', ...guards, async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const parsedBody = categorizeBodySchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({
        error: 'bad_request',
        message: 'Description and categories are required.',
      });
      return;
    }

    const { description, merchant, amountCentavos, useSubcategories, isRetry, categories } =
      parsedBody.data;

    const tryLocalFallback = () =>
      classifyExpenseLocally({
        description,
        merchant,
        useSubcategories,
        categories,
      });

    const ai = getAiClient();
    if (!ai) {
      const localMatch = tryLocalFallback();
      if (localMatch) {
        res.status(200).json({
          category: localMatch.categoryKey,
          category_confidence: localMatch.categoryConfidence,
          subcategory: localMatch.subcategoryKey,
          subcategory_confidence: localMatch.subcategoryConfidence,
          new_subcategory_suggestion: null,
          source: 'smart_local',
        });
        return;
      }
      res.status(503).json({
        error: 'missing_api_key',
        message: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const categoryKeys = categories.map((c) => c.key);
    const categoryListText = categories
      .map((c) => {
        if (!useSubcategories || c.subcategories.length === 0) return `- ${c.key} (${c.label})`;
        const subsText = c.subcategories.map((s) => `${s.key} (${s.label})`).join(', ');
        return `- ${c.key} (${c.label}): [${subsText}]`;
      })
      .join('\n');

    const promptParts: string[] = [`Expense description: "${description}"`];
    if (merchant) promptParts.push(`Merchant: "${merchant}"`);
    if (amountCentavos && amountCentavos > 0) {
      promptParts.push(`Amount: PHP ${(amountCentavos / 100).toFixed(2)}`);
    }
    promptParts.push(`Subcategories enabled: ${useSubcategories ? 'yes' : 'no'}`);
    promptParts.push(`Available categories and subcategories:\n${categoryListText}`);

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
            contents: promptParts.join('\n'),
            config: {
              abortSignal,
              systemInstruction: CATEGORIZE_SYSTEM_PROMPT,
              responseMimeType: 'application/json',
              responseSchema,
              ...(thinkingConfig ? { thinkingConfig } : {}),
            },
          };
        },
        res,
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

      if (!parsed || typeof parsed !== 'object') {
        const localMatch = tryLocalFallback();
        if (localMatch) {
          res.status(200).json({
            category: localMatch.categoryKey,
            category_confidence: localMatch.categoryConfidence,
            subcategory: localMatch.subcategoryKey,
            subcategory_confidence: localMatch.subcategoryConfidence,
            new_subcategory_suggestion: null,
            source: 'smart_local',
          });
          return;
        }
        res.status(502).json({
          error: 'bad_response',
          message: 'Invalid JSON returned from AI model.',
        });
        return;
      }

      const rawCat = typeof parsed.category === 'string' ? parsed.category.trim() : '';
      const matchedCat =
        categories.find((c) => c.key.toLowerCase() === rawCat.toLowerCase()) ||
        categories.find((c) => c.label.toLowerCase() === rawCat.toLowerCase());

      if (!matchedCat) {
        const localMatch = tryLocalFallback();
        if (localMatch) {
          res.status(200).json({
            category: localMatch.categoryKey,
            category_confidence: localMatch.categoryConfidence,
            subcategory: localMatch.subcategoryKey,
            subcategory_confidence: localMatch.subcategoryConfidence,
            new_subcategory_suggestion: null,
            source: 'smart_local',
          });
          return;
        }
        res.status(200).json({
          category: null,
          category_confidence: 0,
          subcategory: null,
          subcategory_confidence: 0,
          new_subcategory_suggestion: null,
        });
        return;
      }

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
        latencyMs: Date.now() - startedAt,
        status: 'ok',
      });

      res.status(200).json({
        category: matchedCat.key,
        category_confidence: clampConfidence(parsed.category_confidence),
        subcategory: validatedSubcategoryKey,
        subcategory_confidence: subcategoryConfidence,
        new_subcategory_suggestion: null,
        source: 'gemini',
      });
    } catch (err) {
      const classified = classifyGeminiError(err);
      console.warn('[Chestlist][AI] Gemini categorize fallback triggered:', {
        code: classified.code,
        status: classified.status,
        primaryModel: config.geminiPrimaryModel,
      });
      const localMatch = tryLocalFallback();
      if (localMatch) {
        res.status(200).json({
          category: localMatch.categoryKey,
          category_confidence: localMatch.categoryConfidence,
          subcategory: localMatch.subcategoryKey,
          subcategory_confidence: localMatch.subcategoryConfidence,
          new_subcategory_suggestion: null,
          source: 'smart_local',
        });
        return;
      }
      res.status(classified.status).json({
        error: classified.code,
        message: classified.message,
      });
    }
  });

  router.post('/analyze-note', ...guards, async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const parsedBody = analyzeNoteBodySchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({
        error: 'bad_request',
        message: 'Diary note content is required.',
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'missing_api_key',
        message: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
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
          const thinkingConfig = getThinkingConfigForModel(model);
          return {
            model,
            contents: `Diary entry:\n"${parsedBody.data.content}"`,
            config: {
              abortSignal,
              systemInstruction:
                'You read a personal diary entry from a Filipino student or young adult (English, Tagalog, or Taglish). Identify the primary mood from the allowed enum, detect the language, estimate energy (low/medium/high), extract 1-3 short themes, and write one warm, concise reflection sentence. Return JSON only.',
              responseMimeType: 'application/json',
              responseSchema: analyzeSchema,
              ...(thinkingConfig ? { thinkingConfig } : {}),
            },
          };
        },
        res,
        {
          totalTimeoutMs: NOTE_ATTEMPT_TIMEOUT_MS,
          hedgeDelayMs: 3500,
        }
      );

      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
      } catch {
        parsed = null;
      }

      if (!parsed || typeof parsed !== 'object') {
        res.status(502).json({
          error: 'bad_response',
          message: 'Invalid JSON returned from AI model.',
        });
        return;
      }

      console.info('[Chestlist][AI]', {
        feature: 'analyze_note',
        model: usedModel,
        latencyMs: Date.now() - startedAt,
        status: 'ok',
      });

      const moodStr = typeof parsed.mood === 'string' ? parsed.mood : '';
      const langStr = typeof parsed.language === 'string' ? parsed.language : '';
      const energyStr = typeof parsed.energy === 'string' ? parsed.energy : '';

      res.status(200).json({
        mood: (ALLOWED_MOODS as readonly string[]).includes(moodStr) ? moodStr : 'Calm',
        language: ['English', 'Tagalog', 'Taglish'].includes(langStr) ? langStr : 'English',
        summary: typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 180) : '',
        energy: ['low', 'medium', 'high'].includes(energyStr) ? energyStr : 'medium',
        themes: Array.isArray(parsed.themes)
          ? parsed.themes.filter((t): t is string => typeof t === 'string').slice(0, 3)
          : [],
      });
    } catch (err) {
      const classified = classifyGeminiError(err);
      console.warn('[Chestlist][AI] Gemini analyze-note failed:', {
        code: classified.code,
        status: classified.status,
        primaryModel: config.geminiPrimaryModel,
      });
      res.status(classified.status).json({
        error: classified.code,
        message: classified.message,
      });
    }
  });

  return router;
}
