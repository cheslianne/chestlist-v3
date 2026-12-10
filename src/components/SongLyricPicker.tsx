import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Disc3,
  ExternalLink,
  Loader2,
  Music,
  Play,
  Square,
  Type,
  Volume2,
  VolumeX,
} from 'lucide-react';
import * as api from '../api';
import { formatLyricTimestamp } from '../domain/lyrics';
import { buildSpotifySearchUrl } from '../domain/songs';
import type { SongLyricLine } from '../types';

export interface LyricPickerSongTarget {
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  previewUrl?: string | null;
  artworkUrl?: string | null;
  externalUrl?: string | null;
  coverColor?: string;
  relatableLyric?: string | null;
  lyricTimestampSec?: number | null;
  clipStartSec?: number | null;
  clipEndSec?: number | null;
  clipStyle?: 'card' | 'lyric' | 'minimal';
}

export interface LyricClipSelection {
  relatableLyric: string | null;
  lyricTimestampSec: number | null;
  clipStartSec: number | null;
  clipEndSec: number | null;
  clipStyle: 'card' | 'lyric' | 'minimal';
  previewUrl?: string | null;
  artworkUrl?: string | null;
}

interface SongLyricPickerProps {
  song: LyricPickerSongTarget;
  diaryContent: string;
  diaryThemes?: string[];
  mode: 'attach' | 'edit';
  onCancel: () => void;
  onConfirm: (selection: LyricClipSelection) => void;
}

// 42 tactile vertical bars mirroring the Instagram Stories music clip scrubber
const WAVEFORM_BARS = [
  28, 42, 64, 38, 56, 82, 70, 44, 60, 92, 84, 52, 36, 74,
  96, 88, 62, 48, 78, 94, 100, 80, 58, 42, 68, 90, 76, 54,
  66, 86, 94, 72, 48, 62, 84, 78, 56, 40, 68, 52, 38, 30,
];

const CLIP_DURATIONS = [15, 10, 30] as const;

