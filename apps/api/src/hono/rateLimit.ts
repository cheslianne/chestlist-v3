import { isIP } from 'node:net';
import type { Context, MiddlewareHandler } from 'hono';
import type { UsageStore } from '../services/usageStore.ts';

interface RateLimitBucket {
  count: number;
  resetAtMs: number;
}

export interface RateLimiterOptions {
  enabled: boolean;
  windowMs: number;
  limit: number;
  code: string;
  message: string;
  trustProxy?: boolean;
  maxTrackedKeys?: number;
  skip?: (c: Context) => boolean;
}

const DEFAULT_MAX_TRACKED_KEYS = 10_000;

function stripIpDecorations(raw: string): string {
  let value = raw.trim();
  if (value.startsWith('[') && value.includes(']')) {
    value = value.slice(1, value.indexOf(']'));
  }
  const zoneIndex = value.indexOf('%');
  if (zoneIndex !== -1) {
    value = value.slice(0, zoneIndex);
  }
  return value.trim();
}

function expandIpv6Hextets(ip: string): number[] | null {
  let addr = ip.toLowerCase();
  const lastColon = addr.lastIndexOf(':');
  if (addr.includes('.') && lastColon !== -1) {
    const ipv4Part = addr.slice(lastColon + 1);
    if (isIP(ipv4Part) !== 4) return null;
    const octets = ipv4Part.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;

  let groups: string[];
  if (halves.length === 1) {
    groups = halves[0].split(':');
    if (groups.length !== 8) return null;
  } else {
    const left = halves[0] ? halves[0].split(':') : [];
    const right = halves[1] ? halves[1].split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  }

  const hextets: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    hextets.push(Number.parseInt(group, 16));
  }
  return hextets;
}

function unwrapValidatedIp(raw: string | undefined): { ip: string; version: 4 | 6 } | null {
  if (!raw) return null;
  const cleaned = stripIpDecorations(raw);
  const version = isIP(cleaned);
  if (version === 4) {
    return { ip: cleaned, version: 4 };
  }
  if (version === 6) {
    const hextets = expandIpv6Hextets(cleaned);
    if (!hextets) return null;
    // Unwrap IPv4-mapped IPv6 addresses (`::ffff:a.b.c.d` or `::ffff:xxxx:yyyy`) to canonical IPv4
    if (
      hextets[0] === 0 &&
      hextets[1] === 0 &&
      hextets[2] === 0 &&
      hextets[3] === 0 &&
      hextets[4] === 0 &&
      hextets[5] === 0xffff
    ) {
      const ipv4 = `${(hextets[6] >> 8) & 0xff}.${hextets[6] & 0xff}.${(hextets[7] >> 8) & 0xff}.${hextets[7] & 0xff}`;
      return { ip: ipv4, version: 4 };
    }
    return { ip: cleaned, version: 6 };
  }
  return null;
}

/**
 * Checks whether the direct TCP socket peer belongs to a loopback, RFC 1918 private,
 * RFC 6598 CGNAT (Render / cloud ingress), or IPv6 ULA/link-local proxy range.
 */
export function isTrustedProxyPeer(rawPeerIp: string | undefined): boolean {
  const parsed = unwrapValidatedIp(rawPeerIp);
  if (!parsed) return false;

  if (parsed.version === 4) {
    const [a, b] = parsed.ip.split('.').map(Number);
    return (
      a === 127 || // loopback
      a === 10 || // RFC 1918
      (a === 172 && b >= 16 && b <= 31) || // RFC 1918
      (a === 192 && b === 168) || // RFC 1918
      (a === 100 && b >= 64 && b <= 127) || // RFC 6598 CGNAT (Render internal edge proxy)
      (a === 169 && b === 254) // link-local
    );
  }

  const hextets = expandIpv6Hextets(parsed.ip);
  if (!hextets) return false;
  const isLoopback =
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0 &&
    hextets[6] === 0 &&
    hextets[7] === 1;
  const isUniqueLocal = (hextets[0] & 0xfe00) === 0xfc00;
  const isLinkLocal = (hextets[0] & 0xffc0) === 0xfe80;
  return isLoopback || isUniqueLocal || isLinkLocal;
}

/**
 * Normalizes a validated client IP into a rate-limit bucket key:
 * - IPv4 (including unwrapped `::ffff:` IPv4-mapped IPv6): exact IPv4 address
 * - IPv6: grouped by `/56` subnet prefix (matching `express-rate-limit` default `ipv6Subnet: 56`)
 *   so rotating privacy-extension addresses within a `/64` share the same rate-limit quota.
 */
export function normalizeRateLimitIpKey(rawIp: string | undefined): string {
  const parsed = unwrapValidatedIp(rawIp);
  if (!parsed) return 'unknown';

  if (parsed.version === 4) {
    return parsed.ip;
  }

  const hextets = expandIpv6Hextets(parsed.ip);
  if (!hextets) return 'unknown';
  const hex = (n: number) => n.toString(16).padStart(4, '0');
  return `v6:${hex(hextets[0])}:${hex(hextets[1])}:${hex(hextets[2])}:${hex(hextets[3] & 0xff00)}::/56`;
}

