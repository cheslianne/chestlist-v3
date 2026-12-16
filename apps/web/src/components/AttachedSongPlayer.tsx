import React, { useState, useEffect, useId, useRef } from 'react';
import {
  Play,
  Pause,
  RefreshCw,
  Trash2,
  Music2,
  ExternalLink,
  Quote,
  SlidersHorizontal,
} from 'lucide-react';
import * as api from '../api';
import { AttachedSong } from '@chestlist/domain/types';
import { buildSpotifySearchUrl } from '@chestlist/domain/songs';
import { formatLyricTimestamp } from '@chestlist/domain/lyrics';
import {
  getSpotifySession,
  pauseSpotifyPlayback,
  playSpotifyClip,
  canStreamSpotifyHere,
  resolveSpotifyTrack,
  subscribeSpotifySession,
  type SpotifySession,
} from '../services/spotify';

interface AttachedSongPlayerProps {
  song: AttachedSong;
  onChangeSong: () => void;
  onRemoveSong: () => void;
  onEditLyric?: () => void;
}

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const AttachedSongPlayer: React.FC<AttachedSongPlayerProps> = (props) => (
  <AttachedSongPlayerInner
    key={`${props.song.trackId}:${props.song.spotifyUri ?? ''}:${props.song.previewUrl ?? ''}:${props.song.clipStartSec ?? 0}:${props.song.clipEndSec ?? ''}`}
    {...props}
  />
);

