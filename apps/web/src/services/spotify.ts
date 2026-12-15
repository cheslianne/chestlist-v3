import {
  buildSpotifyAuthorizeUrl,
  getPrimarySpotifyArtist,
  getSpotifyRedirectUri,
  isLocalhostAlias,
  mergeListeningTaste,
  parseSpotifyTopArtists,
  parseSpotifyTracks,
  pickBestSpotifyTrack,
  type ListeningTaste,
  type ResolvedSpotifyTrack,
  type SpotifyTrackCandidate,
} from '@chestlist/domain/spotify';

const STORAGE_SESSION_KEY = 'chestlist_spotify_session_v1';
const STORAGE_PKCE_KEY = 'chestlist_spotify_pkce_v1';
const STORAGE_CLIENT_ID_KEY = 'chestlist_spotify_client_id_v1';
const AUTH_MESSAGE_TYPE = 'CHESTLIST_SPOTIFY_AUTH_RESULT';

export interface SpotifySession {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  clientId: string;
  displayName: string;
  isPremium: boolean;
}

interface PendingPkce {
  verifier: string;
  state: string;
  clientId: string;
  redirectUri: string;
  createdAt: number;
}

// Minimal TypeScript surface for Spotify's official Web Playback SDK
interface SpotifySdkTrack {
  uri: string;
  duration_ms: number;
}

interface SpotifySdkPlaybackState {
  paused: boolean;
  position: number;
  duration: number;
  track_window?: {
    current_track?: SpotifySdkTrack;
  };
}

interface SpotifySdkPlayer {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  addListener: (event: string, cb: (payload: Record<string, unknown>) => void) => boolean;
  removeListener: (event: string) => boolean;
  getCurrentState: () => Promise<SpotifySdkPlaybackState | null>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  activateElement?: () => Promise<void>;
}

