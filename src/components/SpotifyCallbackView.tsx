import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Loader2, Music2 } from 'lucide-react';
import { completeSpotifyCallback } from '../services/spotify';

export const SpotifyCallbackView: React.FC = () => {
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('Finishing Spotify Premium sign-in…');
  const [isPopup] = useState(() =>
    typeof window !== 'undefined' ? Boolean(window.opener && !window.opener.closed) : false
  );

  useEffect(() => {
    let active = true;
    void completeSpotifyCallback().then((res) => {
      if (!active) return;
      if (res.ok) {
        setStatus('success');
        setMessage(
          res.isPremium
            ? `Connected as ${res.displayName || 'Spotify Premium'}! Returning to Chestlist…`
            : `Connected as ${res.displayName || 'Spotify'}. Note: full-song playback requires Spotify Premium.`
        );
        if (!window.opener || window.opener.closed) {
          window.setTimeout(() => {
            window.location.replace('/');
          }, 900);
        }
      } else {
        setStatus('error');
        setMessage(res.error || 'Could not finish Spotify sign-in.');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-[var(--c-bg)] text-[var(--c-tertiary)] flex items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-[24px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] shadow-xl p-6 text-center space-y-4">
        <div className="w-14 h-14 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-primary-btn)] mx-auto flex items-center justify-center">
          {status === 'loading' ? (
            <Loader2 className="w-7 h-7 animate-spin" />
          ) : status === 'success' ? (
            <CheckCircle2 className="w-7 h-7 text-emerald-600" />
          ) : (
            <AlertCircle className="w-7 h-7 text-[var(--c-alert)]" />
          )}
        </div>

        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
            <Music2 className="w-3.5 h-3.5" />
            <span>Spotify Full-Song Player</span>
          </div>
          <h1 className="text-base font-extrabold text-[var(--c-tertiary)]">
            {status === 'loading'
              ? 'Connecting Spotify…'
              : status === 'success'
                ? 'Spotify Connected!'
                : 'Connection Needed Attention'}
          </h1>
          <p className="text-xs font-semibold text-[var(--c-muted)] leading-relaxed">{message}</p>
        </div>

        {status !== 'loading' && (
          <button
            type="button"
            onClick={() => {
              if (isPopup) {
                window.close();
              } else {
                window.location.replace('/');
              }
            }}
            className="chest-button-primary px-5 py-2 text-xs font-extrabold cursor-pointer"
          >
            {isPopup ? 'Close window' : 'Back to Chestlist'}
          </button>
        )}
      </div>
    </div>
  );
};
