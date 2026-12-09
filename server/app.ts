import express, { type Express, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { loadServerConfig, type ServerConfig } from './config.ts';
import { applySecurityMiddleware } from './middleware/securityHeaders.ts';
import { createRateLimiters } from './middleware/rateLimit.ts';
import {
  createAuthJwtMiddleware,
  createSupabaseTokenVerifier,
  type TokenVerifier,
} from './middleware/authJwt.ts';
import { errorHandler } from './middleware/errorHandler.ts';
import {
  InMemoryNotesStore,
  SupabaseNotesStore,
  type NotesSecurityStore,
} from './services/notesStore.ts';
import { createNotesRouter, type PasswordVerifier } from './routes/notes.ts';
import { createAiRouter } from './routes/ai.ts';

export interface CreateAppOptions {
  config?: ServerConfig;
  notesStore?: NotesSecurityStore;
  verifyToken?: TokenVerifier;
  verifyPassword?: PasswordVerifier;
  enableRateLimits?: boolean;
  enforceAiAuth?: boolean;
  nowFn?: () => number;
}

export function createApp(options: CreateAppOptions = {}): {
  app: Express;
  config: ServerConfig;
  notesStore: NotesSecurityStore;
} {
  const config = options.config ?? loadServerConfig();
  const app = express();

  applySecurityMiddleware(app, config);
  app.use(express.json({ limit: '64kb' }));
  app.use(cookieParser());

  const { apiLimiter, aiLimiter, pinLimiter } = createRateLimiters(
    options.enableRateLimits ?? config.nodeEnv !== 'test'
  );

  const notesStore: NotesSecurityStore =
    options.notesStore ??
    (config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseNotesStore(config)
      : new InMemoryNotesStore(config.diaryEncryptionKey));

  const verifyToken = options.verifyToken ?? createSupabaseTokenVerifier(config);
  const authJwt = createAuthJwtMiddleware(verifyToken);

  app.use('/api', apiLimiter);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(config.geminiApiKey),
      supabaseServerConfigured: Boolean(config.supabaseUrl && config.supabaseServiceRoleKey),
      model: config.geminiPrimaryModel,
      fallbackModel: config.geminiSecondaryModel,
    });
  });

  // Require JWT on AI endpoints in production or whenever Supabase auth is configured
  const shouldProtectAi =
    options.enforceAiAuth ?? (config.isProd || Boolean(config.supabaseUrl && config.supabaseAnonKey));

  const aiRouter = createAiRouter({
    config,
    aiLimiter,
    authGuard: shouldProtectAi ? authJwt : undefined,
  });

  app.use('/api', aiRouter);
  app.use('/api/v1/ai', aiRouter);

  app.use(
    '/api/v1/notes',
    createNotesRouter({
      config,
      store: notesStore,
      authJwt,
      pinLimiter,
      verifyPassword: options.verifyPassword,
      nowFn: options.nowFn,
    })
  );

  app.use(errorHandler);

  return { app, config, notesStore };
}
