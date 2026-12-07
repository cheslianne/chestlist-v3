import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const PRIMARY_MODEL_NAME = (process.env.GEMINI_MODEL || '').trim() || 'gemini-3.1-flash-lite';
const SECONDARY_MODEL_NAME =
  PRIMARY_MODEL_NAME === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
const PRIMARY_HEDGE_DELAY_MS = 1900;
const DEFAULT_TOTAL_TIMEOUT_MS = 7800;
const RETRY_TOTAL_TIMEOUT_MS = 11600;
const NOTE_ATTEMPT_TIMEOUT_MS = 10000;

const CATEGORIZE_SYSTEM_PROMPT = `You classify one personal expense for a Filipino student. Choose the best PRIMARY category, then the best SUBCATEGORY under it, using ONLY the provided list. The text may be English, Tagalog, Taglish or a Filipino dish, brand, place or app name, so use your general knowledge of Philippine food, brands, transport and culture to infer the type of expense even if you have never seen the exact words. Philippine ride-hailing, motorcycle taxi, and courier/delivery apps such as Angkas, JoyRide, Move It, Grab, InDrive (or "in drive"), and Lalamove are all under the 'transport' category whenever 'transport' is in the provided list (choose 'motor_taxi' for Angkas/JoyRide/Move It, 'grab_taxi' for Grab/InDrive/in drive, or null if no transport subcategory fits). Use the amount as a hint if given (for example a small amount is more likely a meal or fare). If a name could mean more than one thing (for example 'Bicol Express' could be a dish or a train), choose the most likely one and lower the confidence. If no subcategory fits, return null. If you cannot tell, return 'others' with low confidence. Reply with JSON only. Never invent a category or subcategory key.`;

interface SubcategoryPayload {
  key: string;
  label: string;
}

interface CategoryPayload {
  key: string;
  label: string;
  subcategories?: SubcategoryPayload[];
}

interface CategorizeRequestBody {
  description?: string;
  merchant?: string | null;
  amountCentavos?: number | null;
  useSubcategories?: boolean;
  isRetry?: boolean;
  categories?: CategoryPayload[];
}

type ServerAiErrorCode =
  | 'missing_api_key'
  | 'invalid_key'
  | 'invalid_model'
  | 'quota_exceeded'
  | 'timeout'
  | 'bad_response'
  | 'server_error';

let cachedAiClient: GoogleGenAI | null = null;
let cachedAiKey: string | null = null;

function isGeminiKeyConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY;
  return Boolean(apiKey && apiKey.trim().length > 0);
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    cachedAiClient = null;
    cachedAiKey = null;
    return null;
  }
  const trimmed = apiKey.trim();
  if (!cachedAiClient || cachedAiKey !== trimmed) {
    cachedAiKey = trimmed;
    cachedAiClient = new GoogleGenAI({
      apiKey: trimmed,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
        retryOptions: {
          attempts: 1,
        },
      },
    });
  }
  return cachedAiClient;
}

