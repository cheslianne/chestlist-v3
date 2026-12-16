import React, { useEffect, useState } from 'react';
import { Check, Copy, Loader2, LogOut, Music2, Sparkles, X } from 'lucide-react';
import { getSpotifyRedirectUri, isLocalhostAlias } from '@chestlist/domain/spotify';
import {
  cancelSpotifyConnect,
  checkPendingSpotifyHandoff,
  disconnectSpotify,
  getConfiguredSpotifyClientId,
  getSpotifySession,
  isSpotifyConnectPending,
  startSpotifyConnect,
  subscribeSpotifySession,
  type SpotifySession,
} from '../services/spotify';

interface SpotifyConnectBoxProps {
  compact?: boolean;
  onConnected?: (session: SpotifySession) => void;
}

export const SpotifyConnectBox: React.FC<SpotifyConnectBoxProps> = ({
  compact = false,
  onConnected,
}) => {
  const [session, setSession] = useState<SpotifySession | null>(() => getSpotifySession());
  const [clientIdInput, setClientIdInput] = useState<string>(() => getConfiguredSpotifyClientId());
  const [showSetup, setShowSetup] = useState(false);
  const [connecting, setConnecting] = useState<boolean>(() => isSpotifyConnectPending());
  const [error, setError] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  const isLocalhost =
    typeof window !== 'undefined' ? isLocalhostAlias(window.location.hostname) : false;
  const redirectUri =
    typeof window !== 'undefined'
      ? getSpotifyRedirectUri(
          isLocalhost
            ? window.location.origin.replace('://localhost', '://127.0.0.1')
            : window.location.origin
        )
      : 'http://127.0.0.1:3000/spotify-callback';

  useEffect(() => {
    void checkPendingSpotifyHandoff().then(() => {
      setConnecting(isSpotifyConnectPending());
    });
    return subscribeSpotifySession((next) => {
      setSession(next);
      if (next) {
        setConnecting(false);
        setShowSetup(false);
        setError(null);
      }
    });
  }, []);

  const handleCopyUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleConnect = async () => {
    setError(null);
    const effectiveId = clientIdInput.trim() || getConfiguredSpotifyClientId();
    if (!effectiveId) {
      setShowSetup(true);
      return;
    }

    setConnecting(true);
    try {
      const nextSession = await startSpotifyConnect(effectiveId);
      setSession(nextSession);
      setShowSetup(false);
      onConnected?.(nextSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect to Spotify.');
    } finally {
      setConnecting(false);
    }
  };

  if (session) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-[12px] bg-[var(--c-secondary-soft)]/70 border border-[var(--c-border)] px-3 py-2 text-[12px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
          <span className="font-extrabold text-[var(--c-tertiary)] truncate">
            {session.isPremium ? 'Spotify Full Song' : 'Spotify Free'} · {session.displayName}
          </span>
        </div>
        <button
          type="button"
          onClick={() => disconnectSpotify()}
          className="inline-flex items-center gap-1 text-[12px] font-extrabold text-[var(--c-muted)] hover:text-[var(--c-alert)] cursor-pointer shrink-0"
          title="Disconnect Spotify"
        >
          <LogOut className="w-3 h-3" />
          <span>Disconnect</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-2.5 py-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Music2 className="w-3.5 h-3.5 text-[var(--c-secondary-ink)] shrink-0" />
          <span className="text-[12px] font-extrabold text-[var(--c-tertiary)] truncate">
            {compact ? 'Full song' : 'Spotify Premium · Full Song'}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {connecting ? (
            <>
              <span className="px-2 py-1 rounded-full text-[12px] font-extrabold bg-[var(--c-secondary-soft)] text-[var(--c-secondary-ink)] inline-flex items-center gap-1 whitespace-nowrap">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Waiting…</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  cancelSpotifyConnect();
                  setConnecting(false);
                }}
                aria-label="Cancel Spotify sign-in"
                title="Cancel"
                className="p-1 rounded-full text-[var(--c-muted)] hover:text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void handleConnect()}
              className="px-2.5 py-1 rounded-full text-[12px] font-extrabold bg-[var(--c-secondary)] text-[var(--c-on-secondary)] hover:opacity-90 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-2.5 h-2.5" />
              <span>Connect Spotify</span>
            </button>
          )}
        </div>
      </div>

      {showSetup && (
        <div className="rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] p-3 space-y-2 text-left">
          <p className="text-[12px] font-extrabold text-[var(--c-tertiary)]">
            Paste your Spotify App Client ID (one-time)
          </p>
          <p className="text-[12px] font-semibold text-[var(--c-muted)] leading-relaxed">
            Make sure your Spotify app Redirect URI is set to:
          </p>
          <div className="flex items-center gap-1.5">
            <code className="flex-1 text-[12px] font-bold px-2 py-1 rounded-[8px] bg-[var(--c-soft)] text-[var(--c-tertiary)] truncate">
              {redirectUri}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyUri()}
              className="px-2 py-1 rounded-[8px] border border-[var(--c-border-strong)] text-[12px] font-extrabold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              {copiedUri ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              <span>{copiedUri ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={clientIdInput}
              onChange={(e) => setClientIdInput(e.target.value)}
              placeholder="Paste your Spotify Client ID here"
              aria-label="Spotify Client ID"
              className="flex-1 chest-input px-2.5 py-1.5 text-[12px] font-semibold"
            />
            <button
              type="button"
              disabled={connecting || !clientIdInput.trim()}
              onClick={() => void handleConnect()}
              className="px-3 py-1.5 rounded-[10px] text-[12px] font-extrabold bg-[var(--c-primary-btn)] text-white hover:opacity-95 cursor-pointer disabled:opacity-50 shrink-0"
            >
              Sign in
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="text-[12px] font-bold text-[var(--c-alert)] px-1 leading-snug">{error}</p>
      )}
    </div>
  );
};
