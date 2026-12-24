import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  APP_URL: z.string().trim().optional().default('http://localhost:3000'),
  ALLOWED_ORIGINS: z
    .string()
    .optional()
    .default('http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173'),
  GEMINI_API_KEY: z.string().trim().optional().default(''),
  GEMINI_MODEL: z.string().trim().optional().default('gemini-3.6-flash'),
  // Backup AI provider (any OpenAI-compatible API: OpenRouter, Groq, Cerebras, ...)
  FALLBACK_LLM_BASE_URL: z.string().trim().optional().default(''),
  FALLBACK_LLM_API_KEY: z.string().trim().optional().default(''),
  FALLBACK_LLM_MODELS: z.string().trim().optional().default(''),
  GROQ_API_KEY: z.string().trim().optional().default(''),
  GROQ_MODELS: z.string().trim().optional().default(''),
  GROQ_VISION_MODEL: z.string().trim().optional().default(''),
  // Optional real listening data for song candidates (free key: last.fm/api/account/create)
  LASTFM_API_KEY: z.string().trim().optional().default(''),
  HARDCOVER_API_TOKEN: z.string().trim().optional().default(''),
  // Huawei watch data through Intervals.icu (ADR-069). Both are needed.
  INTERVALS_API_KEY: z.string().trim().optional().default(''),
  INTERVALS_USER_EMAIL: z.string().trim().toLowerCase().optional().default(''),
  VITE_SUPABASE_URL: z.string().trim().optional().default(''),
  SUPABASE_URL: z.string().trim().optional().default(''),
  VITE_SUPABASE_ANON_KEY: z.string().trim().optional().default(''),
  SUPABASE_ANON_KEY: z.string().trim().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().optional().default(''),
  DIARY_ENCRYPTION_KEY: z.string().trim().optional().default(''),
  HEALTH_TOKEN_ENCRYPTION_KEY: z.string().trim().optional().default(''),
  HUAWEI_CLIENT_ID: z.string().trim().optional().default(''),
  HUAWEI_CLIENT_SECRET: z.string().trim().optional().default(''),
  HUAWEI_REDIRECT_URI: z.string().trim().optional().default(''),
  // Google Calendar API (read-only, ADR-029)
  GOOGLE_CALENDAR_CLIENT_ID: z.string().trim().optional().default(''),
  GOOGLE_CALENDAR_CLIENT_SECRET: z.string().trim().optional().default(''),
  GOOGLE_CALENDAR_REDIRECT_URI: z.string().trim().optional().default(''),
  // Reverse-proxy trust (auto-enabled on Render via RENDER=true, or explicitly via TRUST_PROXY=true)
  TRUST_PROXY: z.string().trim().optional().default(''),
  RENDER: z.string().trim().optional().default(''),
});

export interface ServerConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProd: boolean;
  trustProxy: boolean;
  port: number;
  appUrl: string;
  allowedOrigins: string[];
  geminiApiKey: string;
  geminiPrimaryModel: string;
  geminiSecondaryModel: string;
  fallbackLlm: { baseUrl: string; apiKey: string; models: string[]; label?: string };
  /** Main AI for diary features. Zero Data Retention account, so it may read diary text. */
  groqLlm: { baseUrl: string; apiKey: string; models: string[]; label?: string };
  /** Groq model that reads images (Huawei sleep screenshots). */
  groqVisionModel: string;
  lastfmApiKey: string;
  hardcoverApiToken: string;
  intervalsApiKey: string;
  /** The one Chestlist account that may read the Intervals.icu data. */
  intervalsUserEmail: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  diaryEncryptionKey: string;
  healthTokenEncryptionKey: string;
  huaweiClientId: string;
  huaweiClientSecret: string;
  huaweiRedirectUri: string;
  googleCalendarClientId: string;
  googleCalendarClientSecret: string;
  googleCalendarRedirectUri: string;
}

// Development/test-only fallback keys (strictly rejected in NODE_ENV=production)
const DEV_FALLBACK_KEY = '1111111111111111111111111111111111111111111111111111111111111111';
const DEV_HEALTH_FALLBACK_KEY = '2222222222222222222222222222222222222222222222222222222222222222';

function normalizeHexKey(raw: string): string {
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return raw;
  // Also accept 32-byte base64 keys documented in docs/ENVIRONMENT.md
  if (raw) {
    try {
      const buf = Buffer.from(raw, 'base64');
      if (buf.length === 32) return buf.toString('hex');
    } catch {
      // fall through
    }
  }
  return '';
}

