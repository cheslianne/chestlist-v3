import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Loader2,
  Music,
  Pause,
  Play,
  Quote,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import * as api from '../api';
import {
  clampClipStart,
  formatLyricTimestamp,
  mapLyricTimeToPreviewSec,
  rankRelatableLyricIndices,
} from '../domain/lyrics';
import type { SongLyricLine } from '../types';

export interface LyricPickerSongTarget {
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  previewUrl?: string | null;
  artworkUrl?: string | null;
  coverColor?: string;
  relatableLyric?: string | null;
  lyricTimestampSec?: number | null;
  clipStartSec?: number | null;
  clipEndSec?: number | null;
}

export interface LyricClipSelection {
  relatableLyric: string | null;
  lyricTimestampSec: number | null;
  clipStartSec: number | null;
  clipEndSec: number | null;
}

interface SongLyricPickerProps {
  song: LyricPickerSongTarget;
  diaryContent: string;
  diaryThemes?: string[];
  mode: 'attach' | 'edit';
  onCancel: () => void;
  onConfirm: (selection: LyricClipSelection) => void;
}

// Tactile Instagram-style waveform heights across the 30s preview bar
const WAVEFORM_BARS = [
  32, 48, 62, 42, 74, 88, 66, 52, 78, 95,
  84, 60, 44, 70, 92, 100, 82, 58, 72, 90,
  76, 50, 64, 86, 94, 68, 54, 74, 46, 36,
];

const DEFAULT_CLIP_WINDOW_SEC = 15;