export const SongLyricPicker: React.FC<SongLyricPickerProps> = ({
  song,
  mode,
  onCancel,
  onConfirm,
}) => {
  const [resolvedPreviewUrl, setResolvedPreviewUrl] = useState<string | null>(
    song.previewUrl ?? null
  );
  const [resolvedArtworkUrl, setResolvedArtworkUrl] = useState<string | null>(
    song.artworkUrl ?? null
  );
  const [resolvingPreview, setResolvingPreview] = useState<boolean>(!song.previewUrl);

  const [clipStyle, setClipStyle] = useState<'card' | 'lyric' | 'minimal'>(
    song.clipStyle ?? 'card'
  );
  const [clipLengthSec, setClipLengthSec] = useState<number>(() => {
    if (
      typeof song.clipStartSec === 'number' &&
      typeof song.clipEndSec === 'number' &&
      song.clipEndSec > song.clipStartSec
    ) {
      const diff = Math.round(song.clipEndSec - song.clipStartSec);
      if (diff <= 11) return 10;
      if (diff >= 25) return 30;
    }
    return 15;
  });

  const [previewDuration, setPreviewDuration] = useState<number>(30);
  const [clipStartSec, setClipStartSec] = useState<number>(() =>
    Math.max(0, Math.min(20, Math.round(song.clipStartSec ?? 0)))
  );
  const [currentSec, setCurrentSec] = useState<number>(() =>
    Math.max(0, Math.round(song.clipStartSec ?? 0))
  );
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [audioFailed, setAudioFailed] = useState<boolean>(false);
  const [artworkBroken, setArtworkBroken] = useState<boolean>(false);

  // Background synced lyrics (used ONLY for subtle 1–2 line live stage preview as you scrub — no lyrics wall)
  const [syncedLines, setSyncedLines] = useState<SongLyricLine[]>([]);
  const [fullDurationSec, setFullDurationSec] = useState<number>(
    Math.max(30, Math.round((song.durationMs || 210000) / 1000))
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<boolean>(false);
  const dragOffsetRatioRef = useRef<number>(0);

  const hasPreview = Boolean(resolvedPreviewUrl) && !audioFailed;
  const effectiveClipLen = Math.min(clipLengthSec, previewDuration);
  const maxStartSec = Math.max(0, previewDuration - effectiveClipLen);
  const safeClipStart = Math.max(0, Math.min(maxStartSec, clipStartSec));
  const clipEndSec = Math.min(previewDuration, safeClipStart + effectiveClipLen);

  // Auto-resolve real 30s audio preview & album artwork if missing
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
        if (res.durationMs && res.durationMs > 0) {
          setFullDurationSec(Math.round(res.durationMs / 1000));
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

  // Quietly fetch synced lyrics in background for live 1-line karaoke preview while scrubbing
  useEffect(() => {
    let active = true;
    void api
      .fetchSongLyrics({ title: song.title, artist: song.artist, album: song.album })
      .then((res) => {
        if (!active) return;
        if (res.lines.length > 0) {
          setSyncedLines(res.lines);
        }
        if (res.durationSec && res.durationSec > 0) {
          setFullDurationSec(res.durationSec);
        }
      });
    return () => {
      active = false;
    };
  }, [song.title, song.artist, song.album]);

  // Clean up audio on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      if (audio) audio.pause();
    };
  }, []);

  // Derive the single live synced line corresponding to the current scrub position (no full lyrics wall)
  const activeSyncedLine = useMemo(() => {
    if (syncedLines.length === 0) return null;
    const ratio = previewDuration > 0 ? Math.max(0, Math.min(0.95, currentSec / previewDuration)) : 0;
    const hasTimestamps = syncedLines.some((l) => l.timeSec !== null);
    if (hasTimestamps) {
      // Map the 30s preview position across the main chorus/body of the song (20%–85%)
      const mappedTrackSec = Math.round(fullDurationSec * (0.2 + ratio * 0.65));
      let best = syncedLines[0];
      for (const line of syncedLines) {
        if (line.timeSec !== null && line.timeSec <= mappedTrackSec) {
          best = line;
        }
      }
      return best;
    }
    const idx = Math.min(
      syncedLines.length - 1,
      Math.floor(ratio * Math.min(syncedLines.length, 24))
    );
    return syncedLines[idx] ?? null;
  }, [syncedLines, currentSec, previewDuration, fullDurationSec]);

  const playFromSecond = (sec: number) => {
    const audio = audioRef.current;
    if (!audio || !hasPreview) return;
    const safeSec = Math.max(0, Math.min(Math.max(0, previewDuration - 0.5), sec));
    audio.currentTime = safeSec;
    setCurrentSec(safeSec);
    audio
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => {
        setIsPlaying(false);
      });
  };

  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !hasPreview) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      const startAt =
        currentSec >= safeClipStart && currentSec < clipEndSec - 0.4 ? currentSec : safeClipStart;
      playFromSecond(startAt);
    }
  };

  const applyClipStart = (nextStart: number, autoplay = true) => {
    const clamped = Math.max(0, Math.min(maxStartSec, Math.round(nextStart * 2) / 2));
    setClipStartSec(clamped);
    setCurrentSec(clamped);
    if (audioRef.current && hasPreview) {
      audioRef.current.currentTime = clamped;
      if (autoplay) {
        playFromSecond(clamped);
      }
    }
  };

  const handleCycleDuration = () => {
    const idx = CLIP_DURATIONS.indexOf(clipLengthSec as 15 | 10 | 30);
    const nextLen = CLIP_DURATIONS[(idx + 1) % CLIP_DURATIONS.length];
    setClipLengthSec(nextLen);
    const nextMax = Math.max(0, previewDuration - Math.min(nextLen, previewDuration));
    if (clipStartSec > nextMax) {
      setClipStartSec(nextMax);
    }
  };

  // Smooth Instagram-style pointer drag across the waveform bar
  const computeStartFromClientX = (clientX: number, useDragOffset: boolean) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return safeClipStart;
    const rawRatio = (clientX - rect.left) / rect.width;
    const windowRatio = previewDuration > 0 ? effectiveClipLen / previewDuration : 0.5;
    const startRatio = useDragOffset
      ? rawRatio - dragOffsetRatioRef.current
      : rawRatio - windowRatio / 2;
    const clampedRatio = Math.max(0, Math.min(Math.max(0, 1 - windowRatio), startRatio));
    return clampedRatio * previewDuration;
  };

  const handleWaveformPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;

    const clickRatio = (e.clientX - rect.left) / rect.width;
    const winStartRatio = previewDuration > 0 ? safeClipStart / previewDuration : 0;
    const winWidthRatio = previewDuration > 0 ? effectiveClipLen / previewDuration : 0.5;

    if (clickRatio >= winStartRatio && clickRatio <= winStartRatio + winWidthRatio) {
      dragOffsetRatioRef.current = clickRatio - winStartRatio;
    } else {
      dragOffsetRatioRef.current = winWidthRatio / 2;
      const nextStart = computeStartFromClientX(e.clientX, false);
      applyClipStart(nextStart, false);
    }
  };

  const handleWaveformPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const nextStart = computeStartFromClientX(e.clientX, true);
    const clamped = Math.max(0, Math.min(maxStartSec, Math.round(nextStart * 2) / 2));
    setClipStartSec(clamped);
    setCurrentSec(clamped);
  };

  const handleWaveformPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    const nextStart = computeStartFromClientX(e.clientX, true);
    applyClipStart(nextStart, true);
  };

  const handleDone = () => {
    audioRef.current?.pause();
    setIsPlaying(false);
    const chosenLine =
      clipStyle === 'minimal' ? null : activeSyncedLine?.text ?? song.relatableLyric ?? null;
    onConfirm({
      relatableLyric: chosenLine ? chosenLine.slice(0, 220) : null,
      lyricTimestampSec:
        clipStyle === 'minimal' ? null : activeSyncedLine?.timeSec ?? song.lyricTimestampSec ?? null,
      clipStartSec: hasPreview ? Math.round(safeClipStart) : null,
      clipEndSec: hasPreview ? Math.round(clipEndSec) : null,
      clipStyle,
      previewUrl: resolvedPreviewUrl,
      artworkUrl: resolvedArtworkUrl,
    });
  };

  const windowLeftPct = previewDuration > 0 ? (safeClipStart / previewDuration) * 100 : 0;
  const windowWidthPct = previewDuration > 0 ? (effectiveClipLen / previewDuration) * 100 : 50;
  const innerProgressPct =
    effectiveClipLen > 0
      ? Math.max(0, Math.min(100, ((currentSec - safeClipStart) / effectiveClipLen) * 100))
      : 0;
  const fullSongUrl = song.externalUrl || buildSpotifySearchUrl(song.title, song.artist);

  return (
    <div className="flex flex-col h-full min-h-0 bg-[var(--c-card-pure)]">
      {/* Real HTML5 Audio element for live clip scrubbing */}
      {resolvedPreviewUrl && (
        <audio
          ref={audioRef}
          src={resolvedPreviewUrl}
          preload="auto"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setPreviewDuration(Math.round(d));
            }
          }}
          onTimeUpdate={(e) => {
            if (draggingRef.current) return;
            const t = e.currentTarget.currentTime;
            setCurrentSec(t);
            if (t >= clipEndSec && isPlaying) {
              e.currentTarget.currentTime = safeClipStart;
              setCurrentSec(safeClipStart);
            }
          }}
          onEnded={() => {
            if (isPlaying && audioRef.current) {
              audioRef.current.currentTime = safeClipStart;
              void audioRef.current.play().catch(() => setIsPlaying(false));
            } else {
              setIsPlaying(false);
              setCurrentSec(safeClipStart);
            }
          }}
          onError={() => {
            setAudioFailed(true);
            setIsPlaying(false);
          }}
        />
      )}

      {/* Top Bar — Instagram-style Back & Done */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--c-border)] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            audioRef.current?.pause();
            onCancel();
          }}
          className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--c-muted)] hover:text-[var(--c-tertiary)] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{mode === 'attach' ? 'Back' : 'Cancel'}</span>
        </button>

        <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
          Choose Music Part
        </span>

        <button
          type="button"
          onClick={handleDone}
          className="px-4 py-1.5 rounded-full bg-[var(--c-primary-btn)] text-white text-xs font-extrabold hover:opacity-95 active:scale-95 transition-all inline-flex items-center gap-1 shadow-xs cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
          <span>Done</span>
        </button>
      </div>

      {/* Center Stage Visual Preview (Square Cover / Lyric Snippet / Music Only) */}
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-6 py-6 text-center relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            background: `radial-gradient(circle at 50% 42%, ${song.coverColor || 'var(--c-primary)'}, transparent 72%)`,
          }}
        />

        <div className="relative z-10 w-full max-w-[360px] flex flex-col items-center space-y-4">
          {clipStyle === 'card' && (
            <>
              <div
                style={{ backgroundColor: song.coverColor || 'var(--c-soft)' }}
                className="w-40 h-40 rounded-[20px] overflow-hidden border-2 border-[var(--c-card-pure)] shadow-xl flex items-center justify-center relative"
              >
                {resolvedArtworkUrl && !artworkBroken ? (
                  <img
                    src={resolvedArtworkUrl}
                    alt={`${song.title} cover`}
                    onError={() => setArtworkBroken(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Music className="w-12 h-12 text-[var(--c-tertiary)]/55" />
                )}
                {isPlaying && (
                  <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-extrabold inline-flex items-center gap-1 backdrop-blur-xs">
                    <Volume2 className="w-3 h-3" />
                    <span>Playing</span>
                  </span>
                )}
              </div>
              <div className="space-y-0.5 max-w-full">
                <h4 className="text-base font-extrabold text-[var(--c-tertiary)] truncate">
                  {song.title}
                </h4>
                <p className="text-xs font-semibold text-[var(--c-muted)] truncate">
                  {song.artist}
                </p>
              </div>
            </>
          )}

          {clipStyle === 'lyric' && (
            <div className="w-full rounded-[20px] bg-[var(--c-card)]/90 border border-[var(--c-border-strong)] p-5 shadow-md space-y-3">
              <div className="flex items-center justify-center gap-2">
                <div
                  style={{ backgroundColor: song.coverColor || 'var(--c-soft)' }}
                  className="w-8 h-8 rounded-[8px] overflow-hidden shrink-0 flex items-center justify-center"
                >
                  {resolvedArtworkUrl && !artworkBroken ? (
                    <img
                      src={resolvedArtworkUrl}
                      alt=""
                      onError={() => setArtworkBroken(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Music className="w-4 h-4 text-[var(--c-tertiary)]/60" />
                  )}
                </div>
                <div className="text-left min-w-0">
                  <p className="text-xs font-extrabold text-[var(--c-tertiary)] truncate">
                    {song.title}
                  </p>
                  <p className="text-[10px] font-semibold text-[var(--c-muted)] truncate">
                    {song.artist}
                  </p>
                </div>
              </div>
              <p className="text-sm font-extrabold text-[var(--c-tertiary)] leading-relaxed min-h-[44px] flex items-center justify-center">
                {activeSyncedLine
                  ? `“${activeSyncedLine.text}”`
                  : 'Slide the waveform below to pick the exact part you feel.'}
              </p>
            </div>
          )}

          {clipStyle === 'minimal' && (
            <div className="space-y-2 py-6">
              <div className="w-14 h-14 rounded-full bg-[var(--c-primary-soft)] border border-[var(--c-border-strong)] text-[var(--c-primary-btn)] mx-auto flex items-center justify-center shadow-sm">
                <Music className="w-6 h-6" />
              </div>
              <p className="text-sm font-extrabold text-[var(--c-tertiary)]">Music only</p>
              <p className="text-xs font-semibold text-[var(--c-muted)]">
                {song.title} · {song.artist}
              </p>
            </div>
          )}

          {/* Style Switcher Row (Album Card · Live Snippet · Music Only — inspired by Instagram Stories) */}
          <div
            className="flex flex-wrap items-center justify-center gap-1.5 pt-2"
            role="radiogroup"
            aria-label="Music display style"
          >
            {(
              [
                { id: 'card', label: 'Album cover', icon: Disc3 },
                { id: 'lyric', label: 'Live snippet', icon: Type },
                { id: 'minimal', label: 'Music only', icon: Music },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = clipStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setClipStyle(opt.id)}
                  className={`px-2.5 py-1.5 rounded-full text-[11px] font-extrabold border inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)] border-transparent shadow-sm scale-[1.03]'
                      : 'bg-[var(--c-card)] text-[var(--c-muted)] border-[var(--c-border-strong)] hover:text-[var(--c-tertiary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Instagram Stories-Style Sliding Waveform Clip Scrubber */}
      <div className="px-4 sm:px-5 pt-3.5 pb-5 border-t border-[var(--c-border-strong)] bg-[var(--c-card)] shrink-0 space-y-3">
        {/* Top Controls Row: Clip Duration Circle (15s) · Slim Track Bar · Play/Stop Circle */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleCycleDuration}
            title="Tap to change clip length (15s / 10s / 30s)"
            aria-label={`Clip duration ${effectiveClipLen} seconds — tap to change`}
            className="w-9 h-9 rounded-full border-2 border-[var(--c-tertiary)] text-[var(--c-tertiary)] text-xs font-extrabold tabular-numbers flex items-center justify-center shrink-0 hover:bg-[var(--c-soft)] transition-colors cursor-pointer"
          >
            {effectiveClipLen}
          </button>

          {/* Slim overview timeline with active clip range */}
          <div className="flex-1 min-w-0 space-y-1">
            <div className="relative h-1.5 rounded-full bg-[var(--c-border-strong)]/60 overflow-hidden">
              <div
                className="absolute top-0 bottom-0 rounded-full bg-[var(--c-primary-btn)]"
                style={{
                  left: `${windowLeftPct}%`,
                  width: `${windowWidthPct}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold tabular-numbers text-[var(--c-muted)]">
              <span className="shrink-0">{formatLyricTimestamp(safeClipStart)}</span>
              <span className="text-[var(--c-primary-btn)] truncate inline-flex items-center gap-1">
                {resolvingPreview ? (
                  <>
                    <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
                    <span>Loading 30s audio preview…</span>
                  </>
                ) : hasPreview ? (
                  `Drag box to pick your part · ${formatLyricTimestamp(currentSec)}`
                ) : (
                  `Slide clip window · ${formatLyricTimestamp(safeClipStart)}–${formatLyricTimestamp(clipEndSec)}`
                )}
              </span>
              <span className="shrink-0">{formatLyricTimestamp(clipEndSec)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={!hasPreview}
            aria-pressed={isPlaying}
            aria-label={
              !hasPreview
                ? 'Audio preview unavailable'
                : isPlaying
                  ? 'Stop preview'
                  : 'Play selected clip'
            }
            title={
              !hasPreview
                ? '30s audio preview unavailable for this track'
                : isPlaying
                  ? 'Stop preview'
                  : 'Play selected clip'
            }
            className="w-9 h-9 rounded-full bg-[var(--c-tertiary)] text-[var(--c-on-tertiary)] flex items-center justify-center shrink-0 hover:opacity-90 active:scale-95 transition-all cursor-pointer shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isPlaying ? (
              <Square className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>
        </div>

        {/* Draggable Horizontal Waveform Scrubber with Highlighted Sliding Clip Box */}
        <div
          ref={trackRef}
          onPointerDown={handleWaveformPointerDown}
          onPointerMove={handleWaveformPointerMove}
          onPointerUp={handleWaveformPointerUp}
          onPointerCancel={handleWaveformPointerUp}
          className="relative h-14 w-full rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-1.5 flex items-center select-none touch-none cursor-grab active:cursor-grabbing overflow-hidden"
          role="slider"
          tabIndex={0}
          aria-label="Drag to select your favorite part of the song"
          aria-valuemin={0}
          aria-valuemax={Math.round(maxStartSec)}
          aria-valuenow={Math.round(safeClipStart)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              applyClipStart(safeClipStart + 1, true);
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              applyClipStart(safeClipStart - 1, true);
            } else if (e.key === ' ') {
              e.preventDefault();
              handleTogglePlay();
            }
          }}
        >
          {/* Background Full-Width Waveform Bars */}
          <div className="w-full h-9 flex items-center gap-[3px] pointer-events-none">
            {WAVEFORM_BARS.map((heightPct, idx) => {
              const barPct = (idx / WAVEFORM_BARS.length) * 100;
              const insideWindow =
                barPct >= windowLeftPct && barPct <= windowLeftPct + windowWidthPct;
              const playedPct =
                previewDuration > 0 ? (currentSec / previewDuration) * 100 : 0;
              const isPlayedBar = insideWindow && barPct <= playedPct;

              return (
                <span
                  key={idx}
                  style={{ height: `${heightPct}%` }}
                  className={`flex-1 rounded-full transition-colors ${
                    isPlayedBar
                      ? 'bg-[var(--c-primary-btn)]'
                      : insideWindow
                        ? 'bg-[var(--c-tertiary)]/75'
                        : 'bg-[var(--c-muted)]/30'
                  }`}
                />
              );
            })}
          </div>

          {/* Sliding Bright Framed Clip Window Box (Instagram Music signature!) */}
          <div
            aria-hidden="true"
            style={{
              left: `${windowLeftPct}%`,
              width: `${windowWidthPct}%`,
            }}
            className="pointer-events-none absolute top-1 bottom-1 rounded-[11px] border-2 border-[var(--c-primary-btn)] bg-[var(--c-primary-soft)]/25 shadow-[0_0_0_2px_rgba(165,78,53,0.14)] overflow-hidden"
          >
            {/* Live sweeping playback progress fill inside the framed box */}
            <div
              style={{ width: `${innerProgressPct}%` }}
              className="h-full bg-gradient-to-r from-[var(--c-primary-btn)]/25 to-[var(--c-primary)]/15 transition-all duration-100"
            />
          </div>
        </div>

        {/* Subtle catalog preview note only when streaming preview is unavailable */}
        {!resolvingPreview && !hasPreview && (
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--c-muted)] pt-0.5">
            <span className="inline-flex items-center gap-1 truncate">
              <VolumeX className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Audio preview unavailable offline or for this track</span>
            </span>
            <a
              href={fullSongUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-extrabold text-[var(--c-primary-btn)] hover:underline shrink-0"
            >
              <span>Open full</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
      </div>
    </div>
  );
};
