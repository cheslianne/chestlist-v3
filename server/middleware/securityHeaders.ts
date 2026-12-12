import helmet from 'helmet';
import cors from 'cors';
import type { Express } from 'express';
import type { ServerConfig } from '../config.ts';

export function applySecurityMiddleware(app: Express, config: ServerConfig): void {
  app.disable('x-powered-by');

  app.use(
    helmet({
      // Relax CSP only in development so Vite inline modules work seamlessly
      contentSecurityPolicy: config.isProd
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'", 'https://sdk.scdn.co'],
              styleSrc: ["'self'", "'unsafe-inline'"],
              imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
              mediaSrc: ["'self'", 'blob:', 'https:'],
              fontSrc: ["'self'", 'data:'],
              frameSrc: ["'self'", 'https://sdk.scdn.co'],
              connectSrc: [
                "'self'",
                ...(config.supabaseUrl ? [config.supabaseUrl] : []),
                'https://*.supabase.co',
                'https://accounts.spotify.com',
                'https://api.spotify.com',
                'https://*.scdn.co',
                'https://*.spotify.com',
                'wss://*.spotify.com',
              ],
              frameAncestors: ["'none'"],
              objectSrc: ["'none'"],
              baseUri: ["'self'"],
            },
          }
        : false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      // Send only our origin cross-site so the Spotify bridge can verify where sign-in started
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        // Allow same-origin / server-to-server requests without Origin header
        if (!origin) {
          callback(null, true);
          return;
        }
        if (!config.isProd || config.allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed by CORS policy.'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Health-Sync-Token'],
    })
  );
}