declare global {
  interface Window {
    Spotify?: {
      Player: new (options: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifySdkPlayer;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

type SessionListener = (session: SpotifySession | null) => void;
const listeners = new Set<SessionListener>();

function emitSessionChange(session: SpotifySession | null): void {
  listeners.forEach((fn) => {
    try {
      fn(session);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeSpotifySession(listener: SessionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getConfiguredSpotifyClientId(): string {
  const envId = (import.meta.env?.VITE_SPOTIFY_CLIENT_ID || '').trim();
  if (envId) return envId;
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(STORAGE_CLIENT_ID_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveManualSpotifyClientId(clientId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = clientId.trim();
    if (clean) {
      window.localStorage.setItem(STORAGE_CLIENT_ID_KEY, clean);
    } else {
      window.localStorage.removeItem(STORAGE_CLIENT_ID_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Spotify's web player (Web Playback SDK) needs browser copy protection that Android Chrome
 * and installed web apps often lack: it reports playing but makes no sound. On phones Chestlist
 * plays the 30-second preview instead, and "Open full" plays the whole song in the Spotify app.
 */
export function canStreamSpotifyHere(): boolean {
  if (typeof navigator === 'undefined') return true;
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uaData && typeof uaData.mobile === 'boolean') return !uaData.mobile;
  return !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function getSpotifySession(): SpotifySession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SpotifySession>;
    if (!parsed || typeof parsed.accessToken !== 'string' || !parsed.accessToken) return null;
    return {
      accessToken: parsed.accessToken,
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : null,
      expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : 0,
      clientId: typeof parsed.clientId === 'string' ? parsed.clientId : getConfiguredSpotifyClientId(),
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : 'Spotify User',
      isPremium: Boolean(parsed.isPremium),
    };
  } catch {
    return null;
  }
}

function writeSpotifySession(session: SpotifySession | null): void {
  if (typeof window === 'undefined') return;
  try {
    const previous = getSpotifySession();
    // A new login (or logout) may change granted permissions: refetch listening taste.
    if (!session || !previous || previous.refreshToken !== session.refreshToken) {
      window.localStorage.removeItem('chestlist_spotify_taste_v1');
    }
    if (session) {
      window.localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(STORAGE_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
  emitSessionChange(session);
}

// Keep multiple tabs / popup callback synced automatically
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_SESSION_KEY) {
      emitSessionChange(getSpotifySession());
    }
  });
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function generatePkcePair(): Promise<{ verifier: string; challenge: string; state: string }> {
  const randomBytes = new Uint8Array(48);
  crypto.getRandomValues(randomBytes);
  const verifier = base64UrlEncode(randomBytes);

  const stateBytes = new Uint8Array(16);
  crypto.getRandomValues(stateBytes);
  const state = base64UrlEncode(stateBytes);

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge, state };
}

const STORAGE_HANDOFF_KEY = 'chestlist_spotify_handoff_v1';

let activeHandoffTimer: number | null = null;
let activeHandoffResolve: ((session: SpotifySession) => void) | null = null;
let activeHandoffReject: ((err: Error) => void) | null = null;
let activeHandoffPollInFlight = false;
let activeHandoffCleanupFns: Array<() => void> = [];

function clearActiveHandoff(): void {
  if (activeHandoffTimer !== null) {
    window.clearInterval(activeHandoffTimer);
    activeHandoffTimer = null;
  }
  activeHandoffCleanupFns.forEach((fn) => fn());
  activeHandoffCleanupFns = [];
  activeHandoffResolve = null;
  activeHandoffReject = null;
  activeHandoffPollInFlight = false;
  try {
    window.localStorage.removeItem(STORAGE_HANDOFF_KEY);
  } catch {
    // ignore storage errors
  }
}

export function isSpotifyConnectPending(): boolean {
  if (typeof window === 'undefined') return false;
  if (activeHandoffTimer !== null) return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_HANDOFF_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { handoffId?: string; expiresAt?: number };
    return Boolean(parsed.handoffId && parsed.expiresAt && parsed.expiresAt > Date.now());
  } catch {
    return false;
  }
}

export function cancelSpotifyConnect(): void {
  const reject = activeHandoffReject;
  clearActiveHandoff();
  reject?.(new Error('Spotify sign-in cancelled.'));
}

/**
 * Checks our same-origin Express handoff endpoint for a completed Spotify sign-in.
 * Works reliably even if Spotify's own COOP header severs `window.opener` or makes
 * `popup.closed` report true prematurely while the user is still logging in.
 */
export async function checkPendingSpotifyHandoff(): Promise<SpotifySession | null> {
  if (typeof window === 'undefined' || activeHandoffPollInFlight) return null;
  let handoffId: string;
  try {
    const raw = window.localStorage.getItem(STORAGE_HANDOFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { handoffId?: string; expiresAt?: number };
    if (!parsed.handoffId || !parsed.expiresAt || parsed.expiresAt <= Date.now()) {
      clearActiveHandoff();
      return null;
    }
    handoffId = parsed.handoffId;
  } catch {
    return null;
  }

  activeHandoffPollInFlight = true;
  try {
    const res = await fetch(
      `${window.location.origin}/api/spotify/result?handoffId=${encodeURIComponent(handoffId)}`,
      { cache: 'no-store' }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ready?: boolean;
      ok?: boolean;
      session?: SpotifySession | null;
      error?: string | null;
    };
    if (!data.ready) return null;

    const resolve = activeHandoffResolve;
    const reject = activeHandoffReject;
    clearActiveHandoff();

    if (data.ok && data.session?.accessToken) {
      writeSpotifySession(data.session);
      resolve?.(data.session);
      return data.session;
    }

    reject?.(new Error(data.error || 'Spotify sign-in did not complete.'));
    return null;
  } catch {
    return null;
  } finally {
    activeHandoffPollInFlight = false;
  }
}

// Recover completed Spotify sign-ins automatically whenever the browser tab regains focus
if (typeof window !== 'undefined') {
  window.addEventListener('focus', () => {
    void checkPendingSpotifyHandoff();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkPendingSpotifyHandoff();
    }
  });
}

/**
 * Initiates Spotify OAuth 2.0 PKCE inside a popup routed through our local Express
 * loopback bridge (`/api/spotify/start` -> `127.0.0.1/spotify-callback` -> `/api/spotify/result`).
 * Survives Chrome's cross-origin `popup.closed` quirk and popover unmounts!
 */
export async function startSpotifyConnect(overrideClientId?: string): Promise<SpotifySession> {
  if (typeof window === 'undefined') {
    throw new Error('Spotify connect is only available in the browser.');
  }

  const clientId = (overrideClientId ?? getConfiguredSpotifyClientId()).trim();
  if (!clientId) {
    throw new Error('Please paste your Spotify Client ID first.');
  }
  if (overrideClientId) {
    saveManualSpotifyClientId(clientId);
  }

  // Clear any stale previous attempt before opening a fresh popup
  clearActiveHandoff();

  const returnOrigin = window.location.origin;
  const loopbackOrigin = isLocalhostAlias(window.location.hostname)
    ? returnOrigin.replace('://localhost', '://127.0.0.1')
    : returnOrigin;

  const handoffBytes = new Uint8Array(18);
  crypto.getRandomValues(handoffBytes);
  const handoffId = base64UrlEncode(handoffBytes);
  const expiresAt = Date.now() + 5 * 60_000;

  try {
    window.localStorage.setItem(STORAGE_HANDOFF_KEY, JSON.stringify({ handoffId, expiresAt }));
  } catch {
    // ignore storage errors
  }

  const startUrl = `${loopbackOrigin}/api/spotify/start?clientId=${encodeURIComponent(
    clientId
  )}&returnOrigin=${encodeURIComponent(returnOrigin)}&handoffId=${encodeURIComponent(handoffId)}`;

  const width = 500;
  const height = 680;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  const popup = window.open(
    startUrl,
    'chestlist-spotify-auth',
    `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
  );

  if (!popup) {
    clearActiveHandoff();
    if (isLocalhostAlias(window.location.hostname)) {
      throw new Error(
        'Please allow the Spotify sign-in popup in Chrome (click the blocked popup icon in the address bar) and try again.'
      );
    }
    const { verifier, challenge, state } = await generatePkcePair();
    const redirectUri = getSpotifyRedirectUri(returnOrigin);
    const pending: PendingPkce = {
      verifier,
      state,
      clientId,
      redirectUri,
      createdAt: Date.now(),
    };
    window.localStorage.setItem(STORAGE_PKCE_KEY, JSON.stringify(pending));
    window.location.assign(
      buildSpotifyAuthorizeUrl({ clientId, redirectUri, codeChallenge: challenge, state })
    );
    return new Promise<SpotifySession>(() => {});
  }

  const allowedOrigins = new Set([returnOrigin, loopbackOrigin]);

  return new Promise<SpotifySession>((resolve, reject) => {
    const tryClosePopup = () => {
      try {
        popup.close();
      } catch {
        // ignore cross-origin close restrictions
      }
    };

    activeHandoffResolve = (session) => {
      tryClosePopup();
      resolve(session);
    };
    activeHandoffReject = reject;

    const onMessage = (event: MessageEvent) => {
      if (!allowedOrigins.has(event.origin)) return;
      const payload = event.data as {
        type?: string;
        ok?: boolean;
        session?: SpotifySession | null;
        error?: string | null;
      } | null;
      if (!payload || payload.type !== AUTH_MESSAGE_TYPE) return;

      if (payload.ok && payload.session?.accessToken) {
        const resFn = activeHandoffResolve;
        clearActiveHandoff();
        writeSpotifySession(payload.session);
        resFn?.(payload.session);
      } else if (payload.ok) {
        void checkPendingSpotifyHandoff();
      } else {
        const rejFn = activeHandoffReject;
        clearActiveHandoff();
        rejFn?.(new Error(payload.error || 'Spotify sign-in was cancelled.'));
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_SESSION_KEY && e.newValue) {
        const session = getSpotifySession();
        if (session) {
          const resFn = activeHandoffResolve;
          clearActiveHandoff();
          resFn?.(session);
        }
      }
    };

    window.addEventListener('message', onMessage);
    window.addEventListener('storage', onStorage);
    activeHandoffCleanupFns.push(
      () => window.removeEventListener('message', onMessage),
      () => window.removeEventListener('storage', onStorage)
    );

    // Poll our same-origin Express handoff endpoint calmly without ever falsely aborting on Spotify COOP's `popup.closed`
    activeHandoffTimer = window.setInterval(() => {
      if (Date.now() > expiresAt) {
        const rejFn = activeHandoffReject;
        clearActiveHandoff();
        rejFn?.(new Error('Spotify sign-in timed out. Please try again.'));
        return;
      }
      void checkPendingSpotifyHandoff();
    }, 1000);
  });
}

/**
 * Runs on `/spotify-callback` to exchange the PKCE authorization code for tokens,
 * check Spotify Premium status, save the session, and notify/close the popup window.
 */
export async function completeSpotifyCallback(): Promise<{
  ok: boolean;
  displayName?: string;
  isPremium?: boolean;
  error?: string;
}> {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'Browser environment required.' };
  }

  const params = new URLSearchParams(window.location.search);
  const errorParam = params.get('error');
  const code = params.get('code');
  const state = params.get('state');

  const notifyAndClose = (result: { ok: boolean; error?: string }) => {
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(
          { type: AUTH_MESSAGE_TYPE, ok: result.ok, error: result.error },
          window.location.origin
        );
        window.setTimeout(() => window.close(), 350);
      }
    } catch {
      // ignore cross-window close restrictions
    }
  };

  if (errorParam) {
    const msg =
      errorParam === 'access_denied'
        ? 'Spotify authorization was cancelled.'
        : `Spotify returned an error: ${errorParam}`;
    notifyAndClose({ ok: false, error: msg });
    return { ok: false, error: msg };
  }

  if (!code || !state) {
    const msg = 'Missing authorization code from Spotify.';
    notifyAndClose({ ok: false, error: msg });
    return { ok: false, error: msg };
  }

  let pending: PendingPkce | null = null;
  try {
    const raw = window.localStorage.getItem(STORAGE_PKCE_KEY);
    if (raw) pending = JSON.parse(raw) as PendingPkce;
  } catch {
    pending = null;
  }

  if (!pending || pending.state !== state || Date.now() - pending.createdAt > 15 * 60_000) {
    const msg = 'Spotify sign-in session expired or mismatched. Please try connecting again.';
    notifyAndClose({ ok: false, error: msg });
    return { ok: false, error: msg };
  }

  try {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: pending.redirectUri,
      client_id: pending.clientId,
      code_verifier: pending.verifier,
    });

    const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!tokenRes.ok) {
      const errJson = (await tokenRes.json().catch(() => ({}))) as {
        error_description?: string;
        error?: string;
      };
      const msg =
        errJson.error_description ||
        errJson.error ||
        `Spotify token exchange failed (${tokenRes.status}). Check your Redirect URI matches ${pending.redirectUri}.`;
      notifyAndClose({ ok: false, error: msg });
      return { ok: false, error: msg };
    }

    const tokenData = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    // Check profile & Premium tier
    let displayName = 'Spotify Member';
    let isPremium = true;
    try {
      const meRes = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (meRes.ok) {
        const me = (await meRes.json()) as { display_name?: string; product?: string };
        if (me.display_name) displayName = me.display_name;
        if (typeof me.product === 'string') {
          isPremium = me.product.toLowerCase() === 'premium';
        }
      }
    } catch {
      // keep defaults if /me temporarily fails
    }

    const session: SpotifySession = {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token ?? null,
      expiresAt: Date.now() + Math.max(300, Number(tokenData.expires_in) || 3600) * 1000,
      clientId: pending.clientId,
      displayName,
      isPremium,
    };

    window.localStorage.removeItem(STORAGE_PKCE_KEY);
    writeSpotifySession(session);
    notifyAndClose({ ok: true });
    return { ok: true, displayName, isPremium };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error connecting to Spotify.';
    notifyAndClose({ ok: false, error: msg });
    return { ok: false, error: msg };
  }
}

export async function getValidSpotifyAccessToken(): Promise<string | null> {
  const session = getSpotifySession();
  if (!session) return null;

  if (Date.now() < session.expiresAt - 60_000) {
    return session.accessToken;
  }

  if (!session.refreshToken || !session.clientId) {
    writeSpotifySession(null);
    return null;
  }

  try {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
      client_id: session.clientId,
    });
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) {
      writeSpotifySession(null);
      return null;
    }
    const data = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };
    const refreshed: SpotifySession = {
      ...session,
      accessToken: data.access_token,
      refreshToken: data.refresh_token || session.refreshToken,
      expiresAt: Date.now() + Math.max(300, Number(data.expires_in) || 3600) * 1000,
    };
    writeSpotifySession(refreshed);
    return refreshed.accessToken;
  } catch {
    return null;
  }
}

// ============================================================================
// Listening Taste (top + recent plays) for personalized diary song suggestions
// ============================================================================

const STORAGE_TASTE_KEY = 'chestlist_spotify_taste_v1';
const TASTE_TTL_MS = 12 * 60 * 60 * 1000;

interface CachedTaste {
  taste: ListeningTaste | null;
  needsReconnect: boolean;
  fetchedAt: number;
}

function readCachedTaste(): CachedTaste | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_TASTE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedTaste;
    return Date.now() - parsed.fetchedAt < TASTE_TTL_MS ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedTaste(value: CachedTaste | null) {
  if (typeof window === 'undefined') return;
  try {
    if (value) window.localStorage.setItem(STORAGE_TASTE_KEY, JSON.stringify(value));
    else window.localStorage.removeItem(STORAGE_TASTE_KEY);
  } catch {
    // storage unavailable: just refetch next time
  }
}

/** True when Spotify is connected but was approved before listening access was added. */
export function spotifyTasteNeedsReconnect(): boolean {
  return Boolean(getSpotifySession() && readCachedTaste()?.needsReconnect);
}

/**
 * Your top artists, top tracks and recent plays (names only), refreshed at most every 12h.
 * Returns null when Spotify isn't connected or access wasn't granted. Never throws.
 */
export async function getSpotifyListeningTaste(): Promise<ListeningTaste | null> {
  if (!getSpotifySession()) return null;
  const cached = readCachedTaste();
  if (cached) return cached.taste;

  const token = await getValidSpotifyAccessToken();
  if (!token) return null;
  const get = (path: string) =>
    fetch(`https://api.spotify.com/v1${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4000),
    });

  try {
    const [artistsRes, tracksRes, recentRes] = await Promise.all([
      get('/me/top/artists?time_range=medium_term&limit=20'),
      get('/me/top/tracks?time_range=short_term&limit=20'),
      get('/me/player/recently-played?limit=20'),
    ]);
    if ([artistsRes, tracksRes, recentRes].some((r) => r.status === 401 || r.status === 403)) {
      // Connected before listening access existed: ask to reconnect, don't retry for 12h.
      writeCachedTaste({ taste: null, needsReconnect: true, fetchedAt: Date.now() });
      return null;
    }
    const taste = mergeListeningTaste(
      artistsRes.ok ? parseSpotifyTopArtists(await artistsRes.json()) : [],
      tracksRes.ok ? parseSpotifyTracks(await tracksRes.json()) : [],
      recentRes.ok ? parseSpotifyTracks(await recentRes.json()) : []
    );
    const usable = taste.topArtists.length > 0 || taste.topTracks.length > 0 ? taste : null;
    writeCachedTaste({ taste: usable, needsReconnect: false, fetchedAt: Date.now() });
    return usable;
  } catch {
    return null;
  }
}

// ============================================================================
// Spotify Catalog Resolution (Full Track URI + Exact Duration + Crisp Artwork)
// ============================================================================

const spotifyTrackCache = new Map<string, ResolvedSpotifyTrack | null>();

export async function resolveSpotifyTrack(
  title: string,
  artist: string
): Promise<ResolvedSpotifyTrack | null> {
  const token = await getValidSpotifyAccessToken();
  if (!token) return null;

  const primaryArtist = getPrimarySpotifyArtist(artist);
  const cacheKey = `${title.trim().toLowerCase()}::${primaryArtist.toLowerCase()}`;
  if (spotifyTrackCache.has(cacheKey)) {
    return spotifyTrackCache.get(cacheKey) ?? null;
  }

  try {
    const cleanTitle = title.replace(/\s*\([^)]*\)/g, '').trim();
    const query = `track:${cleanTitle} artist:${primaryArtist}`;
    const url = `https://api.spotify.com/v1/search?type=track&limit=8&q=${encodeURIComponent(query)}`;
    let res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4500),
    });

    let items: SpotifyTrackCandidate[] = [];
    if (res.ok) {
      const json = (await res.json()) as { tracks?: { items?: SpotifyTrackCandidate[] } };
      items = json.tracks?.items ?? [];
    }

    // Broaden query if strict field filter returned 0 hits (helps K-Pop / C-Pop / OPM transliterations)
    if (items.length === 0) {
      const broadUrl = `https://api.spotify.com/v1/search?type=track&limit=8&q=${encodeURIComponent(`${cleanTitle} ${primaryArtist}`)}`;
      res = await fetch(broadUrl, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const json = (await res.json()) as { tracks?: { items?: SpotifyTrackCandidate[] } };
        items = json.tracks?.items ?? [];
      }
    }

    const best = pickBestSpotifyTrack(title, primaryArtist, items, 28);
    spotifyTrackCache.set(cacheKey, best);
    return best;
  } catch {
    return null;
  }
}

// ============================================================================
// Official Spotify Web Playback SDK Singleton Controller
// ============================================================================

let sdkLoadPromise: Promise<void> | null = null;
let sdkPlayer: SpotifySdkPlayer | null = null;
let sdkDeviceId: string | null = null;
let sdkReadyPromise: Promise<string> | null = null;
let activePollTimer: number | null = null;
let activeClipOwnerId: string | null = null;

function clearActivePoll(): void {
  if (activePollTimer !== null) {
    window.clearInterval(activePollTimer);
    activePollTimer = null;
  }
}

function loadSpotifySdkScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser required.'));
  }
  if (window.Spotify?.Player) {
    return Promise.resolve();
  }
  if (sdkLoadPromise) {
    return sdkLoadPromise;
  }

  sdkLoadPromise = new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      sdkLoadPromise = null;
      reject(new Error('Spotify Web Playback SDK timed out while loading.'));
    }, 10_000);

    const prevReady = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => {
      window.clearTimeout(timeout);
      prevReady?.();
      resolve();
    };

    const existing = document.getElementById('chestlist-spotify-sdk');
    if (!existing) {
      const script = document.createElement('script');
      script.id = 'chestlist-spotify-sdk';
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        sdkLoadPromise = null;
        reject(new Error('Could not load Spotify Web Playback SDK.'));
      };
      document.body.appendChild(script);
    }
  });

  return sdkLoadPromise;
}

