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
  GEMINI_MODEL: z.string().trim().optional().default('gemini-3.5-flash-lite'),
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
  TRUST_PROXY: z.string().trim().optional().default(''),
});

export interface ServerConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProd: boolean;
  port: number;
  appUrl: string;
  allowedOrigins: string[];
  geminiApiKey: string;
  geminiPrimaryModel: string;
  geminiSecondaryModel: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  diaryEncryptionKey: string;
  healthTokenEncryptionKey: string;
  huaweiClientId: string;
  huaweiClientSecret: string;
  huaweiRedirectUri: string;
  /** Express `trust proxy` setting: number of proxy hops in front of the app, or false. */
  trustProxy: number | boolean;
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

/** Placeholder keys such as 64 zeros (from .env.example) are valid hex but provide no secrecy. */
function isPlaceholderKey(hexKey: string): boolean {
  return /^(.)\1*$/.test(hexKey);
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsed = envSchema.parse(env);
  const isProd = parsed.NODE_ENV === 'production';

  const supabaseUrl = parsed.SUPABASE_URL || parsed.VITE_SUPABASE_URL;
  const supabaseAnonKey = parsed.SUPABASE_ANON_KEY || parsed.VITE_SUPABASE_ANON_KEY;
  const primaryModel = parsed.GEMINI_MODEL || 'gemini-3.5-flash-lite';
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
    if (isPlaceholderKey(diaryEncryptionKey)) {
      throw new Error(
        '[Chestlist] DIARY_ENCRYPTION_KEY is a placeholder. Generate a random key before running in production.'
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
  if (isProd && healthTokenEncryptionKey && isPlaceholderKey(healthTokenEncryptionKey)) {
    throw new Error(
      '[Chestlist] HEALTH_TOKEN_ENCRYPTION_KEY is a placeholder. Generate a random key before running in production.'
    );
  }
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

  // Default to one proxy hop in production (Railway / Cloud Run); override with TRUST_PROXY
  let trustProxy: number | boolean = isProd ? 1 : false;
  if (parsed.TRUST_PROXY) {
    const raw = parsed.TRUST_PROXY.toLowerCase();
    if (raw === 'true') trustProxy = true;
    else if (raw === 'false') trustProxy = false;
    else if (/^\d+$/.test(raw)) trustProxy = Number(raw);
  }

  return {
    nodeEnv: parsed.NODE_ENV,
    isProd,
    port: parsed.PORT,
    appUrl: parsed.APP_URL,
    allowedOrigins,
    geminiApiKey: parsed.GEMINI_API_KEY,
    geminiPrimaryModel: primaryModel,
    geminiSecondaryModel: secondaryModel,
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey: parsed.SUPABASE_SERVICE_ROLE_KEY,
    diaryEncryptionKey,
    healthTokenEncryptionKey,
    huaweiClientId: parsed.HUAWEI_CLIENT_ID,
    huaweiClientSecret: parsed.HUAWEI_CLIENT_SECRET,
    huaweiRedirectUri,
    trustProxy,
  };
}
