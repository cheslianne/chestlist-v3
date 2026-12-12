import crypto from 'node:crypto';
import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import type { ServerConfig } from '../config.ts';

export interface SpotifyBridgeSession {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  clientId: string;
  displayName: string;
  isPremium: boolean;
}

interface PendingSpotifyAuth {
  verifier: string;
  clientId: string;
  redirectUri: string;
  returnOrigin: string;
  handoffId: string;
  expiresAt: number;
}

interface CompletedSpotifyHandoff {
  ok: boolean;
  session: SpotifyBridgeSession | null;
  error: string | null;
  expiresAt: number;
}

const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
].join(' ');

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function isAllowedReturnOrigin(origin: string, config: ServerConfig): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const normalized = parsed.origin;
    if (!config.isProd) {
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return true;
      }
    }
    if (config.appUrl && new URL(config.appUrl).origin === normalized) return true;
    return config.allowedOrigins.some((allowed) => {
      try {
        return new URL(allowed).origin === normalized;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

/**
 * Only the Chestlist tab itself may open a Spotify handoff. Otherwise an attacker could send a
 * victim a /start link carrying an attacker-chosen handoffId, then poll /result for the victim's tokens.
 */
export function isTrustedSpotifyStartRequest(req: Request, config: ServerConfig): boolean {
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite === 'same-origin') return true;

  const referer = typeof req.headers.referer === 'string' ? req.headers.referer : '';
  if (referer) {
    try {
      return isAllowedReturnOrigin(new URL(referer).origin, config);
    } catch {
      return false;
    }
  }
  // No Referer: only trust a direct user navigation, never a cross-site link
  return fetchSite === 'none';
}

function computeSpotifyRedirectUri(returnOrigin: string): string {
  const parsed = new URL(returnOrigin);
  // Spotify forbids `localhost` aliases as redirect URIs — always use 127.0.0.1 loopback for local dev
  if (parsed.hostname.toLowerCase() === 'localhost') {
    parsed.hostname = '127.0.0.1';
  }
  return `${parsed.origin}/spotify-callback`;
}

function renderPopupResultPage(params: {
  ok: boolean;
  title: string;
  message: string;
  returnOrigin: string;
  session?: SpotifyBridgeSession;
  error?: string;
}): { html: string; nonce: string } {
  const nonce = crypto.randomBytes(16).toString('base64');
  const payload = {
    type: 'CHESTLIST_SPOTIFY_AUTH_RESULT',
    ok: params.ok,
    session: params.session ?? null,
    error: params.error ?? null,
  };

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Chestlist · Spotify</title>
  <style>
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
      font-family: system-ui, -apple-system, sans-serif; background:#F5EFEA; color:#3E332C; padding:24px; }
    .card { max-width:360px; width:100%; background:#FFFDFB; border:1px solid #E3D6CC;
      border-radius:20px; padding:24px; text-align:center; box-shadow:0 12px 30px rgba(62,51,44,0.08); }
    h1 { font-size:18px; margin:0 0 8px; }
    p { font-size:13px; color:#746458; line-height:1.5; margin:0 0 16px; }
    button { background:#A54E35; color:#fff; border:none; border-radius:999px; padding:10px 20px;
      font-weight:700; font-size:13px; cursor:pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(params.title)}</h1>
    <p>${escapeHtml(params.message)}</p>
    <button type="button" id="close-btn">Close window</button>
  </div>
  <script nonce="${nonce}">
    (function () {
      var payload = ${safeInlineJson(payload)};
      var targetOrigin = ${safeInlineJson(params.returnOrigin)};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, targetOrigin);
        }
      } catch (e) {}
      if (payload.ok) {
        setTimeout(function () {
          try { window.close(); } catch (e) {}
        }, 250);
      }
      var btn = document.getElementById('close-btn');
      if (btn) {
        btn.addEventListener('click', function () {
          try { window.close(); } catch (e) {}
          setTimeout(function () {
            if (!window.closed) {
              window.location.replace(targetOrigin + '/');
            }
          }, 150);
        });
      }
    })();
  </script>
</body>
</html>`;

  return { html, nonce };
}

/**
 * Local/production Spotify PKCE OAuth bridge.
 * Delivers the completed Spotify session back to Chestlist via BOTH:
 * 1. `window.opener.postMessage` (with COOP allow-popups), AND
 * 2. Single-use server-side handoff polling (`GET /api/spotify/result?handoffId=...`),
 *    so connecting works 100% reliably on `localhost:3000` even if the browser severs `window.opener`.
 */
export function createSpotifyAuthRouter(
  config: ServerConfig,
  startLimiter: RequestHandler = (_req, _res, next) => next()
): Router {
  const router = Router();
  const pendingStates = new Map<string, PendingSpotifyAuth>();
  const completedHandoffs = new Map<string, CompletedSpotifyHandoff>();

  function pruneExpired(): void {
    const now = Date.now();
    for (const [key, val] of pendingStates.entries()) {
      if (val.expiresAt <= now) pendingStates.delete(key);
    }
    for (const [key, val] of completedHandoffs.entries()) {
      if (val.expiresAt <= now) completedHandoffs.delete(key);
    }
    if (pendingStates.size > 50) {
      const oldest = pendingStates.keys().next().value;
      if (oldest) pendingStates.delete(oldest);
    }
    if (completedHandoffs.size > 50) {
      const oldest = completedHandoffs.keys().next().value;
      if (oldest) completedHandoffs.delete(oldest);
    }
  }

  router.get('/api/spotify/start', startLimiter, (req: Request, res: Response) => {
    pruneExpired();
    if (!isTrustedSpotifyStartRequest(req, config)) {
      res.status(403).json({
        error: 'forbidden',
        message: 'Start Spotify sign-in from inside Chestlist.',
      });
      return;
    }
    const rawClientId =
      typeof req.query.clientId === 'string' && req.query.clientId.trim()
        ? req.query.clientId.trim()
        : (process.env.VITE_SPOTIFY_CLIENT_ID || '').trim();

    const fallbackOrigin = `http://localhost:${config.port}`;
    const rawReturnOrigin =
      typeof req.query.returnOrigin === 'string' && req.query.returnOrigin.trim()
        ? req.query.returnOrigin.trim()
        : fallbackOrigin;

    const rawHandoffId =
      typeof req.query.handoffId === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(req.query.handoffId)
        ? req.query.handoffId
        : base64Url(crypto.randomBytes(18));

    if (!rawClientId || !/^[a-zA-Z0-9]{16,64}$/.test(rawClientId)) {
      res.status(400).json({
        error: 'bad_request',
        message: 'A valid Spotify Client ID is required.',
      });
      return;
    }

    if (!isAllowedReturnOrigin(rawReturnOrigin, config)) {
      res.status(400).json({
        error: 'bad_request',
        message: 'Return origin is not allowed.',
      });
      return;
    }

    const returnOrigin = new URL(rawReturnOrigin).origin;
    const redirectUri = computeSpotifyRedirectUri(returnOrigin);
    const verifier = base64Url(crypto.randomBytes(48));
    const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
    const state = base64Url(crypto.randomBytes(18));

    pendingStates.set(state, {
      verifier,
      clientId: rawClientId,
      redirectUri,
      returnOrigin,
      handoffId: rawHandoffId,
      expiresAt: Date.now() + 10 * 60_000,
    });

    const authParams = new URLSearchParams({
      response_type: 'code',
      client_id: rawClientId,
      scope: SPOTIFY_SCOPES,
      redirect_uri: redirectUri,
      state,
      code_challenge_method: 'S256',
      code_challenge: challenge,
    });

    res.redirect(302, `https://accounts.spotify.com/authorize?${authParams.toString()}`);
  });

  // Single-use polling endpoint called by the Chestlist parent tab (same-origin, zero COOP/CORS issues)
  router.get('/api/spotify/result', (req: Request, res: Response) => {
    pruneExpired();
    const handoffId = typeof req.query.handoffId === 'string' ? req.query.handoffId.trim() : '';
    if (!handoffId || !completedHandoffs.has(handoffId)) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ready: false });
      return;
    }

    const result = completedHandoffs.get(handoffId)!;
    completedHandoffs.delete(handoffId); // single-use delivery
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ready: true,
      ok: result.ok,
      session: result.session,
      error: result.error,
    });
  });

  router.get('/spotify-callback', async (req: Request, res: Response, next: NextFunction) => {
    pruneExpired();
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const errorParam = typeof req.query.error === 'string' ? req.query.error : '';

    // If this callback wasn't initiated by our server bridge, let the SPA fallback handle it
    if (!state || !pendingStates.has(state)) {
      next();
      return;
    }

    const pending = pendingStates.get(state)!;
    pendingStates.delete(state);

    const recordAndSend = (params: Parameters<typeof renderPopupResultPage>[0]) => {
      completedHandoffs.set(pending.handoffId, {
        ok: params.ok,
        session: params.session ?? null,
        error: params.error ?? null,
        expiresAt: Date.now() + 5 * 60_000,
      });

      console.info('[Chestlist][Spotify]', {
        ok: params.ok,
        isPremium: params.session?.isPremium ?? false,
        error: params.error ?? null,
      });

      const { html, nonce } = renderPopupResultPage(params);
      res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'self'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'`
      );
      res.status(200).type('html').send(html);
    };

    if (errorParam) {
      const msg =
        errorParam === 'access_denied'
          ? 'Spotify sign-in was cancelled.'
          : `Spotify returned an error: ${errorParam}`;
      recordAndSend({
        ok: false,
        title: 'Spotify not connected',
        message: msg,
        returnOrigin: pending.returnOrigin,
        error: msg,
      });
      return;
    }

    if (!code) {
      recordAndSend({
        ok: false,
        title: 'Missing authorization code',
        message: 'Spotify did not return an authorization code. Please try again.',
        returnOrigin: pending.returnOrigin,
        error: 'Missing authorization code from Spotify.',
      });
      return;
    }

    try {
      const tokenBody = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: pending.redirectUri,
        client_id: pending.clientId,
        code_verifier: pending.verifier,
      });

      const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
        signal: AbortSignal.timeout(8000),
      });

      if (!tokenRes.ok) {
        const errJson = (await tokenRes.json().catch(() => ({}))) as {
          error_description?: string;
          error?: string;
        };
        const msg =
          errJson.error_description ||
          errJson.error ||
          `Spotify rejected token exchange (${tokenRes.status}). Make sure Redirect URI is set to ${pending.redirectUri}.`;
        recordAndSend({
          ok: false,
          title: 'Could not finish Spotify login',
          message: msg,
          returnOrigin: pending.returnOrigin,
          error: msg,
        });
        return;
      }

      const tokenData = (await tokenRes.json()) as {
        access_token: string;
        refresh_token?: string;
        expires_in?: number;
      };

      let displayName = 'Spotify Member';
      let isPremium = true;
      try {
        const meRes = await fetch('https://api.spotify.com/v1/me', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
          signal: AbortSignal.timeout(5000),
        });
        if (meRes.ok) {
          const me = (await meRes.json()) as { display_name?: string; product?: string };
          if (me.display_name) displayName = me.display_name;
          if (typeof me.product === 'string') {
            isPremium = me.product.toLowerCase() === 'premium';
          }
        }
      } catch {
        // default safely if /me temporarily fails
      }

      const session: SpotifyBridgeSession = {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token ?? null,
        expiresAt: Date.now() + Math.max(300, Number(tokenData.expires_in) || 3600) * 1000,
        clientId: pending.clientId,
        displayName,
        isPremium,
      };

      recordAndSend({
        ok: true,
        title: 'Spotify Premium Connected!',
        message: isPremium
          ? `Signed in as ${displayName}. You can close this window if it doesn't close automatically.`
          : `Signed in as ${displayName}. Note: full-song streaming needs Spotify Premium.`,
        returnOrigin: pending.returnOrigin,
        session,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error connecting to Spotify.';
      recordAndSend({
        ok: false,
        title: 'Connection error',
        message: msg,
        returnOrigin: pending.returnOrigin,
        error: msg,
      });
    }
  });

  return router;
}
