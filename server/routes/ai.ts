import { Router, type Request, type RequestHandler, type Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import type { ServerConfig } from '../config.ts';
import { classifyExpenseLocally } from '../../src/domain/categorizer.ts';
import {
  buildSpotifySearchUrl,
  CURATED_REAL_SONGS,
  pickCuratedRealSongs,
} from '../../src/domain/songs.ts';
import type { CatalogSong, DiaryMood, SongEnergy } from '../../src/types.ts';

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

  const recommendSongsSchema = z.object({
    content: z.string().max(4000).optional().default(''),
    mood: z.enum(ALLOWED_MOODS).optional().default('Calm'),
    energy: z.enum(['low', 'medium', 'high']).optional(),
    themes: z.array(z.string().max(60)).max(6).optional().default([]),
    language: z.enum(['English', 'Tagalog', 'Taglish']).optional(),
    summary: z.string().max(300).optional(),
    songLanguagePreference: z.enum(['OPM', 'Western', 'Mixed']).optional().default('Mixed'),
  });

  const SONG_SWATCHES = ['#D9C5CE', '#EBD3C5', '#D2DCE2', '#D6E2CE', '#EFE0CA', '#DFD2E3'];

  async function lookupLiveTrack(
    query: string,
    limit = 3
  ): Promise<
    Array<{
      provider: 'itunes' | 'deezer';
      id: string;
      title: string;
      artist: string;
      album: string;
      durationMs: number;
      previewUrl: string | null;
      artworkUrl: string | null;
      externalUrl: string | null;
    }>
  > {
    if (config.nodeEnv === 'test') return [];

    // 1. Primary: Apple iTunes Search API (country=PH for strong OPM + Western coverage, zero API key!)
    try {
      const url = `https://itunes.apple.com/search?media=music&entity=song&country=PH&limit=${limit}&term=${encodeURIComponent(query)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (r.ok) {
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
        const hits = (json.results ?? [])
          .filter((item) => item.trackName && item.artistName)
          .map((item) => ({
            provider: 'itunes' as const,
            id: `itunes-${item.trackId ?? Math.random().toString(36).slice(2)}`,
            title: String(item.trackName),
            artist: String(item.artistName),
            album: String(item.collectionName || 'Single'),
            durationMs: Number(item.trackTimeMillis) || 210000,
            previewUrl: typeof item.previewUrl === 'string' ? item.previewUrl : null,
            artworkUrl: typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : null,
            externalUrl:
              typeof item.trackViewUrl === 'string'
                ? item.trackViewUrl
                : buildSpotifySearchUrl(String(item.trackName), String(item.artistName)),
          }));
        if (hits.length > 0) return hits;
      }
    } catch {
      // Fall through to Deezer public search
    }

    // 2. Fallback: Deezer Public API (zero API key, 30s MP3 previews!)
    try {
      const url = `https://api.deezer.com/search?limit=${limit}&q=${encodeURIComponent(query)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (r.ok) {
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
        const hits = (json.data ?? [])
          .filter((item) => item.title && item.artist?.name)
          .map((item) => ({
            provider: 'deezer' as const,
            id: `deezer-${item.id ?? Math.random().toString(36).slice(2)}`,
            title: String(item.title),
            artist: String(item.artist?.name || ''),
            album: String(item.album?.title || 'Single'),
            durationMs: (Number(item.duration) || 210) * 1000,
            previewUrl: typeof item.preview === 'string' && item.preview ? item.preview : null,
            artworkUrl:
              typeof item.album?.cover_medium === 'string' ? item.album.cover_medium : null,
            externalUrl:
              typeof item.link === 'string'
                ? item.link
                : buildSpotifySearchUrl(String(item.title), String(item.artist?.name || '')),
          }));
        if (hits.length > 0) return hits;
      }
    } catch {
      // Fall back to curated metadata
    }

    return [];
  }

  router.post('/recommend-songs', ...guards, async (req: Request, res: Response) => {
    const parsedBody = recommendSongsSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({
        error: 'bad_request',
        message: 'Invalid song recommendation request.',
      });
      return;
    }

    const { content, mood, energy, themes, language, summary, songLanguagePreference } =
      parsedBody.data;
    const effectiveEnergy: SongEnergy = energy ?? 'medium';

    interface SongCandidate {
      title: string;
      artist: string;
      language: 'OPM' | 'Western';
      whyItFits: string;
      album?: string;
      durationMs?: number;
      coverColor?: string;
    }

    let candidates: SongCandidate[] = [];
    let resolvedSummary = summary?.trim() || '';
    let source: 'gemini' | 'curated' = 'curated';

    // 1. Ask Gemini AI for 6 REAL OPM + Western songs tailored to this exact diary entry
    const ai = getAiClient();
    if (ai && (content.trim().length > 0 || mood)) {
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
                language: { type: Type.STRING, enum: ['OPM', 'Western'] },
                whyItFits: { type: Type.STRING },
              },
              required: ['title', 'artist', 'language', 'whyItFits'],
            },
          },
        },
        required: ['summary', 'songs'],
      };

      try {
        const promptLines = [
          `Diary mood: ${mood}`,
          `Energy: ${effectiveEnergy}`,
          language ? `Detected language: ${language}` : '',
          themes.length > 0 ? `Themes: ${themes.join(', ')}` : '',
          `Preferred catalog mix: ${songLanguagePreference}`,
          content.trim() ? `Diary text:\n"${content.trim().slice(0, 1500)}"` : '',
        ]
          .filter(Boolean)
          .join('\n');

        const { response } = await generateWithTimeoutAndFallback(
          ai,
          (model, abortSignal) => {
            const thinkingConfig = getThinkingConfigForModel(model);
            return {
              model,
              contents: promptLines,
              config: {
                abortSignal,
                systemInstruction:
                  'You are a thoughtful Filipino music curator recommending 6 REAL, widely-known songs on Spotify/Apple Music that genuinely match a personal diary entry. NEVER invent fictional songs or artists. Respect the preferred catalog mix (OPM = Filipino artists like Cup of Joe, Ben&Ben, Arthur Nery, Moira Dela Torre, Maki, Dionela, TJ Monterde, Adie, BINI, Silent Sanctuary, Over October; Western = real artists like Laufey, NIKI, Taylor Swift, Billie Eilish, Gracie Abrams, Daniel Caesar, SZA, keshi; Mixed = 3 OPM + 3 Western). For each song give exact title, artist, language, and a warm 1-sentence whyItFits tailored to the diary entry. Return JSON only.',
                responseMimeType: 'application/json',
                responseSchema: songRecSchema,
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            };
          },
          res,
          { totalTimeoutMs: 8500, hedgeDelayMs: 2800 }
        );

        const aiJson = JSON.parse((response.text || '{}').trim()) as {
          summary?: string;
          songs?: Array<{
            title?: string;
            artist?: string;
            language?: string;
            whyItFits?: string;
          }>;
        };

        if (Array.isArray(aiJson.songs) && aiJson.songs.length > 0) {
          candidates = aiJson.songs
            .filter((s) => s.title && s.artist)
            .slice(0, 6)
            .map((s) => ({
              title: String(s.title).trim(),
              artist: String(s.artist).trim(),
              language: s.language === 'OPM' ? 'OPM' : 'Western',
              whyItFits:
                typeof s.whyItFits === 'string' && s.whyItFits.trim()
                  ? s.whyItFits.trim().slice(0, 160)
                  : `Fits your ${mood.toLowerCase()} reflection.`,
            }));
          if (!resolvedSummary && typeof aiJson.summary === 'string' && aiJson.summary.trim()) {
            resolvedSummary = aiJson.summary.trim().slice(0, 180);
          }
          if (candidates.length > 0) {
            source = 'gemini';
          }
        }
      } catch {
        // Gracefully fall back to curated REAL songs below
      }
    }

    // 2. Supplement up to 6 songs with curated REAL OPM & Western favorites
    if (candidates.length < 6) {
      const curated = pickCuratedRealSongs({
        mood: mood as DiaryMood,
        energy: effectiveEnergy,
        languagePreference: songLanguagePreference,
        detectedLanguage: language,
        limit: 8,
      });
      for (const c of curated) {
        if (candidates.length >= 6) break;
        const already = candidates.some(
          (existing) => existing.title.toLowerCase() === c.title.toLowerCase()
        );
        if (!already) {
          candidates.push({
            title: c.title,
            artist: c.artist,
            language: c.language,
            whyItFits: c.whyItFits,
            album: c.album,
            durationMs: c.durationMs,
            coverColor: c.coverColor,
          });
        }
      }
    }

    // 3. Enrich every candidate with live iTunes/Deezer artwork + playable 30-second audio preview
    const enrichedSongs: CatalogSong[] = await Promise.all(
      candidates.slice(0, 6).map(async (cand, idx) => {
        const liveHits = await lookupLiveTrack(`${cand.title} ${cand.artist}`, 2);
        const best = liveHits[0] ?? null;
        const coverColor = cand.coverColor || SONG_SWATCHES[idx % SONG_SWATCHES.length];

        if (best) {
          return {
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
          };
        }

        return {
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
      })
    );

    res.status(200).json({
      songs: enrichedSongs,
      summary:
        resolvedSummary || `Real songs hand-picked for your ${mood.toLowerCase()} diary reflection.`,
      source,
    });
  });

  router.get('/search-songs', ...guards, async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (!q) {
      res.status(200).json({ songs: [...CURATED_REAL_SONGS.slice(0, 8)] });
      return;
    }

    const liveHits = await lookupLiveTrack(q, 10);
    if (liveHits.length > 0) {
      const mapped: CatalogSong[] = liveHits.map((hit, idx) => ({
        id: hit.id,
        title: hit.title,
        artist: hit.artist,
        album: hit.album,
        durationMs: hit.durationMs,
        energy: 'medium',
        moods: ['Calm'],
        language: 'Western',
        whyItFits: 'Live catalog match — tap play to preview or + to attach.',
        coverColor: SONG_SWATCHES[idx % SONG_SWATCHES.length],
        previewUrl: hit.previewUrl,
        artworkUrl: hit.artworkUrl,
        externalUrl: hit.externalUrl,
        provider: hit.provider,
      }));
      res.status(200).json({ songs: mapped });
      return;
    }

    const lower = q.toLowerCase();
    const localMatches = CURATED_REAL_SONGS.filter(
      (s) =>
        s.title.toLowerCase().includes(lower) ||
        s.artist.toLowerCase().includes(lower) ||
        s.album.toLowerCase().includes(lower)
    );
    res.status(200).json({ songs: localMatches });
  });

  return router;
}
