import { Router, type Request, type RequestHandler, type Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import type { ServerConfig } from '../config.ts';
import { classifyExpenseLocally } from '../../src/domain/categorizer.ts';
import {
  buildSpotifySearchUrl,
  CURATED_REAL_SONGS,
  normalizeTrackText,
  pickBestLiveTrackMatch,
  pickCuratedRealSongs,
  type LiveTrackHit,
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
          const notePrompt = parsedBody.data.personalContext
            ? `User context (for tone & understanding):\n${parsedBody.data.personalContext}\n\nDiary entry:\n"${parsedBody.data.content}"`
            : `Diary entry:\n"${parsedBody.data.content}"`;
          return {
            model,
            contents: notePrompt,
            config: {
              abortSignal,
              systemInstruction:
                'You read a personal diary entry from a Filipino student or young adult (English, Tagalog, or Taglish). Identify the primary mood from the allowed enum, detect the language, estimate energy (low/medium/high), extract 1-3 short themes (distinguishing warm mutual affection/kilig from heartbreak), and write one warm, concise reflection sentence. Return JSON only.',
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
    excludeTitles: z.array(z.string().max(120)).max(24).optional().default([]),
  });

  const SONG_SWATCHES = ['#D9C5CE', '#EBD3C5', '#D2DCE2', '#D6E2CE', '#EFE0CA', '#DFD2E3'];

  async function queryItunesPH(query: string, limit: number): Promise<LiveTrackHit[]> {
    try {
      const url = `https://itunes.apple.com/search?media=music&entity=song&country=PH&limit=${limit}&term=${encodeURIComponent(query)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(3800) });
      if (!r.ok) return [];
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
          previewUrl: typeof item.previewUrl === 'string' && item.previewUrl ? item.previewUrl : null,
          artworkUrl: typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : null,
          externalUrl:
            typeof item.trackViewUrl === 'string'
              ? item.trackViewUrl
              : buildSpotifySearchUrl(String(item.trackName), String(item.artistName)),
        }));
    } catch {
      return [];
    }
  }

  async function queryDeezer(query: string, limit: number): Promise<LiveTrackHit[]> {
    try {
      const url = `https://api.deezer.com/search?limit=${limit}&q=${encodeURIComponent(query)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(3800) });
      if (!r.ok) return [];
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
          artworkUrl:
            typeof item.album?.cover_medium === 'string' ? item.album.cover_medium : null,
          externalUrl:
            typeof item.link === 'string'
              ? item.link
              : buildSpotifySearchUrl(String(item.title), String(item.artist?.name || '')),
        }));
    } catch {
      return [];
    }
  }

  async function resolveVerifiedTrack(title: string, artist: string): Promise<LiveTrackHit | null> {
    if (config.nodeEnv === 'test') return null;

    const searchTerm = `${title} ${artist}`.trim();
    const itunesHits = await queryItunesPH(searchTerm, 8);
    const bestItunes = pickBestLiveTrackMatch(title, artist, itunesHits, 35);
    if (bestItunes && bestItunes.previewUrl) {
      return bestItunes;
    }

    // Cross-check Deezer if iTunes had no confident original match or no 30s audio preview
    const deezerHits = await queryDeezer(searchTerm, 8);
    const bestDeezer = pickBestLiveTrackMatch(title, artist, deezerHits, 35);
    if (bestDeezer && bestDeezer.previewUrl) {
      return bestDeezer;
    }

    return bestItunes ?? bestDeezer ?? null;
  }

  async function searchLiveCatalog(query: string, limit = 10): Promise<LiveTrackHit[]> {
    if (config.nodeEnv === 'test') return [];
    const itunesHits = await queryItunesPH(query, limit);
    if (itunesHits.length > 0) return itunesHits;
    return queryDeezer(query, limit);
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
      excludeTitles,
    } = parsedBody.data;
    const effectiveEnergy: SongEnergy = energy ?? 'medium';

    const blockedTitles = new Set(
      [
        ...dislikedSongs.map((s) => normalizeTrackText(s.title)),
        ...excludeTitles.map((t) => normalizeTrackText(t)),
      ].filter(Boolean)
    );

    interface SongCandidate {
      title: string;
      artist: string;
      language: 'OPM' | 'Western';
      whyItFits: string;
      album?: string;
      durationMs?: number;
      coverColor?: string;
      fromGemini?: boolean;
    }

    let candidates: SongCandidate[] = [];
    let resolvedSummary = summary?.trim() || '';
    let source: 'gemini' | 'curated' = 'curated';

    // 1. Ask Gemini AI for 8 Instagram-Music-accurate real songs tailored to subtext + taste profile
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
        const favoriteArtists = tasteProfile?.favoriteArtists ?? [];
        const favoriteGenres = tasteProfile?.favoriteGenres ?? [];
        const favoriteSongs = tasteProfile?.favoriteSongs ?? [];
        const avoidVibes = tasteProfile?.avoidVibes ?? [];
        const personalContext = tasteProfile?.personalContext ?? '';

        const promptLines = [
          `Diary mood: ${mood}`,
          `Energy level: ${effectiveEnergy}`,
          language ? `Detected diary language: ${language}` : '',
          themes.length > 0 ? `Themes: ${themes.join(', ')}` : '',
          `Catalog language preference: ${songLanguagePreference}`,
          content.trim() ? `Exact diary entry:\n"${content.trim().slice(0, 1500)}"` : '',
          favoriteArtists.length > 0
            ? `User's Favorite Artists (PRIORITIZE these & closely related artists): ${favoriteArtists.join(', ')}`
            : '',
          favoriteGenres.length > 0
            ? `User's Favorite Genres/Vibes: ${favoriteGenres.join(', ')}`
            : '',
          favoriteSongs.length > 0
            ? `Songs the user loves / pasted as taste examples: ${favoriteSongs.slice(0, 20).join('; ')}`
            : '',
          likedSongs.length > 0
            ? `Songs the user previously picked or loved in Chestlist: ${likedSongs
                .slice(-12)
                .map((s) => `${s.title} by ${s.artist}${s.mood ? ` (${s.mood})` : ''}`)
                .join('; ')}`
            : '',
          dislikedSongs.length > 0
            ? `Songs the user disliked (DO NOT recommend these or copy their vibe): ${dislikedSongs
                .slice(-15)
                .map((s) => `${s.title} by ${s.artist}`)
                .join('; ')}`
            : '',
          avoidVibes.length > 0 ? `Vibes/artists the user wants to AVOID: ${avoidVibes.join(', ')}` : '',
          excludeTitles.length > 0
            ? `Already shown in this session (pick FRESH different songs): ${excludeTitles.join(', ')}`
            : '',
          personalContext ? `About this user: ${personalContext}` : '',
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
                systemInstruction: `You are an elite Instagram Notes, Instagram Reels & Spotify music curator for a Filipino listener.
Recommend 8 REAL, iconic, widely-streamed studio songs on Apple Music / Spotify that match BOTH the exact emotional subtext of the diary entry AND the user's personal music taste.

STRICT ACCURACY RULES:
1. Read emotional subtext carefully! Example: "namimiss na ako ni sealtiel" is WARM, affectionate, kilig / mutual longing — recommend sweet romantic/missing-you songs (e.g., Tingin, Palagi, Dilaw, Glue Song, Lover, BIRDS OF A FEATHER, Snooze, seasons), NOT depressing breakup heartbreak ballads! Conversely, if the entry describes grief, heartbreak, or burnout, match that exact pain/exhaustion honestly.
2. Personal Taste First: If the user listed Favorite Artists, Favorite Genres, Favorite Songs, or Previously Loved Songs, make at least 4 of the 8 picks come directly from those favorite artists or artists in the exact same sonic lane (still matching today's diary mood).
3. Respect the Catalog Language Preference strictly:
   - OPM = 100% Filipino artists (e.g., Cup of Joe, Maki, Dionela, TJ Monterde, Arthur Nery, Ben&Ben, Over October, Lola Amour, Adie, BINI, Rob Deniel, Earl Agustin, Zack Tabudlo, Moira Dela Torre, SunKissed Lola, Silent Sanctuary, IV of Spades).
   - Western = 100% international artists (e.g., Laufey, NIKI, Taylor Swift, Billie Eilish, beabadoobee, SZA, Gracie Abrams, Daniel Caesar, wave to earth, keshi, Sabrina Carpenter, Frank Ocean, Olivia Rodrigo, Bruno Major, Clairo, Lana Del Rey, Cigarettes After Sex).
   - Mixed = 4 OPM + 4 Western.
4. NEVER invent fictional songs, NEVER suggest karaoke/covers/remixes, NEVER repeat disliked songs or already-shown titles, and ALWAYS give exact official song titles and primary artist names.
5. For every song, write a vivid, specific 1-sentence whyItFits connecting the song's lyrics/feeling directly to what the user wrote. Return JSON only.`,
                responseMimeType: 'application/json',
                responseSchema: songRecSchema,
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            };
          },
          res,
          { totalTimeoutMs: 9200, hedgeDelayMs: 3000 }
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
          const seen = new Set<string>();
          candidates = aiJson.songs
            .filter((s) => s.title && s.artist)
            .map((s) => ({
              title: String(s.title).trim(),
              artist: String(s.artist).trim(),
              language: (s.language === 'OPM' ? 'OPM' : 'Western') as 'OPM' | 'Western',
              whyItFits:
                typeof s.whyItFits === 'string' && s.whyItFits.trim()
                  ? s.whyItFits.trim().slice(0, 170)
                  : `Matches the emotional vibe of your ${mood.toLowerCase()} entry.`,
              fromGemini: true,
            }))
            .filter((s) => {
              const key = normalizeTrackText(s.title);
              if (!key || seen.has(key) || blockedTitles.has(key)) return false;
              if (songLanguagePreference === 'OPM' && s.language !== 'OPM') return false;
              if (songLanguagePreference === 'Western' && s.language !== 'Western') return false;
              seen.add(key);
              return true;
            })
            .slice(0, 8);

          if (!resolvedSummary && typeof aiJson.summary === 'string' && aiJson.summary.trim()) {
            resolvedSummary = aiJson.summary.trim().slice(0, 180);
          }
          if (candidates.length > 0) {
            source = 'gemini';
          }
        }
      } catch {
        // Gracefully fall back to taste-personalized curated REAL songs below
      }
    }

    // 2. Supplement up to 8 candidates with taste-aware curated REAL OPM & Western favorites
    if (candidates.length < 8) {
      const curated = pickCuratedRealSongs({
        mood: mood as DiaryMood,
        energy: effectiveEnergy,
        languagePreference: songLanguagePreference,
        detectedLanguage: language,
        limit: 10,
        favoriteArtists: tasteProfile?.favoriteArtists,
        favoriteGenres: tasteProfile?.favoriteGenres,
        likedSongs,
        dislikedSongs,
        excludeTitles,
      });
      for (const c of curated) {
        if (candidates.length >= 8) break;
        const normTitle = normalizeTrackText(c.title);
        const already = candidates.some(
          (existing) => normalizeTrackText(existing.title) === normTitle
        );
        if (!already && !blockedTitles.has(normTitle)) {
          candidates.push({
            title: c.title,
            artist: c.artist,
            language: c.language,
            whyItFits: c.whyItFits,
            album: c.album,
            durationMs: c.durationMs,
            coverColor: c.coverColor,
            fromGemini: false,
          });
        }
      }
    }

    // 3. Verify every candidate against live iTunes PH + Deezer (filtering out covers/karaoke/wrong matches!)
    const resolved = await Promise.all(
      candidates.slice(0, 8).map(async (cand, idx): Promise<{ song: CatalogSong; verified: boolean; hasPreview: boolean }> => {
        const best = await resolveVerifiedTrack(cand.title, cand.artist);
        const coverColor = cand.coverColor || SONG_SWATCHES[idx % SONG_SWATCHES.length];

        if (best) {
          return {
            verified: true,
            hasPreview: Boolean(best.previewUrl),
            song: {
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
            },
          };
        }

        return {
          verified: false,
          hasPreview: false,
          song: {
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
          },
        };
      })
    );

    // Prioritize verified studio tracks with playable 30s previews first, keeping top 6
    const ordered = [
      ...resolved.filter((r) => r.verified && r.hasPreview),
      ...resolved.filter((r) => r.verified && !r.hasPreview),
      ...resolved.filter((r) => !r.verified),
    ];

    const finalSongs: CatalogSong[] = [];
    const finalSeen = new Set<string>();
    for (const item of ordered) {
      const key = normalizeTrackText(item.song.title);
      if (finalSeen.has(key)) continue;
      finalSeen.add(key);
      finalSongs.push(item.song);
      if (finalSongs.length >= 6) break;
    }

    res.status(200).json({
      songs: finalSongs,
      summary:
        resolvedSummary || `Real songs hand-picked for your ${mood.toLowerCase()} diary reflection.`,
      source,
      personalized: Boolean(
        (tasteProfile?.favoriteArtists?.length ?? 0) > 0 ||
          (tasteProfile?.favoriteGenres?.length ?? 0) > 0 ||
          (tasteProfile?.favoriteSongs?.length ?? 0) > 0 ||
          likedSongs.length > 0
      ),
    });
  });

  router.get('/search-songs', ...guards, async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (!q) {
      res.status(200).json({ songs: [...CURATED_REAL_SONGS.slice(0, 8)] });
      return;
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