const AttachedSongPlayerInner: React.FC<AttachedSongPlayerProps> = ({
  song,
  onChangeSong,
  onRemoveSong,
  onEditLyric,
}) => {
  const ownerId = useId();
  const [spotifySession, setSpotifySession] = useState<SpotifySession | null>(() =>
    getSpotifySession()
  );
  const [resolvedSpotifyUri, setResolvedSpotifyUri] = useState<string | null>(
    song.spotifyUri ?? null
  );
  const [spotifyError, setSpotifyError] = useState<string | null>(null);

  const isSpotifyClip = Boolean(spotifySession?.isPremium && resolvedSpotifyUri);
  // On phones the clip plays in the Spotify app (Spotify Connect), not in this page.
  const playsInSpotifyApp = isSpotifyClip && !canStreamSpotifyHere();
  const fullSongDurationSec = Math.max(30, Math.round((song.durationMs || 210000) / 1000));

  const initialClipStart =
    typeof song.clipStartSec === 'number' &&
    Number.isFinite(song.clipStartSec) &&
    song.clipStartSec > 0
      ? isSpotifyClip
        ? Math.min(fullSongDurationSec - 5, Math.floor(song.clipStartSec))
        : song.clipSource === 'spotify'
          ? 0
          : Math.min(25, Math.floor(song.clipStartSec))
      : 0;

  const clipEndLimit =
    typeof song.clipEndSec === 'number' &&
    Number.isFinite(song.clipEndSec) &&
    song.clipEndSec > initialClipStart
      ? isSpotifyClip
        ? Math.min(fullSongDurationSec, song.clipEndSec)
        : song.clipSource === 'spotify'
          ? null
          : song.clipEndSec
      : null;

  const [resolvedPreviewUrl, setResolvedPreviewUrl] = useState<string | null>(
    song.previewUrl ?? null
  );
  const [resolvedArtworkUrl, setResolvedArtworkUrl] = useState<string | null>(
    song.artworkUrl ?? null
  );
  const [resolvingPreview, setResolvingPreview] = useState<boolean>(
    !song.previewUrl && !isSpotifyClip
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [previewSeconds, setPreviewSeconds] = useState(initialClipStart);
  const [durationSeconds, setDurationSeconds] = useState(
    isSpotifyClip ? fullSongDurationSec : 30
  );
  const [audioFailed, setAudioFailed] = useState(false);
  const [artworkBroken, setArtworkBroken] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  // A saved preview link can expire; fetch a fresh one once before giving up.
  const previewRetriedRef = useRef(false);
  const playAfterRefreshRef = useRef(false);

  const effectiveDuration = isSpotifyClip ? fullSongDurationSec : durationSeconds;
  const hasRealAudio = isSpotifyClip || (Boolean(resolvedPreviewUrl) && !audioFailed);
  const fullSongUrl = song.externalUrl || buildSpotifySearchUrl(song.title, song.artist);
  const hasCustomClip =
    typeof song.clipStartSec === 'number' &&
    typeof song.clipEndSec === 'number' &&
    song.clipEndSec > song.clipStartSec;

  // Keep synced with Spotify connect/disconnect
  useEffect(() => {
    return subscribeSpotifySession((next) => {
      setSpotifySession(next);
      if (!next) {
        setIsPlaying(false);
      }
    });
  }, []);

  // Resolve Spotify URI quietly if Premium is connected and saved song predates Spotify URI
  useEffect(() => {
    if (!spotifySession?.isPremium || song.spotifyUri) {
      return;
    }
    let active = true;
    void resolveSpotifyTrack(song.title, song.artist)
      .then((track) => {
        if (!active || !track) return;
        setResolvedSpotifyUri(track.uri);
        if (track.artworkUrl) {
          setResolvedArtworkUrl((prev) => prev || track.artworkUrl);
          setArtworkBroken(false);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [spotifySession?.isPremium, song.spotifyUri, song.title, song.artist]);

  // Auto-resolve missing preview/artwork for fallback playback
  useEffect(() => {
    if (song.previewUrl && song.artworkUrl) {
      return;
    }
    let active = true;
    void api
      .fetchSongPreview({ title: song.title, artist: song.artist })
      .then((res) => {
        if (!active) return;
        if (res.previewUrl) {
          setResolvedPreviewUrl((prev) => prev || res.previewUrl);
          setAudioFailed(false);
        }
        if (res.artworkUrl) {
          setResolvedArtworkUrl((prev) => prev || res.artworkUrl);
          setArtworkBroken(false);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setResolvingPreview(false);
      });
    return () => {
      active = false;
    };
  }, [song.title, song.artist, song.previewUrl, song.artworkUrl]);

  // Pause both HTML5 and Spotify playback on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      if (audio) audio.pause();
      void pauseSpotifyPlayback(ownerId);
    };
  }, [ownerId]);

  const startSpotifyFrom = (sec: number) => {
    if (!resolvedSpotifyUri) return;
    setSpotifyError(null);
    const endAt = clipEndLimit ?? fullSongDurationSec;
    setIsPlaying(true);
    void playSpotifyClip({
      ownerId,
      uri: resolvedSpotifyUri,
      startSec: sec,
      endSec: endAt,
      loop: false,
      onProgress: (s) => setPreviewSeconds(s),
      onEnded: () => {
        setIsPlaying(false);
        setPreviewSeconds(initialClipStart);
      },
      onError: (msg) => {
        setSpotifyError(msg);
        setIsPlaying(false);
      },
    }).catch((err) => {
      setSpotifyError(err instanceof Error ? err.message : 'Spotify playback error.');
      setIsPlaying(false);
    });
  };

  const togglePlay = () => {
    if (isSpotifyClip && resolvedSpotifyUri) {
      if (isPlaying) {
        void pauseSpotifyPlayback(ownerId);
        setIsPlaying(false);
      } else {
        const startAt =
          hasCustomClip &&
          (previewSeconds < initialClipStart ||
            (clipEndLimit !== null && previewSeconds >= clipEndLimit - 0.3))
            ? initialClipStart
            : previewSeconds;
        startSpotifyFrom(startAt);
      }
      return;
    }

    if (!hasRealAudio) return; // nothing to play: never pretend

    const audio = audioRef.current;
    if (!audio) return;

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      if (
        hasCustomClip &&
        clipEndLimit !== null &&
        (audio.currentTime < initialClipStart || audio.currentTime >= clipEndLimit - 0.3)
      ) {
        audio.currentTime = initialClipStart;
        setPreviewSeconds(initialClipStart);
      }
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
        })
        .catch(() => {
          setAudioFailed(true);
          setIsPlaying(false);
        });
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!hasRealAudio || effectiveDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const nextSec = ratio * effectiveDuration;
    setPreviewSeconds(nextSec);

    if (isSpotifyClip && resolvedSpotifyUri) {
      if (isPlaying) {
        startSpotifyFrom(nextSec);
      }
      return;
    }

    if (audioRef.current) {
      audioRef.current.currentTime = nextSec;
    }
  };

  const progressPercent =
    effectiveDuration > 0
      ? Math.min(100, Math.round((previewSeconds / effectiveDuration) * 100))
      : 0;
  const clipStartPct =
    effectiveDuration > 0
      ? Math.min(100, Math.round((initialClipStart / effectiveDuration) * 100))
      : 0;
  const clipEndPct =
    effectiveDuration > 0 && clipEndLimit !== null
      ? Math.min(100, Math.round((clipEndLimit / effectiveDuration) * 100))
      : 100;

  return (
    <div className="w-full max-w-full overflow-hidden chest-card p-4 sm:p-5 bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] shadow-xs rounded-[20px] transition-all">
      {/* Real HTML5 Audio element when falling back to 30s preview */}
      {resolvedPreviewUrl && !isSpotifyClip && (
        <audio
          ref={audioRef}
          src={resolvedPreviewUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setDurationSeconds(Math.round(d));
              if (initialClipStart > 0 && initialClipStart < d) {
                e.currentTarget.currentTime = initialClipStart;
                setPreviewSeconds(initialClipStart);
              }
            }
          }}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            setPreviewSeconds(t);
            if (clipEndLimit !== null && t >= clipEndLimit && isPlaying) {
              e.currentTarget.pause();
              e.currentTarget.currentTime = initialClipStart;
              setPreviewSeconds(initialClipStart);
              setIsPlaying(false);
            }
          }}
          onEnded={() => {
            setIsPlaying(false);
            setPreviewSeconds(initialClipStart);
          }}
          onCanPlay={(e) => {
            if (!playAfterRefreshRef.current) return;
            playAfterRefreshRef.current = false;
            void e.currentTarget
              .play()
              .then(() => setIsPlaying(true))
              .catch(() => setIsPlaying(false));
          }}
          onError={() => {
            setIsPlaying(false);
            if (previewRetriedRef.current) {
              setAudioFailed(true);
              return;
            }
            previewRetriedRef.current = true;
            const wasPlaying = isPlaying;
            void api
              .fetchSongPreview({ title: song.title, artist: song.artist })
              .then((res) => {
                if (res.previewUrl && res.previewUrl !== resolvedPreviewUrl) {
                  playAfterRefreshRef.current = wasPlaying;
                  setResolvedPreviewUrl(res.previewUrl);
                } else {
                  setAudioFailed(true);
                }
              })
              .catch(() => setAudioFailed(true));
          }}
        />
      )}

      <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5 w-full min-w-0">
        {/* Spinning Vinyl Record Visual with Tonearm */}
        <div className="relative shrink-0 flex items-center justify-center w-[112px] h-[112px] sm:w-[116px] sm:h-[116px]">
          <div
            className={`w-[104px] h-[104px] sm:w-[108px] sm:h-[108px] rounded-full bg-[#1A1A1A] relative shadow-md flex items-center justify-center select-none overflow-hidden ${
              isPlaying ? 'spin-vinyl' : 'spin-vinyl-paused'
            }`}
            style={{
              boxShadow:
                '0 4px 12px rgba(0,0,0,0.18), inset 0 0 0 2px #2A2A2A, inset 0 0 0 10px #1E1E1E, inset 0 0 0 18px #262626, inset 0 0 0 26px #1A1A1A',
            }}
          >
            <div className="absolute inset-2 rounded-full border border-white/5 pointer-events-none" />
            <div className="absolute inset-4 rounded-full border border-white/5 pointer-events-none" />
            <div className="absolute inset-6 rounded-full border border-white/5 pointer-events-none" />

            <div
              style={{ backgroundColor: song.coverColor || 'var(--color-container)' }}
              className="w-11 h-11 rounded-full border-2 border-white/80 shadow-xs flex items-center justify-center relative z-10 overflow-hidden"
            >
              {resolvedArtworkUrl && !artworkBroken && (
                <img
                  src={resolvedArtworkUrl}
                  alt=""
                  onError={() => setArtworkBroken(true)}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}
              <div className="w-2.5 h-2.5 rounded-full bg-[#1A1A1A] border border-white/40 relative z-10" />
            </div>
          </div>

          <div
            className="absolute top-1 right-1.5 w-8 h-12 origin-top-right transition-transform duration-500 ease-out pointer-events-none z-20"
            style={{
              transform: isPlaying ? 'rotate(18deg)' : 'rotate(-12deg)',
            }}
            aria-hidden="true"
          >
            <div className="w-3.5 h-3.5 rounded-full bg-slate-300 border border-slate-400 absolute top-0 right-0 shadow-xs" />
            <div className="w-0.5 h-9 bg-slate-400 absolute top-2 right-1.5 rounded-full" />
            <div className="w-2 h-3.5 bg-slate-700 absolute bottom-0 right-1 rounded-xs shadow-xs" />
          </div>
        </div>

        {/* Song Info, Controls & Progress */}
        <div className="flex-1 min-w-0 w-full sm:w-auto space-y-2.5 text-center sm:text-left">
          <div className="space-y-2 min-w-0">
            <div className="min-w-0">
              <div className="flex items-center justify-center sm:justify-start gap-1.5 min-w-0">
                <Music2 className="w-3.5 h-3.5 text-[var(--c-primary-ink)] shrink-0" />
                <h4 className="text-sm sm:text-base font-extrabold text-[var(--c-tertiary)] truncate">
                  {song.title}
                </h4>
              </div>
              <p className="text-xs text-[var(--c-muted)] font-semibold truncate mt-0.5">
                {song.artist} <span className="opacity-60">·</span> {song.album}
              </p>
            </div>

            {/* Action buttons: Pick/Edit Part, Open Full Song, Change & Remove */}
            <div className="flex items-center justify-center sm:justify-start gap-1.5 flex-wrap">
              {onEditLyric && (
                <button
                  type="button"
                  onClick={onEditLyric}
                  className="px-2.5 py-1 rounded-full text-[12px] font-bold text-[var(--c-secondary-ink)] bg-[var(--c-secondary-soft)] hover:bg-[var(--c-secondary)] hover:text-[var(--c-on-secondary)] transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  title="Slide and choose the exact audio clip part you want"
                >
                  <SlidersHorizontal className="w-3 h-3 shrink-0" />
                  <span>{hasCustomClip || song.relatableLyric ? 'Edit clip' : 'Pick part'}</span>
                </button>
              )}
              <a
                href={fullSongUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded-full text-[12px] font-bold text-[var(--c-primary-ink)] bg-[var(--c-primary-soft)] hover:bg-[var(--c-primary-btn)] hover:text-white transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                title="Open full song in music app"
              >
                <ExternalLink className="w-3 h-3 shrink-0" />
                <span>Open full</span>
              </a>
              <button
                type="button"
                onClick={onChangeSong}
                className="px-2.5 py-1 rounded-full text-[12px] font-bold text-[var(--c-muted)] hover:text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                title="Choose another song"
              >
                <RefreshCw className="w-3 h-3 shrink-0" />
                <span>Change</span>
              </button>
              <button
                type="button"
                onClick={onRemoveSong}
                className="px-2.5 py-1 rounded-full text-[12px] font-bold text-[var(--c-muted)] hover:text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                title="Remove attached song"
              >
                <Trash2 className="w-3 h-3 shrink-0" />
                <span>Remove</span>
              </button>
            </div>
          </div>

          {/* Highlighted Optional Snippet Quote (hidden in Music-only minimal mode) */}
          {song.relatableLyric && song.clipStyle !== 'minimal' && (
            <div className="rounded-[12px] bg-[var(--c-primary-soft)]/70 border border-[var(--c-border)] px-3 py-2 text-left flex items-start gap-2">
              <Quote className="w-3.5 h-3.5 text-[var(--c-primary-ink)] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold italic text-[var(--c-tertiary)] leading-snug">
                  “{song.relatableLyric}”
                </p>
                {song.lyricTimestampSec !== null && song.lyricTimestampSec !== undefined && (
                  <span className="inline-block text-[12px] font-extrabold text-[var(--c-muted)] tabular-numbers mt-0.5">
                    at {formatLyricTimestamp(song.lyricTimestampSec)} in full song
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Player Progress Bar & Play/Pause Button */}
          <div className="flex items-center gap-3 pt-0.5 min-w-0 w-full">
            <button
              type="button"
              onClick={togglePlay}
              disabled={!hasRealAudio}
              aria-pressed={isPlaying}
              aria-label={
                !hasRealAudio
                  ? resolvingPreview
                    ? `Finding a preview of ${song.title}`
                    : `No preview for ${song.title}. Use Open full.`
                  : isPlaying
                    ? `Pause ${song.title}`
                    : isSpotifyClip
                      ? `Play full-song Spotify clip of ${song.title}`
                      : `Play 30-second preview of ${song.title}`
              }
              className="w-10 h-10 rounded-full bg-[var(--c-primary-btn)] text-white hover:opacity-95 active:scale-95 transition-all flex items-center justify-center shadow-xs shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            {/* Progress Scrub Bar */}
            <div className="flex-1 min-w-0 space-y-1">
              <div
                onClick={handleSeek}
                className={`relative w-full bg-[var(--c-soft)] rounded-full h-2 overflow-hidden border border-[var(--c-border)] ${
                  hasRealAudio ? 'cursor-pointer' : ''
                }`}
                role="progressbar"
                aria-label="Song playback progress"
                aria-valuemin={0}
                aria-valuemax={effectiveDuration}
                aria-valuenow={Math.floor(previewSeconds)}
              >
                {hasCustomClip && (
                  <div
                    className="absolute top-0 bottom-0 bg-[var(--c-secondary)]/30 pointer-events-none"
                    style={{
                      left: `${clipStartPct}%`,
                      width: `${Math.max(5, clipEndPct - clipStartPct)}%`,
                    }}
                  />
                )}
                <div
                  className="relative h-full bg-[var(--c-primary-btn)] rounded-full transition-all duration-150"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--c-muted)] tabular-numbers min-w-0">
                <span className="shrink-0">{formatSeconds(previewSeconds)}</span>
                <span className="font-bold text-[12px] uppercase tracking-wider text-[var(--c-primary-ink)] truncate">
                  {isSpotifyClip
                    ? hasCustomClip
                      ? isPlaying
                        ? `${playsInSpotifyApp ? 'In Spotify app' : 'Spotify Clip'} (${formatSeconds(initialClipStart)}–${formatSeconds(clipEndLimit ?? effectiveDuration)})`
                        : `Spotify Full Song · ${formatSeconds(initialClipStart)}–${formatSeconds(clipEndLimit ?? effectiveDuration)}`
                      : playsInSpotifyApp
                        ? isPlaying
                          ? 'Playing in your Spotify app'
                          : 'Plays in your Spotify app'
                        : isPlaying
                          ? 'Playing Full Track (Spotify)'
                          : 'Spotify Full Song'
                    : hasRealAudio
                      ? hasCustomClip && clipEndLimit !== null
                        ? isPlaying
                          ? `Playing Clip (${formatSeconds(initialClipStart)}–${formatSeconds(clipEndLimit)})`
                          : `Selected Clip · ${formatSeconds(initialClipStart)}–${formatSeconds(clipEndLimit)}`
                        : isPlaying
                          ? 'Playing 30s Preview'
                          : '30s Audio Preview'
                      : resolvingPreview
                        ? 'Finding Preview...'
                        : 'No preview · tap Open full'}
                </span>
                <span className="shrink-0">{formatSeconds(effectiveDuration)}</span>
              </div>
            </div>
          </div>

          {spotifyError && (
            <p className="text-[12px] font-bold text-[var(--c-alert)] leading-snug">
              {spotifyError}
            </p>
          )}

          {/* Informational Muted Note */}
          <p className="text-[12px] text-[var(--c-muted)] leading-relaxed text-center sm:text-left">
            {isSpotifyClip
              ? 'Spotify Premium connected · Plays your exact chosen part of the full song right here.'
              : hasRealAudio
                ? '30-second audio preview plays right here · Tap "Pick part" to slide your clip or connect Spotify Premium for the full song.'
                : resolvingPreview
                  ? 'Finding a 30-second studio audio preview for this song…'
                  : 'Audio preview unavailable right now · Tap "Pick part" to connect Spotify Premium or "Open full" to listen.'}
          </p>
        </div>
      </div>
    </div>
  );
};