/** Best song knowledge first; Llama is Groq's own backup if gpt-oss is busy. */
const DEFAULT_GROQ_MODELS = 'openai/gpt-oss-120b,llama-3.3-70b-versatile';

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsed = envSchema.parse(env);
  const isProd = parsed.NODE_ENV === 'production';

  const supabaseUrl = parsed.SUPABASE_URL || parsed.VITE_SUPABASE_URL;
  const supabaseAnonKey = parsed.SUPABASE_ANON_KEY || parsed.VITE_SUPABASE_ANON_KEY;
  const primaryModel = parsed.GEMINI_MODEL || 'gemini-3.6-flash';
  const secondaryModel =
    primaryModel === 'gemini-3.6-flash' ? 'gemini-3.5-flash-lite' : 'gemini-3.6-flash';

  const allowedOrigins = parsed.ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  let diaryEncryptionKey = normalizeHexKey(parsed.DIARY_ENCRYPTION_KEY);
  if (isProd) {
    if (!diaryEncryptionKey) {
      throw new Error(
        '[Chestlist] DIARY_ENCRYPTION_KEY must be a 64-character hex (or 32-byte base64) key in production.'
      );
    }
    if (!supabaseUrl || !parsed.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error(
        '[Chestlist] SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in production.'
      );
    }
  } else if (!diaryEncryptionKey) {
    diaryEncryptionKey = DEV_FALLBACK_KEY;
  }

  let healthTokenEncryptionKey = normalizeHexKey(parsed.HEALTH_TOKEN_ENCRYPTION_KEY);
  if (!healthTokenEncryptionKey) {
    if (isProd && parsed.HUAWEI_CLIENT_ID && parsed.HUAWEI_CLIENT_SECRET) {
      throw new Error(
        '[Chestlist] HEALTH_TOKEN_ENCRYPTION_KEY is required when Huawei Health OAuth is enabled in production.'
      );
    }
    healthTokenEncryptionKey = isProd ? diaryEncryptionKey : DEV_HEALTH_FALLBACK_KEY;
  }

  const huaweiRedirectUri =
    parsed.HUAWEI_REDIRECT_URI ||
    `${parsed.APP_URL.replace(/\/+$/, '')}/api/v1/integrations/huawei/callback`;

  const trustProxyRaw = parsed.TRUST_PROXY.toLowerCase();
  const trustProxy =
    trustProxyRaw === 'true' ||
    trustProxyRaw === '1' ||
    (trustProxyRaw === '' && parsed.RENDER.toLowerCase() === 'true');

  return {
    nodeEnv: parsed.NODE_ENV,
    isProd,
    trustProxy,
    port: parsed.PORT,
    appUrl: parsed.APP_URL,
    allowedOrigins,
    geminiApiKey: parsed.GEMINI_API_KEY,
    geminiPrimaryModel: primaryModel,
    geminiSecondaryModel: secondaryModel,
    fallbackLlm: {
      label: 'fallback',
      baseUrl: parsed.FALLBACK_LLM_BASE_URL,
      apiKey: parsed.FALLBACK_LLM_API_KEY,
      models: parsed.FALLBACK_LLM_MODELS.split(',')
        .map((m) => m.trim())
        .filter(Boolean),
    },
    groqVisionModel: parsed.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b',
    groqLlm: {
      label: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: parsed.GROQ_API_KEY,
      models: (parsed.GROQ_MODELS || DEFAULT_GROQ_MODELS)
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean),
    },
    lastfmApiKey: parsed.LASTFM_API_KEY,
    hardcoverApiToken: parsed.HARDCOVER_API_TOKEN,
    intervalsApiKey: parsed.INTERVALS_API_KEY,
    intervalsUserEmail: parsed.INTERVALS_USER_EMAIL,
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey: parsed.SUPABASE_SERVICE_ROLE_KEY,
    diaryEncryptionKey,
    healthTokenEncryptionKey,
    huaweiClientId: parsed.HUAWEI_CLIENT_ID,
    huaweiClientSecret: parsed.HUAWEI_CLIENT_SECRET,
    huaweiRedirectUri,
    googleCalendarClientId: parsed.GOOGLE_CALENDAR_CLIENT_ID,
    googleCalendarClientSecret: parsed.GOOGLE_CALENDAR_CLIENT_SECRET,
    googleCalendarRedirectUri:
      parsed.GOOGLE_CALENDAR_REDIRECT_URI ||
      `${parsed.APP_URL.replace(/\/+$/, '')}/api/v1/integrations/google-calendar/callback`,
  };
}
