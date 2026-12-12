import rateLimit from 'express-rate-limit';

export function createRateLimiters(enabled: boolean = true, isProd: boolean = true) {
  const skip = () => !enabled;

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: isProd ? 120 : 600,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip,
    message: {
      data: null,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please wait a moment and try again.',
      },
    },
  });

  const aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip,
    message: {
      data: null,
      error: {
        code: 'AI_RATE_LIMITED',
        message: 'AI helper is taking a quick breather. Try again in a minute.',
      },
    },
  });

  const pinLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip,
    message: {
      data: null,
      error: {
        code: 'PIN_RATE_LIMITED',
        message: 'Too many PIN requests. Please wait before trying again.',
      },
    },
  });

  // Spotify sign-in starts are rare; capping them stops floods from evicting real pending logins
  const spotifyStartLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip,
    message: {
      error: 'rate_limited',
      message: 'Too many Spotify sign-in attempts. Please wait a few minutes and try again.',
    },
  });

  return { apiLimiter, aiLimiter, pinLimiter, spotifyStartLimiter };
}