export async function ensureSpotifyPlayerReady(): Promise<string> {
  const token = await getValidSpotifyAccessToken();
  if (!token) {
    throw new Error('Connect your Spotify Premium account first.');
  }

  if (sdkPlayer && sdkDeviceId) {
    await sdkPlayer.activateElement?.().catch(() => {});
    return sdkDeviceId;
  }

  if (sdkReadyPromise) {
    return sdkReadyPromise;
  }

  sdkReadyPromise = (async () => {
    await loadSpotifySdkScript();
    if (!window.Spotify?.Player) {
      throw new Error('Spotify Web Playback SDK did not initialize.');
    }

    return new Promise<string>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        sdkReadyPromise = null;
        reject(
          new Error(
            'Spotify player took too long to connect. Check ad-blockers or Spotify Premium status.'
          )
        );
      }, 12_000);

      const player = new window.Spotify!.Player({
        name: 'Chestlist Diary Player',
        getOAuthToken: (cb) => {
          void getValidSpotifyAccessToken().then((fresh) => {
            if (fresh) cb(fresh);
          });
        },
        volume: 0.85,
      });

      player.addListener('ready', (payload) => {
        const deviceId = String(payload.device_id || '');
        window.clearTimeout(timeout);
        sdkPlayer = player;
        sdkDeviceId = deviceId;
        resolve(deviceId);
      });

      player.addListener('not_ready', () => {
        sdkDeviceId = null;
      });

      player.addListener('account_error', () => {
        window.clearTimeout(timeout);
        sdkReadyPromise = null;
        reject(new Error('Full-song Spotify playback requires an active Spotify Premium account.'));
      });

      player.addListener('authentication_error', () => {
        window.clearTimeout(timeout);
        sdkReadyPromise = null;
        writeSpotifySession(null);
        reject(new Error('Your Spotify session expired. Please reconnect Spotify Premium.'));
      });

      player.addListener('initialization_error', (payload) => {
        window.clearTimeout(timeout);
        sdkReadyPromise = null;
        reject(
          new Error(
            String(payload.message || 'Browser blocked Spotify DRM playback (Widevine required).')
          )
        );
      });

      void player.activateElement?.().catch(() => {});
      void player.connect().then((connected) => {
        if (!connected) {
          window.clearTimeout(timeout);
          sdkReadyPromise = null;
          reject(new Error('Could not connect to Spotify Web Playback SDK.'));
        }
      });
    });
  })();

  return sdkReadyPromise;
}

