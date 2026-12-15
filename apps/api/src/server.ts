import dotenv from 'dotenv';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { createHttpRequestHandler } from './httpListener.ts';

// Load .env and .env.local (matching Vite so GEMINI_API_KEY in .env.local works seamlessly)
dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local', override: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveDistDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'dist'),
    path.resolve(__dirname, '..', '..', '..', 'dist'),
    path.resolve(__dirname, '..', '..', 'dist'),
    path.resolve(__dirname, '..', 'dist'),
    path.resolve(__dirname, 'dist'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return candidates[0];
}

function resolveWebRoot(): string {
  const candidates = [
    path.resolve(process.cwd(), 'apps', 'web'),
    path.resolve(__dirname, '..', '..', '..', 'apps', 'web'),
    path.resolve(__dirname, '..', '..', 'web'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'vite.config.ts'))) {
      return candidate;
    }
  }
  return candidates[0];
}

async function startServer() {
  const { app: honoListener, honoApp, config } = createApp();

  let viteMiddlewares:
    | ((req: IncomingMessage, res: ServerResponse, next: () => void) => void)
    | null = null;
  const distDir = config.isProd ? resolveDistDir() : '';

  if (!config.isProd) {
    const { createServer: createViteServer } = await import('vite');
    const webRoot = resolveWebRoot();
    const vite = await createViteServer({
      root: webRoot,
      configFile: path.join(webRoot, 'vite.config.ts'),
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    viteMiddlewares = vite.middlewares;
  }

  const server = http.createServer(
    createHttpRequestHandler({
      honoListener,
      honoApp,
      config,
      distDir,
      viteMiddlewares,
    })
  );

  server.listen(config.port, '0.0.0.0', () => {
    console.info(
      `[Chestlist] Hono server listening on port ${config.port} | Gemini AI: ${
        config.geminiApiKey
          ? `ready (${config.geminiPrimaryModel})`
          : 'not configured (using smart local fallback)'
      }`
    );
    if (config.geminiApiKey) {
      void fetch('https://generativelanguage.googleapis.com/', {
        method: 'HEAD',
        signal: AbortSignal.timeout(3000),
      }).catch(() => {});
    }
  });

  const shutdown = (signal: string) => {
    console.info(`[Chestlist] Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('[Chestlist] Failed to start server', err);
  process.exit(1);
});
