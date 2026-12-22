import fs from 'node:fs';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type { ServerConfig } from './config.ts';
import type { HonoAppType } from './hono/app.ts';
import { getDefaultSecurityHeaderPairs } from './hono/security.ts';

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

export function applyStaticSecurityHeaders(res: ServerResponse, config: ServerConfig): void {
  for (const [name, value] of getDefaultSecurityHeaderPairs(config)) {
    res.setHeader(name, value);
  }
}

/**
 * Safely parses an incoming Node HTTP request target and validates its Host header
 * without allowing invalid URL syntax or Host authorities to throw uncaught exceptions.
 */
export function parseIncomingRequestUrl(
  req: Pick<IncomingMessage, 'url' | 'headers'>
): URL | null {
  const rawUrl = req.url ?? '/';
  if (/[\r\n\0]/.test(rawUrl)) {
    return null;
  }

  const hostHeader = req.headers.host;
  const host = typeof hostHeader === 'string' && hostHeader.length > 0 ? hostHeader : 'localhost';
  if (/[\r\n\0\s/@\\]/.test(host)) {
    return null;
  }

  try {
    const base = new URL(`http://${host}`);
    // Reject Host headers with extra path/query/userinfo or invalid authority rewrites
    if (base.pathname !== '/' || base.search || base.hash || base.username || base.password) {
      return null;
    }

    if (rawUrl.startsWith('/')) {
      if (rawUrl.startsWith('//')) {
        return null;
      }
      return new URL(rawUrl, base);
    }

    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      return new URL(rawUrl);
    }

    return null;
  } catch {
    return null;
  }
}

export function serveStaticFile(
  req: Pick<IncomingMessage, 'method'>,
  res: ServerResponse,
  filePath: string,
  config: ServerConfig,
  createStream: (file: string) => Readable = (file) => fs.createReadStream(file)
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

  const stream = createStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Internal Server Error');
    } else if (!res.destroyed) {
      // Destroy the response so clients detect the interrupted download rather than hanging open
      res.destroy();
    }
  });
  res.on('close', () => {
    if (!res.writableEnded && !stream.destroyed) {
      stream.destroy();
    }
  });
  res.statusCode = 200;
  stream.pipe(res);
}

export function resolveSafeStaticFile(distDir: string, pathname: string): string | null {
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

export interface CreateHttpRequestHandlerOptions {
  honoListener: RequestListener;
  honoApp: HonoAppType;
  config: ServerConfig;
  distDir?: string;
  viteMiddlewares?: ((req: IncomingMessage, res: ServerResponse, next: () => void) => void) | null;
}

function sendJsonError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  config: ServerConfig
): void {
  if (res.headersSent) {
    if (!res.destroyed) res.destroy();
    return;
  }
  applyStaticSecurityHeaders(res, config);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      data: null,
      error: { code, message },
    })
  );
}

/**
 * Builds the Node HTTP RequestListener shared by production (Render/Docker) and dev.
 * Guards URL/Host parsing and dispatch so malformed requests return 400 and never crash the server.
 */
export function createHttpRequestHandler(options: CreateHttpRequestHandlerOptions): RequestListener {
  const { honoListener, honoApp, config, distDir = '', viteMiddlewares = null } = options;

  const handleFallback = (req: IncomingMessage, res: ServerResponse, pathname: string) => {
    if (viteMiddlewares) {
      viteMiddlewares(req, res, () => {
        res.statusCode = 404;
        res.end('Not Found');
      });
      return;
    }

    if (distDir && (req.method === 'GET' || req.method === 'HEAD')) {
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

  return (req: IncomingMessage, res: ServerResponse) => {
    try {
      const parsedUrl = parseIncomingRequestUrl(req);
      if (!parsedUrl) {
        sendJsonError(
          res,
          400,
          'INVALID_REQUEST',
          'Invalid request URL or Host header.',
          config
        );
        return;
      }

      const pathname = parsedUrl.pathname;

      // Route all /api/* requests directly to Hono
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        void Promise.resolve(honoListener(req, res)).catch((err) => {
          console.error('[Chestlist][ServerError]', {
            name: err instanceof Error ? err.name : 'UnknownError',
          });
          sendJsonError(
            res,
            500,
            'INTERNAL_ERROR',
            'Something went wrong on our end. Please try again.',
            config
          );
        });
        return;
      }

      // Spotify server-bridge callback: let Hono handle pending states; otherwise fall through to SPA
      if (pathname === '/spotify-callback' && parsedUrl.searchParams.has('state')) {
        void (async () => {
          try {
            const response = await honoApp.fetch(
              new Request(parsedUrl.toString(), {
                method: req.method,
                headers: { cookie: req.headers.cookie ?? '' },
              })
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
    } catch (err) {
      console.error('[Chestlist][ServerError]', {
        name: err instanceof Error ? err.name : 'UnknownError',
      });
      sendJsonError(
        res,
        500,
        'INTERNAL_ERROR',
        'Something went wrong on our end. Please try again.',
        config
      );
    }
  };
}