export const SongLyricPicker: React.FC<SongLyricPickerProps> = ({
  song,
  diaryContent,
  diaryThemes = [],
  mode,
  onCancel,
  onConfirm,
}) => {
  const [loadingLyrics, setLoadingLyrics] = useState(true);
  const [lyricsLines, setLyricsLines] = useState<SongLyricLine[]>([]);
  const [lyricsSynced, setLyricsSynced] = useState(false);
  const [trackDurationSec, setTrackDurationSec] = useState<number>(
    Math.max(30, Math.round((song.durationMs || 210000) / 1000))
  );
  const [lyricFilter, setLyricFilter] = useState('');

  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [customLyric, setCustomLyric] = useState<string>(song.relatableLyric || '');
  const [lyricTimestampSec, setLyricTimestampSec] = useState<number | null>(
    song.lyricTimestampSec ?? null
  );

  // Audio clip scrubber state (Instagram Music-style 30s preview clip selector)
  const [previewDuration, setPreviewDuration] = useState<number>(30);
  const [clipStartSec, setClipStartSec] = useState<number>(
    clampClipStart(song.clipStartSec ?? 0, 30)
  );
  const [currentSec, setCurrentSec] = useState<number>(song.clipStartSec ?? 0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioFailed, setAudioFailed] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lineRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  const hasPreview = Boolean(song.previewUrl) && !audioFailed;
  const clipEndSec = Math.min(previewDuration, clipStartSec + DEFAULT_CLIP_WINDOW_SEC);

  // Fetch synced/plain lyrics for this track
  useEffect(() => {
    let active = true;
    setLoadingLyrics(true);
    void api
      .fetchSongLyrics({
        title: song.title,
        artist: song.artist,
        album: song.album,
      })
      .then((res) => {
        if (!active) return;
        setLyricsLines(res.lines);
        setLyricsSynced(res.synced);
        if (res.durationSec && res.durationSec > 0) {
          setTrackDurationSec(res.durationSec);
        }
      })
      .finally(() => {
        if (active) setLoadingLyrics(false);
      });
    return () => {
      active = false;
    };
  }, [song.title, song.artist, song.album]);

  // Clean up audio on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      if (audio) {
        audio.pause();
      }
    };
  }, []);

  const relatableIndices = useMemo(
    () => rankRelatableLyricIndices(lyricsLines, diaryContent, diaryThemes, 3),
    [lyricsLines, diaryContent, diaryThemes]
  );
  const relatableSet = useMemo(() => new Set(relatableIndices), [relatableIndices]);

  const filteredLines = useMemo(() => {
    const q = lyricFilter.trim().toLowerCase();
    return lyricsLines
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => !q || line.text.toLowerCase().includes(q));
  }, [lyricsLines, lyricFilter]);

  const playFromSecond = (sec: number) => {
    const audio = audioRef.current;
    if (!audio || !hasPreview) return;
    const safeSec = Math.max(0, Math.min(Math.max(0, previewDuration - 1), sec));
    audio.currentTime = safeSec;
    setCurrentSec(safeSec);
    audio
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => {
        setAudioFailed(true);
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
        currentSec >= clipStartSec && currentSec < clipEndSec - 0.5 ? currentSec : clipStartSec;
      playFromSecond(startAt);
    }
  };

  const handleChangeClipStart = (nextStart: number, autoplay = false) => {
    const clamped = clampClipStart(nextStart, previewDuration);
    setClipStartSec(clamped);
    setCurrentSec(clamped);
    if (audioRef.current && hasPreview) {
      audioRef.current.currentTime = clamped;
      if (autoplay || isPlaying) {
        playFromSecond(clamped);
      }
    }
  };

  const handleSelectLyricLine = (index: number) => {
    const clickedLine = lyricsLines[index];
    if (!clickedLine) return;

    // Allow selecting a 1- or 2-line consecutive lyric couplet effortlessly
    let nextIndices: number[];
    if (selectedIndices.includes(index)) {
      nextIndices = selectedIndices.filter((i) => i !== index);
    } else if (
      selectedIndices.length === 1 &&
      Math.abs(selectedIndices[0] - index) === 1
    ) {
      nextIndices = [...selectedIndices, index].sort((a, b) => a - b);
    } else {
      nextIndices = [index];
    }

    setSelectedIndices(nextIndices);

    if (nextIndices.length === 0) {
      setCustomLyric('');
      setLyricTimestampSec(null);
      return;
    }

    const joined = nextIndices
      .map((i) => lyricsLines[i]?.text || '')
      .filter(Boolean)
      .join(' / ')
      .slice(0, 220);
    setCustomLyric(joined);

    const firstTime = lyricsLines[nextIndices[0]]?.timeSec ?? null;
    setLyricTimestampSec(firstTime);

    // Smoothly align preview clip scrubber when synced timestamp is available
    if (firstTime !== null && hasPreview) {
      const mappedSec = mapLyricTimeToPreviewSec(firstTime, trackDurationSec, previewDuration);
      handleChangeClipStart(mappedSec, isPlaying);
    }
  };

  const jumpToLine = (index: number) => {
    setLyricFilter('');
    handleSelectLyricLine(index);
    window.setTimeout(() => {
      lineRefs.current[index]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  };

  const handleConfirmClick = () => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
    const cleanedLyric = customLyric.trim().slice(0, 220);
    onConfirm({
      relatableLyric: cleanedLyric || null,
      lyricTimestampSec,
      clipStartSec: hasPreview ? clipStartSec : null,
      clipEndSec: hasPreview ? clipEndSec : null,
    });
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Audio element for real-time clip audition */}
      {song.previewUrl && (
        <audio
          ref={audioRef}
          src={song.previewUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setPreviewDuration(Math.round(d));
            }
          }}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            setCurrentSec(t);
            if (t >= clipEndSec && isPlaying) {
              e.currentTarget.currentTime = clipStartSec;
            }
          }}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentSec(clipStartSec);
          }}
          onError={() => {
            setAudioFailed(true);
            setIsPlaying(false);
          }}
        />
      )}

      {/* Header */}
      <div className="p-4 sm:p-5 pb-3 border-b border-[var(--c-border)] shrink-0 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              audioRef.current?.pause();
              onCancel();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--c-muted)] hover:text-[var(--c-tertiary)] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{mode === 'attach' ? 'Back to songs' : 'Close'}</span>
          </button>
          <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-primary-btn)]">
            Pick Relatable Lyric &amp; Part
          </span>
        </div>

        {/* Song Mini Banner */}
        <div className="flex items-center gap-3">
          <div
            style={{ backgroundColor: song.coverColor || 'var(--c-soft)' }}
            className="w-11 h-11 rounded-[12px] shrink-0 overflow-hidden border border-[var(--c-border)] flex items-center justify-center"
          >
            {song.artworkUrl ? (
              <img src={song.artworkUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <Music className="w-5 h-5 text-[var(--c-muted)]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="text-sm font-extrabold text-[var(--c-tertiary)] truncate">{song.title}</h4>
            <p className="text-xs font-semibold text-[var(--c-muted)] truncate">
              {song.artist} · {song.album}
            </p>
          </div>
        </div>

        {/* Instagram-style 30s Audio Clip Navigator */}
        {hasPreview && (
          <div className="rounded-[14px] bg-[var(--c-card)] border border-[var(--c-border-strong)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Pause selected clip' : 'Play selected clip'}
                  className="w-8 h-8 rounded-full bg-[var(--c-primary-btn)] text-white flex items-center justify-center shrink-0 cursor-pointer hover:opacity-95 active:scale-95 transition-transform"
                >
                  {isPlaying ? (
                    <Pause className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  )}
                </button>
                <div>
                  <p className="text-[11px] font-extrabold text-[var(--c-tertiary)]">
                    Preview Clip Part
                  </p>
                  <p className="text-[10px] font-semibold text-[var(--c-muted)] tabular-numbers">
                    Starts at {formatLyricTimestamp(clipStartSec)} – {formatLyricTimestamp(clipEndSec)}
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-extrabold tabular-numbers text-[var(--c-primary-btn)]">
                {formatLyricTimestamp(currentSec)} / {formatLyricTimestamp(previewDuration)}
              </span>
            </div>

            {/* Interactive Waveform Bars */}
            <div
              className="flex items-end gap-[3px] h-10 px-1 cursor-pointer select-none"
              role="group"
              aria-label="Audio clip waveform scrubber"
            >
              {WAVEFORM_BARS.map((heightPct, idx) => {
                const barSec = (idx / WAVEFORM_BARS.length) * previewDuration;
                const inWindow = barSec >= clipStartSec && barSec <= clipEndSec;
                const isPastCursor = inWindow && barSec <= currentSec;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleChangeClipStart(barSec, true)}
                    aria-label={`Start clip at ${formatLyricTimestamp(barSec)}`}
                    className="flex-1 h-full flex items-end cursor-pointer group"
                  >
                    <span
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-full transition-colors ${
                        isPastCursor
                          ? 'bg-[var(--c-primary-btn)]'
                          : inWindow
                            ? 'bg-[var(--c-secondary)]/75 group-hover:bg-[var(--c-primary-btn)]'
                            : 'bg-[var(--c-border-strong)]/60 group-hover:bg-[var(--c-muted)]'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <input
              type="range"
              min={0}
              max={Math.max(0, previewDuration - 5)}
              step={1}
              value={clipStartSec}
              onChange={(e) => handleChangeClipStart(Number(e.target.value), false)}
              aria-label="Slide to choose clip start second"
              className="w-full accent-[var(--c-primary-btn)] cursor-pointer h-1.5"
            />
          </div>
        )}
      </div>

      {/* Scrollable Lyrics Navigator */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-extrabold text-[var(--c-tertiary)] flex items-center gap-1.5">
            <Quote className="w-3.5 h-3.5 text-[var(--c-primary)]" />
            <span>Tap the lyric line you relate to (1–2 lines)</span>
          </p>
          {lyricsSynced && (
            <span className="text-[10px] font-bold text-[var(--c-secondary)]">Synced timestamps</span>
          )}
        </div>

        {/* Suggested Diary-Matching Lyric Jump Pills */}
        {!loadingLyrics && relatableIndices.length > 0 && (
          <div className="rounded-[12px] bg-[var(--c-secondary-soft)]/70 border border-[var(--c-border)] p-2.5 space-y-1.5">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--c-secondary)] flex items-center gap-1">
              <Sparkles className="w-3 h-3" />
              <span>Lines that connect with your entry</span>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {relatableIndices.map((idx) => {
                const l = lyricsLines[idx];
                if (!l) return null;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => jumpToLine(idx)}
                    className="text-left text-[11px] font-bold px-2.5 py-1 rounded-full bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] text-[var(--c-tertiary)] hover:border-[var(--c-primary-btn)] hover:text-[var(--c-primary-btn)] transition-colors cursor-pointer max-w-full truncate"
                  >
                    {l.timeSec !== null ? `${formatLyricTimestamp(l.timeSec)} · ` : ''}
                    “{l.text}”
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Filter inside lyrics when long */}
        {!loadingLyrics && lyricsLines.length > 10 && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--c-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={lyricFilter}
              onChange={(e) => setLyricFilter(e.target.value)}
              placeholder="Find a specific word or chorus in the lyrics..."
              aria-label="Filter song lyrics"
              className="chest-input w-full pl-8 pr-8 py-1.5 text-xs"
            />
            {lyricFilter && (
              <button
                type="button"
                onClick={() => setLyricFilter('')}
                aria-label="Clear lyric search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--c-muted)] hover:text-[var(--c-tertiary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {loadingLyrics ? (
          <div className="py-10 flex flex-col items-center justify-center gap-2 text-[var(--c-muted)]">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--c-primary)]" />
            <p className="text-xs font-bold">Fetching song lyrics...</p>
          </div>
        ) : lyricsLines.length === 0 ? (
          <div className="rounded-[14px] bg-[var(--c-card)] border border-[var(--c-border)] p-4 text-center space-y-1.5">
            <p className="text-xs font-extrabold text-[var(--c-tertiary)]">
              Synced lyrics weren’t found online for this track.
            </p>
            <p className="text-[11px] font-semibold text-[var(--c-muted)]">
              You can still slide the clip bar above to your favorite part and type or paste the lyric line you relate to below.
            </p>
          </div>
        ) : (
          <div className="space-y-1 max-h-[240px] sm:max-h-[300px] overflow-y-auto pr-1">
            {filteredLines.map(({ line, index }) => {
              const isSelected = selectedIndices.includes(index);
              const isRelatable = relatableSet.has(index);
              return (
                <button
                  key={`${index}-${line.timeSec ?? 'p'}`}
                  ref={(el) => {
                    lineRefs.current[index] = el;
                  }}
                  type="button"
                  onClick={() => handleSelectLyricLine(index)}
                  aria-pressed={isSelected}
                  className={`w-full text-left px-3 py-2 rounded-[11px] border text-xs transition-all flex items-start gap-2.5 cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--c-primary-soft)] border-[var(--c-primary-btn)] text-[var(--c-tertiary)] font-extrabold shadow-xs'
                      : 'bg-[var(--c-card)]/60 border-transparent hover:bg-[var(--c-soft)]/70 text-[var(--c-tertiary)]/90 font-semibold'
                  }`}
                >
                  {line.timeSec !== null && (
                    <span className="text-[10px] font-extrabold tabular-numbers text-[var(--c-muted)] shrink-0 mt-0.5 w-8">
                      {formatLyricTimestamp(line.timeSec)}
                    </span>
                  )}
                  <span className="flex-1 leading-snug">{line.text}</span>
                  {isRelatable && !isSelected && (
                    <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-[var(--c-secondary-soft)] text-[var(--c-secondary)] shrink-0">
                      ✨ Fit
                    </span>
                  )}
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 text-[var(--c-primary-btn)] shrink-0 mt-0.5" strokeWidth={3} />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Editable Relatable Lyric Quote Box */}
        <div className="space-y-1.5 pt-2 border-t border-[var(--c-border)]">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="relatable-lyric-input"
              className="text-[11px] font-extrabold text-[var(--c-tertiary)]"
            >
              Highlighted lyric on your diary card (optional)
            </label>
            {customLyric && (
              <button
                type="button"
                onClick={() => {
                  setCustomLyric('');
                  setSelectedIndices([]);
                  setLyricTimestampSec(null);
                }}
                className="text-[10px] font-bold text-[var(--c-muted)] hover:text-[var(--c-alert)] cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
          <textarea
            id="relatable-lyric-input"
            rows={2}
            value={customLyric}
            onChange={(e) => setCustomLyric(e.target.value)}
            maxLength={220}
            placeholder="Tap a lyric line above or paste the exact line you relate to..."
            className="chest-input w-full px-3 py-2 text-xs leading-relaxed resize-none"
          />
        </div>
      </div>

      {/* Footer Actions */}
      <div className="p-4 border-t border-[var(--c-border-strong)] bg-[var(--c-card)] shrink-0 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            audioRef.current?.pause();
            onCancel();
          }}
          className="px-3.5 py-2 rounded-[12px] border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] text-xs font-bold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
        >
          {mode === 'attach' ? 'Back' : 'Cancel'}
        </button>
        <button
          type="button"
          onClick={handleConfirmClick}
          className="chest-button-primary px-4 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
          <span>{mode === 'attach' ? 'Attach this part' : 'Save lyric part'}</span>
        </button>
      </div>
    </div>
  );
};
