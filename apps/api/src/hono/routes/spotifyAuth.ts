import crypto from 'node:crypto';
import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { ServerConfig } from '../../config.ts';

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
  /** Cookie value of the browser that started; only that browser may finish and collect (ADR-067). */
  browserKey: string;
  expiresAt: number;
}

interface CompletedSpotifyHandoff {
  ok: boolean;
  session: SpotifyBridgeSession | null;
  error: string | null;
  /** Null only for local development, where the popup (127.0.0.1) and the app (localhost) differ. */
  browserKey: string | null;
  expiresAt: number;
}

const BROWSER_COOKIE = 'chestlist_spotify_auth';

function isSameBrowser(c: Context, browserKey: string): boolean {
  const a = Buffer.from(getCookie(c, BROWSER_COOKIE) ?? '');
  const b = Buffer.from(browserKey);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  // Read-only listening history, used only to personalize diary song suggestions
  'user-top-read',
  'user-read-recently-played',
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
 * Local/production Spotify PKCE OAuth bridge on Hono v4.
 * Delivers the completed Spotify session back to Chestlist via BOTH:
 * 1. `window.opener.postMessage` (with COOP allow-popups), AND
 * 2. Single-use server-side handoff polling (`GET /api/spotify/result?handoffId=...`),
 *    so connecting works 100% reliably on `localhost:3000` even if the browser severs `window.opener`.
 */
export function createHonoSpotifyAuthRouter(config: ServerConfig) {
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

  return (
    new Hono()
      .get('/api/spotify/start', (c) => {
        pruneExpired();
        const qClientId = c.req.query('clientId');
        const rawClientId =
          qClientId && qClientId.trim()
            ? qClientId.trim()
            : (process.env.VITE_SPOTIFY_CLIENT_ID || '').trim();

        const fallbackOrigin = `http://localhost:${config.port}`;
        const qReturnOrigin = c.req.query('returnOrigin');
        const rawReturnOrigin =
          qReturnOrigin && qReturnOrigin.trim() ? qReturnOrigin.trim() : fallbackOrigin;

        const qHandoffId = c.req.query('handoffId');
        const rawHandoffId =
          qHandoffId && /^[a-zA-Z0-9_-]{12,64}$/.test(qHandoffId)
            ? qHandoffId
            : base64Url(crypto.randomBytes(18));

        if (!rawClientId || !/^[a-zA-Z0-9]{16,64}$/.test(rawClientId)) {
          return c.json(
            {
              error: 'bad_request',
              message: 'A valid Spotify Client ID is required.',
            },
            400
          );
        }

        if (!isAllowedReturnOrigin(rawReturnOrigin, config)) {
          return c.json(
            {
              error: 'bad_request',
              message: 'Return origin is not allowed.',
            },
            400
          );
        }

        const returnOrigin = new URL(rawReturnOrigin).origin;
        const redirectUri = computeSpotifyRedirectUri(returnOrigin);
        const verifier = base64Url(crypto.randomBytes(48));
        const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
        const state = base64Url(crypto.randomBytes(18));

        const browserKey = base64Url(crypto.randomBytes(24));
        setCookie(c, BROWSER_COOKIE, browserKey, {
          httpOnly: true,
          secure: config.isProd,
          sameSite: 'Lax',
          path: '/',
          maxAge: 10 * 60,
        });

        pendingStates.set(state, {
          verifier,
          clientId: rawClientId,
          redirectUri,
          returnOrigin,
          handoffId: rawHandoffId,
          browserKey,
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

        return c.redirect(`https://accounts.spotify.com/authorize?${authParams.toString()}`, 302);
      })
      // Single-use polling endpoint called by the Chestlist parent tab (same-origin, zero COOP/CORS issues)
      .get('/api/spotify/result', (c) => {
        pruneExpired();
        const handoffId = (c.req.query('handoffId') ?? '').trim();
        c.header('Cache-Control', 'no-store');
        if (!handoffId || !completedHandoffs.has(handoffId)) {
          return c.json({ ready: false }, 200);
        }

        const result = completedHandoffs.get(handoffId)!;
        // Knowing the handoff id is not enough: someone else could have chosen it in a link.
        if (result.browserKey && !isSameBrowser(c, result.browserKey)) {
          return c.json({ ready: false }, 200);
        }
        completedHandoffs.delete(handoffId); // single-use delivery
        return c.json(
          {
            ready: true,
            ok: result.ok,
            session: result.session,
            error: result.error,
          },
          200
        );
      })
      .get('/spotify-callback', async (c, next) => {
        pruneExpired();
        const state = c.req.query('state') ?? '';
        const code = c.req.query('code') ?? '';
        const errorParam = c.req.query('error') ?? '';

        // If this callback wasn't initiated by our server bridge, let the SPA fallback handle it
        if (!state || !pendingStates.has(state)) {
          return next();
        }

        const pending = pendingStates.get(state)!;
        if (!isSameBrowser(c, pending.browserKey)) return next();
        pendingStates.delete(state);

        const recordAndSend = (params: Parameters<typeof renderPopupResultPage>[0]) => {
          completedHandoffs.set(pending.handoffId, {
            ok: params.ok,
            session: params.session ?? null,
            error: params.error ?? null,
            browserKey: pending.redirectUri.startsWith(`${pending.returnOrigin}/`) ? pending.browserKey : null,
            expiresAt: Date.now() + 5 * 60_000,
          });

          // Render flags any line containing "error" as an error, so successes avoid that word.
          if (params.ok) {
            console.info(
              `[Chestlist][Spotify] connected premium=${params.session?.isPremium ? 'yes' : 'no'}`
            );
          } else {
            console.warn('[Chestlist][Spotify] connect failed:', params.error ?? 'unknown');
          }

          const { html, nonce } = renderPopupResultPage(params);
          c.header('Cross-Origin-Opener-Policy', 'unsafe-none');
          c.header('Cache-Control', 'no-store');
          c.header(
            'Content-Security-Policy',
            `default-src 'self'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'`
          );
          return c.html(html, 200);
        };

        if (errorParam) {
          const msg =
            errorParam === 'access_denied'
              ? 'Spotify sign-in was cancelled.'
              : `Spotify returned an error: ${errorParam}`;
          return recordAndSend({
            ok: false,
            title: 'Spotify not connected',
            message: msg,
            returnOrigin: pending.returnOrigin,
            error: msg,
          });
        }

        if (!code) {
          return recordAndSend({
            ok: false,
            title: 'Missing authorization code',
            message: 'Spotify did not return an authorization code. Please try again.',
            returnOrigin: pending.returnOrigin,
            error: 'Missing authorization code from Spotify.',
          });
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
            return recordAndSend({
              ok: false,
              title: 'Could not finish Spotify login',
              message: msg,
              returnOrigin: pending.returnOrigin,
              error: msg,
            });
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

          return recordAndSend({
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
          return recordAndSend({
            ok: false,
            title: 'Connection error',
            message: msg,
            returnOrigin: pending.returnOrigin,
            error: msg,
          });
        }
      })
  );
}