function getThinkingConfigForModel(model: string) {
  if (model === 'gemini-3.1-flash-lite') {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  return { thinkingLevel: ThinkingLevel.LOW };
}

function classifyGeminiError(err: any): {
  status: number;
  code: ServerAiErrorCode;
  message: string;
} {
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const lower = rawMsg.toLowerCase();
  const rawStatus =
    typeof err?.status === 'number'
      ? err.status
      : typeof err?.code === 'number'
      ? err.code
      : undefined;

  if (
    err?.name === 'AbortError' ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('deadline_exceeded') ||
    rawStatus === 504
  ) {
    return {
      status: 504,
      code: 'timeout',
      message: 'AI request timed out.',
    };
  }

  if (
    rawStatus === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return {
      status: 429,
      code: 'quota_exceeded',
      message: 'AI rate limit or quota exceeded.',
    };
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
    lower.includes('is not found for api version') ||
    (lower.includes('model') &&
      (lower.includes('not found') ||
        lower.includes('unsupported') ||
        lower.includes('not supported') ||
        lower.includes('invalid')))
  ) {
    return {
      status: 502,
      code: 'invalid_model',
      message: 'Requested Gemini model is unavailable or unsupported.',
    };
  }

  return {
    status: 502,
    code: 'server_error',
    message: 'AI categorization service failed.',
  };
}

async function generateWithTimeoutAndFallback(
  ai: GoogleGenAI,
  buildParams: (
    model: string,
    abortSignal: AbortSignal
  ) => Parameters<GoogleGenAI['models']['generateContent']>[0],
  res?: Response,
  options?: { totalTimeoutMs?: number; hedgeDelayMs?: number }
) {
  const totalTimeoutMs = options?.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
  const hedgeDelayMs = options?.hedgeDelayMs ?? PRIMARY_HEDGE_DELAY_MS;
  const canFallback = SECONDARY_MODEL_NAME !== PRIMARY_MODEL_NAME;

  return new Promise<{ response: any; model: string }>((resolve, reject) => {
    let settled = false;
    let clientClosed = false;
    let totalTimedOut = false;

    const controllers = new Set<AbortController>();
    let hedgeTimer: ReturnType<typeof setTimeout> | null = null;
    let totalTimer: ReturnType<typeof setTimeout> | null = null;

    let primaryDone = false;
    let fallbackStarted = false;
    let fallbackDone = !canFallback;
    let primaryError: any = null;
    let fallbackError: any = null;

    const cleanup = () => {
      if (hedgeTimer) {
        clearTimeout(hedgeTimer);
        hedgeTimer = null;
      }
      if (totalTimer) {
        clearTimeout(totalTimer);
        totalTimer = null;
      }
      res?.off('close', onClose);
      for (const ctrl of controllers) {
        if (!ctrl.signal.aborted) {
          ctrl.abort();
        }
      }
      controllers.clear();
    };

    const finishSuccess = (response: any, model: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ response, model });
    };

    const finishError = (err: any) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onClose = () => {
      if (res && !res.writableEnded) {
        clientClosed = true;
        const closeErr = new Error('Client disconnected');
        closeErr.name = 'AbortError';
        finishError(closeErr);
      }
    };
    res?.on('close', onClose);

    totalTimer = setTimeout(() => {
      totalTimedOut = true;
      const timeoutErr = new Error('AI request timed out');
      timeoutErr.name = 'AbortError';
      finishError(timeoutErr);
    }, totalTimeoutMs);

    const launchModel = (model: string): Promise<{ ok: true; response: any } | { ok: false; err: any }> => {
      const ctrl = new AbortController();
      controllers.add(ctrl);
      return ai.models
        .generateContent(buildParams(model, ctrl.signal))
        .then((response) => ({ ok: true as const, response }))
        .catch((err) => ({ ok: false as const, err }))
        .finally(() => {
          controllers.delete(ctrl);
        });
    };

    const startFallback = (reason: string) => {
      if (!canFallback || fallbackStarted || settled || clientClosed || totalTimedOut) return;
      fallbackStarted = true;
      fallbackDone = false;
      if (hedgeTimer) {
        clearTimeout(hedgeTimer);
        hedgeTimer = null;
      }
      console.warn('[Chestlist][AI] Launching fallback model:', {
        primaryModel: PRIMARY_MODEL_NAME,
        fallbackModel: SECONDARY_MODEL_NAME,
        reason,
      });
      void launchModel(SECONDARY_MODEL_NAME).then((result) => {
        fallbackDone = true;
        if (settled) return;
        if (result.ok) {
          finishSuccess(result.response, SECONDARY_MODEL_NAME);
          return;
        }
        fallbackError = result.err;
        if (primaryDone) {
          finishError(primaryError || fallbackError);
        }
      });
    };

    if (canFallback && hedgeDelayMs > 0 && hedgeDelayMs < totalTimeoutMs) {
      hedgeTimer = setTimeout(() => {
        startFallback(`primary exceeded ${hedgeDelayMs}ms`);
      }, hedgeDelayMs);
    }

    void launchModel(PRIMARY_MODEL_NAME).then((result) => {
      primaryDone = true;
      if (settled) return;
      if (result.ok) {
        finishSuccess(result.response, PRIMARY_MODEL_NAME);
        return;
      }
      primaryError = result.err;
      const classified = classifyGeminiError(primaryError);
      const shouldFailFast =
        classified.code === 'quota_exceeded' || classified.code === 'invalid_key';
      if (shouldFailFast) {
        finishError(primaryError);
        return;
      }
      if (canFallback && !fallbackStarted) {
        startFallback(classified.code);
        return;
      }
      if (fallbackDone) {
        finishError(fallbackError || primaryError);
      }
    });
  });
}