/**
 * Resolves the rate-limit client identity securely:
 * - On direct or untrusted connections (`trustProxy === false`, or a public socket peer),
 *   ignores forwarding headers (`X-Forwarded-For`, `X-Real-IP`) and keys on the TCP socket peer.
 * - Behind a verified trusted reverse proxy (`trustProxy === true` and trusted proxy socket peer),
 *   reads the rightmost valid IP from `X-Forwarded-For` (1-hop Render proxy sanitization),
 *   falling back to the socket peer when absent or invalid.
 */
export function extractClientIp(c: Context, trustProxy: boolean): string {
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)
    ?.incoming;
  const remoteRaw = incoming?.socket?.remoteAddress;
  const remote = unwrapValidatedIp(remoteRaw);

  const canTrustForwarding = trustProxy && (remote ? isTrustedProxyPeer(remote.ip) : true);
  if (canTrustForwarding) {
    const xff = c.req.header('x-forwarded-for');
    if (xff) {
      const parts = xff
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
      for (let i = parts.length - 1; i >= 0; i -= 1) {
        const validated = unwrapValidatedIp(parts[i]);
        if (validated) {
          return normalizeRateLimitIpKey(validated.ip);
        }
      }
    }
  }

  if (remote) {
    return normalizeRateLimitIpKey(remote.ip);
  }

  return '127.0.0.1';
}

export function createWindowLimiter(opts: RateLimiterOptions): MiddlewareHandler {
  const buckets = new Map<string, RateLimitBucket>();
  let overflowBucket: RateLimitBucket = { count: 0, resetAtMs: 0 };
  const maxTrackedKeys = Math.max(1, opts.maxTrackedKeys ?? DEFAULT_MAX_TRACKED_KEYS);
  const trustProxy = Boolean(opts.trustProxy);
  const windowSec = Math.max(1, Math.ceil(opts.windowMs / 1000));

  const pruneExpiredOnly = (now: number) => {
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAtMs <= now) {
        buckets.delete(key);
      }
    }
  };

  return async (c, next) => {
    if (!opts.enabled || opts.skip?.(c)) {
      await next();
      return;
    }

    const now = Date.now();
    const key = extractClientIp(c, trustProxy);

    // Always look up existing clients first so active quota counters are never reset before expiry
    let bucket = buckets.get(key);
    if (bucket) {
      if (bucket.resetAtMs <= now) {
        bucket.count = 0;
        bucket.resetAtMs = now + opts.windowMs;
      }
    } else {
      if (buckets.size >= maxTrackedKeys) {
        pruneExpiredOnly(now);
      }

      if (buckets.size < maxTrackedKeys) {
        bucket = { count: 0, resetAtMs: now + opts.windowMs };
        buckets.set(key, bucket);
      } else {
        // All tracked buckets are still live: apply a bounded shared overflow bucket instead of
        // evicting active clients (preserving every active client's quota until window expiry).
        if (overflowBucket.resetAtMs <= now) {
          overflowBucket = { count: 0, resetAtMs: now + opts.windowMs };
        }
        bucket = overflowBucket;
      }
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
  isProd: boolean = true,
  trustProxy: boolean = false
): HonoRateLimiters {
  const apiLimiter = createWindowLimiter({
    enabled,
    trustProxy,
    windowMs: 60 * 1000,
    limit: isProd ? 120 : 600,
    code: 'RATE_LIMITED',
    message: 'Too many requests. Please wait a moment and try again.',
    // Exempt Spotify PKCE handoff polling so popup polling never exhausts API quota
    skip: (c) => c.req.path.startsWith('/api/spotify/'),
  });

  const aiLimiter = createWindowLimiter({
    enabled,
    trustProxy,
    windowMs: 60 * 1000,
    limit: 20,
    code: 'AI_RATE_LIMITED',
    message: 'AI helper is taking a quick breather. Try again in a minute.',
  });

  const pinLimiter = createWindowLimiter({
    enabled,
    trustProxy,
    windowMs: 15 * 60 * 1000,
    limit: 30,
    code: 'PIN_RATE_LIMITED',
    message: 'Too many PIN requests. Please wait before trying again.',
  });

  return { apiLimiter, aiLimiter, pinLimiter };
}

/** Daily AI helps per account (ADR-059). Generous for one person; stops any one account draining the shared Gemini quota. */
export const AI_DAILY_LIMIT_PER_ACCOUNT = 100;

/**
 * Counts one AI help against the signed-in account (never the IP or device) and refuses
 * once that account reaches its daily limit. Must run after the auth middleware.
 * If the counter store is unreachable the request is allowed, so a database hiccup never
 * blocks her own app; the per-minute limiter still applies.
 */
export function createAiDailyQuota(
  usage: UsageStore,
  limit: number = AI_DAILY_LIMIT_PER_ACCOUNT,
  today: () => string
): MiddlewareHandler {
  return async (c, next) => {
    const auth = c.get('auth') as { userId?: string } | undefined;
    if (!auth?.userId) return next();
    // An unreachable counter store allows the request (see the note above).
    const allowed = await usage
      .consume(auth.userId, 'ai', today(), limit)
      .then((r) => r.allowed)
      .catch(() => true);
    if (!allowed) {
      return c.json(
        {
          data: null,
          error: {
            code: 'AI_DAILY_LIMIT',
            message: "You've used today's AI helps. They come back at midnight.",
          },
          message: "You've used today's AI helps. They come back at midnight.",
        },
        429
      );
    }
    return next();
  };
}
