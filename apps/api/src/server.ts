import dotenv from 'dotenv';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import type { ServerConfig } from './config.ts';
import { getDefaultSecurityHeaderPairs } from './hono/security.ts';

// Load .env and .env.local (matching Vite so GEMINI_API_KEY in .env.local works seamlessly)
dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local', override: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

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

function applyStaticSecurityHeaders(res: ServerResponse, config: ServerConfig): void {
  for (const [name, value] of getDefaultSecurityHeaderPairs(config)) {
    res.setHeader(name, value);
  }
}

function serveStaticFile(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  config: ServerConfig
): void {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  applyStaticSecurityHeaders(res, config);
  res.setHeader('Content-Type', contentType);

  // The service worker, manifest, and SPA shell must always be re-checked so updates reach phones.
  if (/(sw\.js|manifest\.webmanifest|index\.html)$/.test(filePath)) {
    res.setHeader('Cache-Control', 'no-cache');
  } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  }

  if (req.method === 'HEAD') {
    res.statusCode = 200;
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end('Internal Server Error');
    }
  });
  res.statusCode = 200;
  stream.pipe(res);
}

function resolveSafeStaticFile(distDir: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  const normalizedRel = decoded.replace(/^\/+/, '');
  if (!normalizedRel) return null;

  const resolvedDist = path.resolve(distDir);
  const candidate = path.resolve(resolvedDist, normalizedRel);
  if (!candidate.startsWith(`${resolvedDist}${path.sep}`)) {
    return null;
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }

  const htmlCandidate = `${candidate}.html`;
  if (
    htmlCandidate.startsWith(`${resolvedDist}${path.sep}`) &&
    fs.existsSync(htmlCandidate) &&
    fs.statSync(htmlCandidate).isFile()
  ) {
    return htmlCandidate;
  }

  return null;
}

async function startServer() {
  const { app: honoListener, honoApp, config } = createApp();

  let viteMiddlewares:
    ((req: IncomingMessage, res: ServerResponse, next: () => void) => void) | null = null;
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

  const handleFallback = (req: IncomingMessage, res: ServerResponse, pathname: string) => {
    if (viteMiddlewares) {
      viteMiddlewares(req, res, () => {
        res.statusCode = 404;
        res.end('Not Found');
      });
      return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      const staticFile = resolveSafeStaticFile(distDir, pathname);
      if (staticFile) {
        serveStaticFile(req, res, staticFile, config);
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        serveStaticFile(req, res, indexHtml, config);
        return;
      }
    }

    applyStaticSecurityHeaders(res, config);
    res.statusCode = 404;
    res.end('Not Found');
  };

  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const rawUrl = req.url ?? '/';
    const parsedUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    // Route all /api/* requests directly to Hono
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      void Promise.resolve(honoListener(req, res)).catch((err) => {
        console.error('[Chestlist][ServerError]', {
          name: err instanceof Error ? err.name : 'UnknownError',
        });
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              data: null,
              error: {
                code: 'INTERNAL_ERROR',
                message: 'Something went wrong on our end. Please try again.',
              },
            })
          );
        }
      });
      return;
    }

    // Spotify server-bridge callback: let Hono handle pending states; otherwise fall through to SPA
    if (pathname === '/spotify-callback' && parsedUrl.searchParams.has('state')) {
      void (async () => {
        try {
          const response = await honoApp.fetch(
            new Request(parsedUrl.toString(), { method: req.method })
          );
          if (response.status !== 404) {
            res.statusCode = response.status;
            response.headers.forEach((value, key) => {
              res.setHeader(key, value);
            });
            const body = Buffer.from(await response.arrayBuffer());
            res.end(body);
            return;
          }
        } catch {
          // Fall through cleanly to SPA if Hono bridge rejects
        }
        handleFallback(req, res, pathname);
      })();
      return;
    }

    handleFallback(req, res, pathname);
  });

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