function clampConfidence(val: unknown): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1, num));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: isGeminiKeyConfigured(),
      model: PRIMARY_MODEL_NAME,
      fallbackModel: SECONDARY_MODEL_NAME,
    });
  });

  app.post('/api/categorize-expense', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const isProd = process.env.NODE_ENV === 'production';
    const body = (req.body || {}) as CategorizeRequestBody;
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 240) : '';
    const merchant = typeof body.merchant === 'string' ? body.merchant.trim().slice(0, 120) : '';
    const amountCentavos =
      typeof body.amountCentavos === 'number' && Number.isFinite(body.amountCentavos)
        ? Math.max(0, Math.round(body.amountCentavos))
        : null;
    const useSubcategories = body.useSubcategories !== false;
    const rawCategories = Array.isArray(body.categories) ? body.categories : [];

    const categories: Array<{
      key: string;
      label: string;
      subcategories: Array<{ key: string; label: string }>;
    }> = rawCategories
      .filter((c) => c && typeof c.key === 'string' && typeof c.label === 'string' && c.key.trim() && c.label.trim())
      .slice(0, 60)
      .map((c) => ({
        key: c.key.trim().slice(0, 64),
        label: c.label.trim().slice(0, 64),
        subcategories: useSubcategories && Array.isArray(c.subcategories)
          ? c.subcategories
              .filter((s) => s && typeof s.key === 'string' && typeof s.label === 'string' && s.key.trim() && s.label.trim())
              .slice(0, 40)
              .map((s) => ({
                key: s.key.trim().slice(0, 64),
                label: s.label.trim().slice(0, 40),
              }))
          : [],
      }));

    if (!description || categories.length === 0) {
      res.status(400).json({
        error: 'bad_request',
        message: 'Description and categories are required.',
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      console.error('[Chestlist][AI]', {
        feature: 'categorize_expense',
        model: PRIMARY_MODEL_NAME,
        promptTokens: 0,
        candidateTokens: 0,
        totalTokens: 0,
        latencyMs: Date.now() - startedAt,
        status: 'missing_api_key',
      });
      res.status(503).json({
        error: 'missing_api_key',
        message: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const categoryKeys = categories.map((c) => c.key);

    const categoryListText = categories
      .map((c) => {
        if (!useSubcategories || c.subcategories.length === 0) {
          return `- ${c.key} (${c.label})`;
        }
        const subsText = c.subcategories.map((s) => `${s.key} (${s.label})`).join(', ');
        return `- ${c.key} (${c.label}): [${subsText}]`;
      })
      .join('\n');

    const promptParts: string[] = [`Expense description: "${description}"`];
    if (merchant) {
      promptParts.push(`Merchant: "${merchant}"`);
    }
    if (amountCentavos !== null && amountCentavos > 0) {
      promptParts.push(`Amount: PHP ${(amountCentavos / 100).toFixed(2)}`);
    }
    promptParts.push(`Subcategories enabled: ${useSubcategories ? 'yes' : 'no'}`);
    promptParts.push(`Available categories and subcategories:\n${categoryListText}`);

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          enum: categoryKeys,
          description: 'Exact key of the chosen primary category from the provided list.',
        },
        category_confidence: {
          type: Type.NUMBER,
          description: 'Confidence score between 0.0 and 1.0 for the primary category.',
        },
        subcategory: {
          type: Type.STRING,
          nullable: true,
          description: useSubcategories
            ? 'Exact key of a subcategory under the chosen primary category from the provided list, or null if none fits.'
            : 'Must be null when subcategories are disabled.',
        },
        subcategory_confidence: {
          type: Type.NUMBER,
          description: 'Confidence score between 0.0 and 1.0 for the subcategory, or 0.0 if null.',
        },
      },
      required: [
        'category',
        'category_confidence',
        'subcategory',
        'subcategory_confidence',
      ],
    };

    try {
      const { response, model: usedModel } = await generateWithTimeoutAndFallback(
        ai,
        (model, abortSignal) => ({
          model,
          contents: promptParts.join('\n'),
          config: {
            abortSignal,
            systemInstruction: CATEGORIZE_SYSTEM_PROMPT,
            responseMimeType: 'application/json',
            responseSchema,
            thinkingConfig: getThinkingConfigForModel(model),
          },
        }),
        res,
        {
          totalTimeoutMs: body.isRetry ? RETRY_TOTAL_TIMEOUT_MS : DEFAULT_TOTAL_TIMEOUT_MS,
          hedgeDelayMs: PRIMARY_HEDGE_DELAY_MS,
        }
      );

      const usage = response.usageMetadata;
      const promptTokens = usage?.promptTokenCount ?? 0;
      const candidateTokens = usage?.candidatesTokenCount ?? 0;
      const totalTokens = usage?.totalTokenCount ?? promptTokens + candidateTokens;

      const rawText = (response.text || '').trim();
      let parsed: any = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }

      if (!parsed || typeof parsed !== 'object') {
        console.warn('[Chestlist][AI]', {
          feature: 'categorize_expense',
          model: usedModel,
          promptTokens,
          candidateTokens,
          totalTokens,
          latencyMs: Date.now() - startedAt,
          status: 'bad_response',
        });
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
        console.warn('[Chestlist][AI]', {
          feature: 'categorize_expense',
          model: usedModel,
          promptTokens,
          candidateTokens,
          totalTokens,
          latencyMs: Date.now() - startedAt,
          status: 'invalid_category',
        });
        res.status(200).json({
          category: null,
          category_confidence: 0,
          subcategory: null,
          subcategory_confidence: 0,
          new_subcategory_suggestion: null,
        });
        return;
      }

      const categoryConfidence = clampConfidence(parsed.category_confidence);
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
        promptTokens,
        candidateTokens,
        totalTokens,
        latencyMs: Date.now() - startedAt,
        status: 'ok',
      });

      res.status(200).json({
        category: matchedCat.key,
        category_confidence: categoryConfidence,
        subcategory: validatedSubcategoryKey,
        subcategory_confidence: subcategoryConfidence,
        new_subcategory_suggestion: null,
      });
    } catch (err: any) {
      const classified = classifyGeminiError(err);
      const safeRawMsg = err instanceof Error ? err.message : String(err || '');
      if (!isProd) {
        console.error('[Chestlist][AI] categorize_expense failed:', {
          code: classified.code,
          status: classified.status,
          detail: safeRawMsg.slice(0, 200),
        });
      } else {
        console.error('[Chestlist][AI]', {
          feature: 'categorize_expense',
          model: PRIMARY_MODEL_NAME,
          promptTokens: 0,
          candidateTokens: 0,
          totalTokens: 0,
          latencyMs: Date.now() - startedAt,
          status: classified.code,
        });
      }
      res.status(classified.status).json({
        error: classified.code,
        message: classified.message,
      });
    }
  });

  app.post('/api/analyze-note', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const body = (req.body || {}) as { content?: string; text?: string };
    const rawContent =
      typeof body.content === 'string'
        ? body.content
        : typeof body.text === 'string'
        ? body.text
        : '';
    const content = rawContent.trim().slice(0, 4000);

    if (!content) {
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
    ];

    const analyzeSchema = {
      type: Type.OBJECT,
      properties: {
        mood: {
          type: Type.STRING,
          enum: ALLOWED_MOODS,
          description: 'The single primary emotion of the diary entry.',
        },
        language: {
          type: Type.STRING,
          enum: ['English', 'Tagalog', 'Taglish'],
          description: 'Detected language of the entry.',
        },
        summary: {
          type: Type.STRING,
          description: 'Warm, empathetic one-sentence reflection about the entry (max 140 chars).',
        },
        energy: {
          type: Type.STRING,
          enum: ['low', 'medium', 'high'],
          description: 'Overall emotional energy level.',
        },
        themes: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '1 to 3 short lowercase theme keywords (e.g., midterms, commute, friends).',
        },
      },
      required: ['mood', 'language', 'summary', 'energy', 'themes'],
    };

    try {
      const { response, model: usedModel } = await generateWithTimeoutAndFallback(
        ai,
        (model, abortSignal) => ({
          model,
          contents: `Diary entry:\n"${content}"`,
          config: {
            abortSignal,
            systemInstruction:
              'You read a personal diary entry from a Filipino student or young adult (English, Tagalog, or Taglish). Identify the primary mood from the allowed enum, detect the language, estimate energy (low/medium/high), extract 1-3 short themes, and write one warm, concise reflection sentence. Return JSON only.',
            responseMimeType: 'application/json',
            responseSchema: analyzeSchema,
            thinkingConfig: getThinkingConfigForModel(model),
          },
        }),
        res,
        {
          totalTimeoutMs: NOTE_ATTEMPT_TIMEOUT_MS,
          hedgeDelayMs: 3500,
        }
      );

      let parsed: any = null;
      try {
        parsed = JSON.parse((response.text || '{}').trim());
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

      res.status(200).json({
        mood: ALLOWED_MOODS.includes(parsed?.mood) ? parsed.mood : 'Calm',
        language: ['English', 'Tagalog', 'Taglish'].includes(parsed?.language)
          ? parsed.language
          : 'English',
        summary: typeof parsed?.summary === 'string' ? parsed.summary.trim().slice(0, 180) : '',
        energy: ['low', 'medium', 'high'].includes(parsed?.energy) ? parsed.energy : 'medium',
        themes: Array.isArray(parsed?.themes)
          ? parsed.themes.filter((t: unknown) => typeof t === 'string').slice(0, 3)
          : [],
      });
    } catch (err: any) {
      const classified = classifyGeminiError(err);
      console.error('[Chestlist][AI] analyze_note failed:', classified.code);
      res.status(classified.status).json({
        error: classified.code,
        message: classified.message,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  getAiClient();

  app.listen(PORT, '0.0.0.0', () => {
    console.info(`[Chestlist] Server listening on port ${PORT}`);
    if (isGeminiKeyConfigured()) {
      void fetch('https://generativelanguage.googleapis.com/', {
        method: 'HEAD',
        signal: AbortSignal.timeout(3000),
      }).catch(() => {});
    }
  });
}

startServer().catch((err) => {
  console.error('[Chestlist] Failed to start server', err);
  process.exit(1);
});
