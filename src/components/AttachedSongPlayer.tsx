import React, { useState, useEffect, useRef } from 'react';
import { Play, Pause, RefreshCw, Trash2, Music2, ExternalLink } from 'lucide-react';
import { AttachedSong } from '../types';
import { buildSpotifySearchUrl } from '../domain/songs';

interface AttachedSongPlayerProps {
  song: AttachedSong;
  onChangeSong: () => void;
  onRemoveSong: () => void;
}

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const AttachedSongPlayer: React.FC<AttachedSongPlayerProps> = (props) => (
  <AttachedSongPlayerInner
    key={`${props.song.trackId}:${props.song.previewUrl ?? ''}`}
    {...props}
  />
);

const AttachedSongPlayerInner: React.FC<AttachedSongPlayerProps> = ({
  song,
  onChangeSong,
  onRemoveSong,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewSeconds, setPreviewSeconds] = useState(0);
  const [durationSeconds, setDurationSeconds] = useState(30);
  const [audioFailed, setAudioFailed] = useState(false);
  const [artworkBroken, setArtworkBroken] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const intervalRef = useRef<number | null>(null);

  const hasRealAudio = Boolean(song.previewUrl) && !audioFailed;
  const fullSongUrl = song.externalUrl || buildSpotifySearchUrl(song.title, song.artist);

  // Silent fallback timer ONLY if an older saved entry has no previewUrl
  useEffect(() => {
    if (hasRealAudio) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    if (isPlaying) {
      intervalRef.current = window.setInterval(() => {
        setPreviewSeconds((prev) => {
          if (prev >= 30) {
            setIsPlaying(false);
            return 0;
          }
          return prev + 1;
        });
      }, 1000);
    } else if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [isPlaying, hasRealAudio]);

  // Pause audio on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      if (audio) {
        audio.pause();
      }
    };
  }, []);

  const togglePlay = () => {
    if (!hasRealAudio) {
      setIsPlaying((prev) => !prev);
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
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
    if (!hasRealAudio || !audioRef.current || durationSeconds <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const nextSec = ratio * durationSeconds;
    audioRef.current.currentTime = nextSec;
    setPreviewSeconds(nextSec);
  };

  const progressPercent =
    durationSeconds > 0 ? Math.min(100, Math.round((previewSeconds / durationSeconds) * 100)) : 0;

  return (
    <div className="w-full max-w-full overflow-hidden chest-card p-4 sm:p-5 bg-white/95 border border-[var(--color-border)] shadow-xs rounded-[20px] transition-all">
      {/* Real HTML5 Audio element when track has a 30s preview URL */}
      {song.previewUrl && (
        <audio
          ref={audioRef}
          src={song.previewUrl}
          preload="none"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setDurationSeconds(Math.round(d));
            }
          }}
          onTimeUpdate={(e) => {
            setPreviewSeconds(e.currentTarget.currentTime);
          }}
          onEnded={() => {
            setIsPlaying(false);
            setPreviewSeconds(0);
          }}
          onError={() => {
            setAudioFailed(true);
            setIsPlaying(false);
          }}
        />
      )}

      <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5 w-full min-w-0">
        {/* Spinning Vinyl Record Visual with Tonearm */}
        <div className="relative shrink-0 flex items-center justify-center w-[112px] h-[112px] sm:w-[116px] sm:h-[116px]">
          {/* Black Vinyl Disc */}
          <div
            className={`w-[104px] h-[104px] sm:w-[108px] sm:h-[108px] rounded-full bg-[#1A1A1A] relative shadow-md flex items-center justify-center select-none overflow-hidden ${
              isPlaying ? 'spin-vinyl' : 'spin-vinyl-paused'
            }`}
            style={{
              boxShadow:
                '0 4px 12px rgba(0,0,0,0.18), inset 0 0 0 2px #2A2A2A, inset 0 0 0 10px #1E1E1E, inset 0 0 0 18px #262626, inset 0 0 0 26px #1A1A1A',
            }}
          >
            {/* Concentric subtle grooving circles */}
            <div className="absolute inset-2 rounded-full border border-white/5 pointer-events-none" />
            <div className="absolute inset-4 rounded-full border border-white/5 pointer-events-none" />
            <div className="absolute inset-6 rounded-full border border-white/5 pointer-events-none" />

            {/* Center Label: Real Album Artwork or Pastel Fallback */}
            <div
              style={{ backgroundColor: song.coverColor || 'var(--color-container)' }}
              className="w-11 h-11 rounded-full border-2 border-white/80 shadow-xs flex items-center justify-center relative z-10 overflow-hidden"
            >
              {song.artworkUrl && !artworkBroken && (
                <img
                  src={song.artworkUrl}
                  alt=""
                  onError={() => setArtworkBroken(true)}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}
              {/* Spindle hole */}
              <div className="w-2.5 h-2.5 rounded-full bg-[#1A1A1A] border border-white/40 relative z-10" />
            </div>
          </div>

          {/* Tiny Tonearm with Needle */}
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
          <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-center sm:justify-start gap-1.5 min-w-0">
                <Music2 className="w-3.5 h-3.5 text-[var(--color-primary)] shrink-0" />
                <h4 className="text-sm sm:text-base font-bold text-[var(--color-text)] truncate">
                  {song.title}
                </h4>
              </div>
              <p className="text-xs text-[var(--color-muted)] font-medium truncate mt-0.5">
                {song.artist} <span className="opacity-60">·</span> {song.album}
              </p>
            </div>

            {/* Action buttons: Open Full Song, Change & Remove */}
            <div className="flex items-center justify-center sm:justify-start xl:justify-end gap-1.5 shrink-0 flex-wrap">
              <a
                href={fullSongUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-[var(--color-primary)] bg-[var(--color-container)]/70 hover:bg-[var(--color-primary)] hover:text-white transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                title="Open full song in music app"
              >
                <ExternalLink className="w-3 h-3 shrink-0" />
                <span>Open full</span>
              </a>
              <button
                type="button"
                onClick={onChangeSong}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-slate-100 transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                title="Choose another song"
              >
                <RefreshCw className="w-3 h-3 shrink-0" />
                <span>Change</span>
              </button>
              <button
                type="button"
                onClick={onRemoveSong}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-[var(--color-muted)] hover:text-rose-600 hover:bg-rose-50 transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                title="Remove attached song"
              >
                <Trash2 className="w-3 h-3 shrink-0" />
                <span>Remove</span>
              </button>
            </div>
          </div>

          {/* Player Progress Bar & Play/Pause Button */}
          <div className="flex items-center gap-3 pt-0.5 min-w-0 w-full">
            <button
              type="button"
              onClick={togglePlay}
              aria-pressed={isPlaying}
              aria-label={isPlaying ? `Pause ${song.title}` : `Play 30-second preview of ${song.title}`}
              className="w-10 h-10 rounded-full bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-hover)] active:scale-95 transition-all flex items-center justify-center shadow-xs shrink-0 cursor-pointer"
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
                className={`w-full bg-slate-100 rounded-full h-2 overflow-hidden border border-[var(--color-border)]/50 ${
                  hasRealAudio ? 'cursor-pointer' : ''
                }`}
                role="progressbar"
                aria-label="Song preview progress"
                aria-valuemin={0}
                aria-valuemax={durationSeconds}
                aria-valuenow={Math.floor(previewSeconds)}
              >
                <div
                  className="h-full bg-[var(--color-primary)] rounded-full transition-all duration-150"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--color-muted)] tabular-numbers min-w-0">
                <span className="shrink-0">{formatSeconds(previewSeconds)}</span>
                <span className="font-medium text-[10px] uppercase tracking-wider text-[var(--color-primary)] truncate">
                  {hasRealAudio
                    ? isPlaying
                      ? 'Playing 30s Preview'
                      : '30s Audio Preview'
                    : isPlaying
                      ? 'Visual Spin Only'
                      : 'No Audio Preview'}
                </span>
                <span className="shrink-0">{formatSeconds(durationSeconds)}</span>
              </div>
            </div>
          </div>

          {/* Informational Muted Note */}
          <p className="text-[11px] text-[var(--color-muted)] leading-relaxed text-center sm:text-left">
            {hasRealAudio
              ? '30-second preview plays right here · Tap "Open full" to listen to the full track.'
              : 'No 30s audio preview was returned for this track · Tap "Open full" to listen.'}
          </p>
        </div>
      </div>
    </div>
  );
};

