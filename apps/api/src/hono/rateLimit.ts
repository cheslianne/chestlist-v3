import type { Context, MiddlewareHandler } from 'hono';

interface RateLimitBucket {
  count: number;
  resetAtMs: number;
}

interface RateLimiterOptions {
  enabled: boolean;
  windowMs: number;
  limit: number;
  code: string;
  message: string;
  skip?: (c: Context) => boolean;
}

const MAX_TRACKED_KEYS = 10_000;

/**
 * Extracts client IP matching Express `trust proxy: 1` (single Render proxy hop).
 * Render appends the connecting client IP to the right of `X-Forwarded-For`, so reading
 * the rightmost hop prevents clients from spoofing rate-limit keys via forged prefixes.
 */
function extractClientIp(c: Context): string {
  const xff = c.req.header('x-forwarded-for');
  if (xff) {
    const parts = xff
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }

  const realIp = c.req.header('x-real-ip')?.trim();
  if (realIp) return realIp;

  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)
    ?.incoming;
  const remote = incoming?.socket?.remoteAddress;
  if (remote) return remote;

  return '127.0.0.1';
}

function createWindowLimiter(opts: RateLimiterOptions): MiddlewareHandler {
  const buckets = new Map<string, RateLimitBucket>();
  const windowSec = Math.max(1, Math.ceil(opts.windowMs / 1000));

  const pruneExpired = (now: number) => {
    if (buckets.size < MAX_TRACKED_KEYS) return;
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAtMs <= now) {
        buckets.delete(key);
      }
    }
    if (buckets.size >= MAX_TRACKED_KEYS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey) buckets.delete(oldestKey);
    }
  };

  return async (c, next) => {
    if (!opts.enabled || opts.skip?.(c)) {
      await next();
      return;
    }

    const now = Date.now();
    pruneExpired(now);

    const key = extractClientIp(c);
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAtMs <= now) {
      bucket = { count: 0, resetAtMs: now + opts.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, opts.limit - bucket.count);
    const resetSec = Math.max(1, Math.ceil((bucket.resetAtMs - now) / 1000));
    const rateLimitHeader = `limit=${opts.limit}, remaining=${remaining}, reset=${resetSec}`;
    const policyHeader = `${opts.limit};w=${windowSec}`;

    c.header('RateLimit', rateLimitHeader);
    c.header('RateLimit-Policy', policyHeader);

    if (bucket.count > opts.limit) {
      c.header('Retry-After', String(resetSec));
      return c.json(
        {
          data: null,
          error: {
            code: opts.code,
            message: opts.message,
          },
        },
        429
      );
    }

    await next();
  };
}

export interface HonoRateLimiters {
  apiLimiter: MiddlewareHandler;
  aiLimiter: MiddlewareHandler;
  pinLimiter: MiddlewareHandler;
}

export function createHonoRateLimiters(
  enabled: boolean = true,
  isProd: boolean = true
): HonoRateLimiters {
  const apiLimiter = createWindowLimiter({
    enabled,
    windowMs: 60 * 1000,
    limit: isProd ? 120 : 600,
    code: 'RATE_LIMITED',
    message: 'Too many requests. Please wait a moment and try again.',
    // Exempt Spotify PKCE handoff polling so popup polling never exhausts API quota
    skip: (c) => c.req.path.startsWith('/api/spotify/'),
  });

  const aiLimiter = createWindowLimiter({
    enabled,
    windowMs: 60 * 1000,
    limit: 20,
    code: 'AI_RATE_LIMITED',
    message: 'AI helper is taking a quick breather. Try again in a minute.',
  });

  const pinLimiter = createWindowLimiter({
    enabled,
    windowMs: 15 * 60 * 1000,
    limit: 30,
    code: 'PIN_RATE_LIMITED',
    message: 'Too many PIN requests. Please wait before trying again.',
  });

  return { apiLimiter, aiLimiter, pinLimiter };
}