export interface PlaySpotifyClipOptions {
  ownerId: string;
  uri: string;
  startSec: number;
  endSec: number;
  loop: boolean;
  onProgress: (sec: number) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
}

// -----------------------------------------------------------------------------
// Phones (ADR-038): Chestlist can't make Spotify sound inside the browser there, so it plays
// the clip in the person's own Spotify app through Spotify Connect and follows its progress.
// -----------------------------------------------------------------------------

/** Spotify Connect: play happened on the person's Spotify app (not in this page). */
let remotePlaybackActive = false;

export const OPEN_SPOTIFY_APP_MESSAGE =
  'Open the Spotify app on this phone once (it can stay in the background), then tap play again.';

async function spotifyApi(token: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`https://api.spotify.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
}

interface SpotifyDevice {
  id: string | null;
  is_active: boolean;
  is_restricted: boolean;
  type: string;
  supports_volume?: boolean;
  volume_percent?: number | null;
}

/** The Spotify app to play on: the active one, else this phone, else any controllable device. */
export function pickSpotifyAppDevice(devices: readonly SpotifyDevice[]): string | null {
  return pickDevice(devices)?.id ?? null;
}

function pickDevice(devices: readonly SpotifyDevice[]): SpotifyDevice | null {
  const usable = devices.filter((d) => d.id && !d.is_restricted);
  return (
    usable.find((d) => d.is_active) ??
    usable.find((d) => d.type.toLowerCase() === 'smartphone') ??
    usable[0] ??
    null
  );
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** Volume to put back after a muted start; restored on landing, pause, end or error. */
let pendingVolumeRestore: { token: string; deviceId: string; volume: number } | null = null;

async function restoreSpotifyVolume(): Promise<void> {
  const pending = pendingVolumeRestore;
  if (!pending) return;
  pendingVolumeRestore = null;
  await spotifyApi(
    pending.token,
    `/me/player/volume?volume_percent=${pending.volume}&device_id=${encodeURIComponent(pending.deviceId)}`,
    { method: 'PUT' }
  ).catch(() => null);
}

async function readPlayerState(token: string) {
  const res = await spotifyApi(token, '/me/player').catch(() => null);
  if (!res || res.status !== 200) return null;
  return (await res.json().catch(() => null)) as {
    is_playing?: boolean;
    progress_ms?: number;
    item?: { uri?: string } | null;
  } | null;
}

async function playClipOnSpotifyApp(options: PlaySpotifyClipOptions): Promise<void> {
  const token = await getValidSpotifyAccessToken();
  if (!token) throw new Error('Spotify session expired. Please reconnect.');

  const fail = async (msg: string): Promise<never> => {
    await restoreSpotifyVolume();
    options.onError?.(msg);
    throw new Error(msg);
  };
  const stillMine = () => activeClipOwnerId === options.ownerId;

  const devicesRes = await spotifyApi(token, '/me/player/devices').catch(() => null);
  const devices = devicesRes?.ok
    ? (((await devicesRes.json().catch(() => ({}))) as { devices?: SpotifyDevice[] }).devices ?? [])
    : [];
  const device = pickDevice(devices);
  if (!device?.id) return fail(OPEN_SPOTIFY_APP_MESSAGE);
  const deviceId = device.id;
  const onDevice = `device_id=${encodeURIComponent(deviceId)}`;
  const startMs = Math.max(0, Math.round(options.startSec * 1000));
  const startsLater = startMs > 1500;

  // 1. Spotify's phone app ignores the start second when it isn't the active player yet,
  //    so make it active first, without playing (ADR-038).
  if (!device.is_active) {
    await spotifyApi(token, '/me/player', {
      method: 'PUT',
      body: JSON.stringify({ device_ids: [deviceId], play: false }),
    }).catch(() => null);
    await sleep(600);
  }

  // 2. Where Spotify allows it, start muted so a jump from 0:00 to the part can't be heard.
  if (startsLater && device.supports_volume && typeof device.volume_percent === 'number') {
    pendingVolumeRestore = { token, deviceId, volume: device.volume_percent };
    await spotifyApi(token, `/me/player/volume?volume_percent=0&${onDevice}`, {
      method: 'PUT',
    }).catch(() => null);
  }

  const res = await spotifyApi(token, `/me/player/play?${onDevice}`, {
    method: 'PUT',
    body: JSON.stringify({ uris: [options.uri], position_ms: startMs }),
  }).catch(() => null);
  if (!res) return fail('Could not reach Spotify. Check your connection and try again.');
  if (!res.ok) {
    if (res.status === 404) return fail(OPEN_SPOTIFY_APP_MESSAGE);
    if (res.status === 403) return fail('Spotify Premium is required to play full songs from Chestlist.');
    return fail(`Spotify playback error (${res.status}).`);
  }
  remotePlaybackActive = true;
  options.onProgress(options.startSec);

  // 3. Make sure it is at the picked part (jump if it started at 0:00), then unmute.
  let knownSec = options.startSec;
  if (startsLater) {
    for (let check = 0; check < 8 && stillMine(); check += 1) {
      await sleep(check === 0 ? 400 : 350);
      const state = await readPlayerState(token);
      if (!state) continue;
      knownSec = (state.progress_ms ?? 0) / 1000;
      if (knownSec >= options.startSec - 2) break;
      if (check % 2 === 0) {
        await spotifyApi(token, `/me/player/seek?position_ms=${startMs}&${onDevice}`, {
          method: 'PUT',
        }).catch(() => null);
      }
    }
    await restoreSpotifyVolume();
    if (!stillMine()) return;
    if (knownSec < options.startSec - 2) knownSec = options.startSec;
  }

  // 4. Follow progress: ask Spotify every ~1.5 s, move the bar smoothly in between.
  let knownAt = Date.now();
  let playing = true;
  let ticks = 0;
  let finishing = false;
  activePollTimer = window.setInterval(async () => {
    if (!stillMine()) {
      clearActivePoll();
      return;
    }
    ticks += 1;
    if (ticks % 6 === 0) {
      const state = await readPlayerState(token);
      if (state) {
        if (state.item?.uri && state.item.uri !== options.uri) {
          // The person changed songs in Spotify: stop following.
          clearActivePoll();
          remotePlaybackActive = false;
          options.onEnded?.();
          return;
        }
        knownSec = (state.progress_ms ?? 0) / 1000;
        knownAt = Date.now();
        playing = Boolean(state.is_playing);
      }
    }
    const posSec = playing ? knownSec + (Date.now() - knownAt) / 1000 : knownSec;
    options.onProgress(posSec);

    if (playing && !finishing && posSec >= options.endSec - 0.25) {
      finishing = true;
      if (options.loop) {
        await spotifyApi(token, `/me/player/seek?position_ms=${startMs}&${onDevice}`, {
          method: 'PUT',
        }).catch(() => null);
        knownSec = options.startSec;
        knownAt = Date.now();
        finishing = false;
        options.onProgress(options.startSec);
      } else {
        clearActivePoll();
        await spotifyApi(token, '/me/player/pause', { method: 'PUT' }).catch(() => null);
        remotePlaybackActive = false;
        options.onProgress(options.startSec);
        options.onEnded?.();
      }
    }
  }, 250);
}

export async function playSpotifyClip(options: PlaySpotifyClipOptions): Promise<void> {
  clearActivePoll();
  activeClipOwnerId = options.ownerId;
  if (!canStreamSpotifyHere()) {
    await playClipOnSpotifyApp(options);
    return;
  }

  const deviceId = await ensureSpotifyPlayerReady();
  const token = await getValidSpotifyAccessToken();
  if (!token) {
    throw new Error('Spotify session expired. Please reconnect.');
  }

  await sdkPlayer?.activateElement?.().catch(() => {});

  const startMs = Math.max(0, Math.round(options.startSec * 1000));
  const currentState = await sdkPlayer?.getCurrentState().catch(() => null);
  const sameTrackLoaded = currentState?.track_window?.current_track?.uri === options.uri;

  if (sameTrackLoaded && sdkPlayer) {
    await sdkPlayer.seek(startMs);
    await sdkPlayer.resume();
  } else {
    const startPlay = async () =>
      fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(deviceId)}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          uris: [options.uri],
          position_ms: startMs,
        }),
      });

    let res = await startPlay();
    if (res.status === 404) {
      // Transfer playback to our browser player once if Spotify hadn't activated it yet
      await fetch('https://api.spotify.com/v1/me/player', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ device_ids: [deviceId], play: false }),
      }).catch(() => {});
      res = await startPlay();
    }

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      const msg =
        res.status === 403
          ? 'Spotify Premium is required to stream full tracks here.'
          : errBody.error?.message || `Spotify playback error (${res.status}).`;
      options.onError?.(msg);
      throw new Error(msg);
    }
  }

  options.onProgress(options.startSec);

  // Track smooth progress and loop or stop cleanly at endSec
  let lastSeekAt = 0;
  activePollTimer = window.setInterval(async () => {
    if (activeClipOwnerId !== options.ownerId || !sdkPlayer) {
      clearActivePoll();
      return;
    }
    const state = await sdkPlayer.getCurrentState().catch(() => null);
    if (!state) return;

    const posSec = state.position / 1000;
    options.onProgress(posSec);

    if (!state.paused && posSec >= options.endSec - 0.15) {
      if (options.loop) {
        if (Date.now() - lastSeekAt > 600) {
          lastSeekAt = Date.now();
          await sdkPlayer.seek(startMs).catch(() => {});
          options.onProgress(options.startSec);
        }
      } else {
        clearActivePoll();
        await sdkPlayer.pause().catch(() => {});
        await sdkPlayer.seek(startMs).catch(() => {});
        options.onProgress(options.startSec);
        options.onEnded?.();
      }
    }
  }, 200);
}

export async function pauseSpotifyPlayback(ownerId?: string): Promise<void> {
  if (ownerId && activeClipOwnerId && activeClipOwnerId !== ownerId) {
    return;
  }
  clearActivePoll();
  activeClipOwnerId = null;
  await restoreSpotifyVolume();
  if (remotePlaybackActive) {
    remotePlaybackActive = false;
    const token = await getValidSpotifyAccessToken();
    if (token) await spotifyApi(token, '/me/player/pause', { method: 'PUT' }).catch(() => null);
    return;
  }
  if (sdkPlayer) {
    await sdkPlayer.pause().catch(() => {});
  }
}

export function disconnectSpotify(): void {
  clearActivePoll();
  activeClipOwnerId = null;
  if (sdkPlayer) {
    try {
      sdkPlayer.disconnect();
    } catch {
      // ignore disconnect errors
    }
  }
  sdkPlayer = null;
  sdkDeviceId = null;
  sdkReadyPromise = null;
  spotifyTrackCache.clear();
  writeSpotifySession(null);
}
