import type { MiddlewareHandler } from 'hono';
import type { ServerConfig } from '../config.ts';

const ALLOWED_METHODS = 'GET,POST,PUT,PATCH,DELETE,OPTIONS';
const ALLOWED_HEADERS = 'Content-Type,Authorization,Idempotency-Key,X-Health-Sync-Token';

export const SCALAR_DOCS_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; font-src 'self' data: https://cdn.jsdelivr.net; connect-src 'self'; img-src 'self' data: https:;";

export function buildProductionCsp(config: ServerConfig): string {
  const connectSources = [
    "'self'",
    ...(config.supabaseUrl ? [config.supabaseUrl] : []),
    'https://*.supabase.co',
    'https://accounts.spotify.com',
    'https://api.spotify.com',
    'https://*.scdn.co',
    'https://*.spotify.com',
    'wss://*.spotify.com',
  ].join(' ');

  return [
    "default-src 'self'",
    "script-src 'self' https://sdk.scdn.co",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data:",
    "frame-src 'self' https://sdk.scdn.co",
    `connect-src ${connectSources}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ');
}

export function getDefaultSecurityHeaderPairs(
  config: ServerConfig
): ReadonlyArray<readonly [string, string]> {
  const headers: Array<readonly [string, string]> = [
    ['X-Content-Type-Options', 'nosniff'],
    ['X-Frame-Options', 'DENY'],
    ['Referrer-Policy', 'no-referrer'],
    ['Cross-Origin-Opener-Policy', 'same-origin-allow-popups'],
    ['Cross-Origin-Resource-Policy', 'same-origin'],
    ['X-DNS-Prefetch-Control', 'off'],
    ['Origin-Agent-Cluster', '?1'],
  ];

  if (config.isProd) {
    headers.push(['Strict-Transport-Security', 'max-age=31536000; includeSubDomains']);
    headers.push(['Content-Security-Policy', buildProductionCsp(config)]);
  }

  return headers;
}

/**
 * Native Hono security headers + CORS middleware replacing Helmet + Express `cors`.
 * Preserves every CSP directive, COOP `same-origin-allow-popups`, `nosniff`, and
 * strict production origin allowlist while allowing route-specific header overrides
 * (e.g., `/api/docs` Scalar CSP and `/spotify-callback` nonce CSP + COOP `unsafe-none`).
 */
export function createHonoSecurityMiddleware(config: ServerConfig): MiddlewareHandler {
  const defaultHeaders = getDefaultSecurityHeaderPairs(config);

  return async (c, next) => {
    const origin = c.req.header('origin');

    if (origin) {
      const allowed = !config.isProd || config.allowedOrigins.includes(origin);
      if (!allowed) {
        for (const [name, value] of defaultHeaders) {
          c.header(name, value);
        }
        return c.json(
          {
            data: null,
            error: {
              code: 'CORS_FORBIDDEN',
              message: 'Request origin is not permitted.',
            },
          },
          403
        );
      }

      c.header('Access-Control-Allow-Origin', origin);
      c.header('Vary', 'Origin');
      c.header('Access-Control-Allow-Credentials', 'true');
      c.header('Access-Control-Allow-Methods', ALLOWED_METHODS);
      c.header('Access-Control-Allow-Headers', ALLOWED_HEADERS);

      if (c.req.method === 'OPTIONS') {
        for (const [name, value] of defaultHeaders) {
          c.header(name, value);
        }
        return c.body(null, 204);
      }
    }

    await next();

    // Apply default headers only when the route did not set a stricter/specialized override.
    for (const [name, value] of defaultHeaders) {
      if (!c.res.headers.has(name)) {
        c.res.headers.set(name, value);
      }
    }
  };
}
