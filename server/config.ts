import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  APP_URL: z.string().trim().optional().default('http://localhost:3000'),
  ALLOWED_ORIGINS: z.string().optional().default('http://localhost:3000,http://localhost:5173'),
  GEMINI_API_KEY: z.string().trim().optional().default(''),
  GEMINI_MODEL: z.string().trim().optional().default('gemini-3.1-flash-lite'),
  VITE_SUPABASE_URL: z.string().trim().optional().default(''),
  SUPABASE_URL: z.string().trim().optional().default(''),
  VITE_SUPABASE_ANON_KEY: z.string().trim().optional().default(''),
  SUPABASE_ANON_KEY: z.string().trim().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().optional().default(''),
  DIARY_ENCRYPTION_KEY: z.string().trim().optional().default(''),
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
}

// Development/test-only fallback key (strictly rejected in NODE_ENV=production)
const DEV_FALLBACK_KEY = '1111111111111111111111111111111111111111111111111111111111111111';

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsed = envSchema.parse(env);
  const isProd = parsed.NODE_ENV === 'production';

  const supabaseUrl = parsed.SUPABASE_URL || parsed.VITE_SUPABASE_URL;
  const supabaseAnonKey = parsed.SUPABASE_ANON_KEY || parsed.VITE_SUPABASE_ANON_KEY;
  const primaryModel = parsed.GEMINI_MODEL || 'gemini-3.1-flash-lite';
  const secondaryModel =
    primaryModel === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

  const allowedOrigins = parsed.ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  let diaryEncryptionKey = parsed.DIARY_ENCRYPTION_KEY;
  if (isProd) {
    if (!/^[0-9a-fA-F]{64}$/.test(diaryEncryptionKey)) {
      throw new Error(
        '[Chestlist] DIARY_ENCRYPTION_KEY must be a 64-character hex string in production.'
      );
    }
    if (!supabaseUrl || !parsed.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error(
        '[Chestlist] SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in production.'
      );
    }
  } else if (!/^[0-9a-fA-F]{64}$/.test(diaryEncryptionKey)) {
    diaryEncryptionKey = DEV_FALLBACK_KEY;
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
  };
}
