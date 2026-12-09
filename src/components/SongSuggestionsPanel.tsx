import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  Search,
  Sparkles,
  Plus,
  Play,
  Pause,
  ExternalLink,
  Disc3,
  AlertCircle,
  RefreshCw,
  Music,
  Loader2,
} from 'lucide-react';
import {
  CatalogSong,
  DiaryMood,
  AttachedSong,
  SongEnergy,
  DiaryDetectedLanguage,
} from '../types';
import * as api from '../api';
import { buildSpotifySearchUrl } from '../domain/songs';

interface SongSuggestionsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  noteId?: string;
  noteContent: string;
  noteMood: DiaryMood;
  noteEnergy?: SongEnergy;
  noteThemes?: string[];
  noteLanguage?: DiaryDetectedLanguage;
  noteSummary?: string;
  onSelectSong: (song: AttachedSong) => void;
}

export const SongSuggestionsPanel: React.FC<SongSuggestionsPanelProps> = (props) => {
  if (!props.isOpen) return null;
  return <SongSuggestionsPanelContent {...props} />;
};

const SongSuggestionsPanelContent: React.FC<SongSuggestionsPanelProps> = ({
  onClose,
  noteId,
  noteContent,
  noteMood,
  noteEnergy,
  noteThemes,
  noteLanguage,
  noteSummary,
  onSelectSong,
}) => {
  const [isLoading, setIsLoading] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [suggestedSongs, setSuggestedSongs] = useState<CatalogSong[]>([]);
  const [summary, setSummary] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<CatalogSong[] | null>(null);
  const [playingSongId, setPlayingSongId] = useState<string | null>(null);
  const [brokenArtworkIds, setBrokenArtworkIds] = useState<Record<string, boolean>>({});

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const searchDebounceRef = useRef<number | null>(null);
  const searchSeqRef = useRef(0);

  const stopPreview = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setPlayingSongId(null);
  }, []);

  // Fetch real song suggestions from backend (Gemini + iTunes/Deezer)
  const loadSuggestions = useCallback(async () => {
    try {
      const res = await api.suggestSongs({
        noteId,
        content: noteContent,
        mood: noteMood,
        energy: noteEnergy,
        themes: noteThemes,
        language: noteLanguage,
        summary: noteSummary,
      });
      setSuggestedSongs(res.songs);
      setSummary(res.summary);
      setHasError(false);
    } catch (err) {
      console.error('SongSuggestionsPanel.fetchSuggestions failed:', err);
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  }, [noteId, noteContent, noteMood, noteEnergy, noteThemes, noteLanguage, noteSummary]);

  const fetchSuggestions = useCallback(() => {
    setIsLoading(true);
    setHasError(false);
    stopPreview();
    void loadSuggestions();
  }, [loadSuggestions, stopPreview]);

  useEffect(() => {
    let active = true;
    void api
      .suggestSongs({
        noteId,
        content: noteContent,
        mood: noteMood,
        energy: noteEnergy,
        themes: noteThemes,
        language: noteLanguage,
        summary: noteSummary,
      })
      .then((res) => {
        if (!active) return;
        setSuggestedSongs(res.songs);
        setSummary(res.summary);
        setHasError(false);
      })
      .catch((err) => {
        if (!active) return;
        console.error('SongSuggestionsPanel.fetchSuggestions failed:', err);
        setHasError(true);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [noteId, noteContent, noteMood, noteEnergy, noteThemes, noteLanguage, noteSummary]);

  // Clean up audio & timers on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      if (searchDebounceRef.current) {
        window.clearTimeout(searchDebounceRef.current);
      }
      if (audio) {
        audio.pause();
      }
    };
  }, []);

  // Close panel on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopPreview();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, stopPreview]);

  // Debounced live song search
  const handleSearchChange = (query: string) => {
    setSearchQuery(query);
    if (searchDebounceRef.current) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }

    const trimmed = query.trim();
    if (!trimmed) {
      searchSeqRef.current += 1;
      setSearchResults(null);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    const seq = ++searchSeqRef.current;
    searchDebounceRef.current = window.setTimeout(async () => {
      try {
        const matches = await api.searchSongCatalog(trimmed);
        if (searchSeqRef.current === seq) {
          setSearchResults(matches);
          setHasError(false);
        }
      } catch (err) {
        console.error('SongSuggestionsPanel.searchSongCatalog failed:', err);
        if (searchSeqRef.current === seq) {
          setHasError(true);
        }
      } finally {
        if (searchSeqRef.current === seq) {
          setIsSearching(false);
        }
      }
    }, 320);
  };

  // Toggle 30-second audio preview inside the suggestions drawer
  const handleTogglePreview = (song: CatalogSong) => {
    if (!song.previewUrl) return;
    const audio = audioRef.current;
    if (!audio) return;

    if (playingSongId === song.id) {
      stopPreview();
      return;
    }

    audio.pause();
    audio.src = song.previewUrl;
    audio.currentTime = 0;
    setPlayingSongId(song.id);
    audio.play().catch(() => {
      setPlayingSongId(null);
    });
  };

  // Close without selecting: records "skipped" for the suggested songs
  const handleDismiss = () => {
    stopPreview();
    if (suggestedSongs.length > 0 && !searchResults) {
      suggestedSongs.forEach((song) => {
        api.recordSongFeedback(song.id, 'skipped', noteMood);
      });
    }
    onClose();
  };

  // Select song: records "picked" and notifies parent with full metadata
  const handlePick = (song: CatalogSong) => {
    stopPreview();
    api.recordSongFeedback(song.id, 'picked', noteMood);
    onSelectSong({
      provider: song.provider || 'curated',
      trackId: song.id,
      title: song.title,
      artist: song.artist,
      album: song.album,
      durationMs: song.durationMs,
      previewUrl: song.previewUrl ?? null,
      artworkUrl: song.artworkUrl ?? null,
      externalUrl: song.externalUrl ?? buildSpotifySearchUrl(song.title, song.artist),
      coverColor: song.coverColor,
    });
    onClose();
  };

  const displayedSongs = searchResults !== null ? searchResults : suggestedSongs;

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden bg-black/35 backdrop-blur-xs flex justify-end transition-opacity duration-250"
      onClick={handleDismiss}
    >
      {/* Shared hidden audio element for 30s live song previews */}
      <audio
        ref={audioRef}
        preload="none"
        onEnded={() => setPlayingSongId(null)}
        onError={() => setPlayingSongId(null)}
      />

      {/* Desktop Slide-in Panel (~420px) / Mobile Bottom Sheet */}
      <div
        className="w-full sm:max-w-md h-auto max-h-[85vh] sm:max-h-full sm:h-full bg-white rounded-t-[24px] sm:rounded-t-none sm:rounded-l-[24px] shadow-2xl border-t sm:border-t-0 sm:border-l border-[var(--color-border)] flex flex-col justify-between self-end sm:self-auto animate-in slide-in-from-bottom sm:slide-in-from-right duration-250"
        role="dialog"
        aria-modal="true"
        aria-labelledby="song-panel-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Panel Header */}
        <div className="p-5 pb-3 border-b border-[var(--color-border)] shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-[var(--color-primary)]">
                <Sparkles className="w-4 h-4" />
                <span className="text-xs font-bold uppercase tracking-wider">
                  Attached Song Recommender
                </span>
              </div>
              <h3
                id="song-panel-title"
                className="text-lg font-bold text-[var(--color-text)] mt-0.5"
              >
                Songs that fit this entry
              </h3>
            </div>
            <button
              type="button"
              onClick={handleDismiss}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--color-muted)] hover:bg-slate-100 hover:text-[var(--color-text)] transition-colors cursor-pointer"
              aria-label="Close song suggestions"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* One-line summary of what was understood */}
          {!isLoading && !hasError && summary && (
            <p className="text-xs text-[var(--color-muted)] mt-1.5 font-medium leading-relaxed">
              &ldquo;{summary}&rdquo;
            </p>
          )}

          {/* Live Search field at the top */}
          <div className="relative mt-3">
            <Search className="w-4 h-4 text-[var(--color-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search real songs by title or artist"
              placeholder="Search any song or artist (OPM, Western...)..."
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="chest-input w-full pl-9 pr-9 py-2 text-xs"
            />
            {isSearching && (
              <Loader2 className="w-3.5 h-3.5 text-[var(--color-primary)] animate-spin absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            )}
          </div>
        </div>

        {/* Panel Body: Loading / Error / Empty / List */}
        <div className="p-5 overflow-y-auto flex-1 space-y-3">
          {isLoading ? (
            /* Loading Skeleton */
            <div className="space-y-3 py-2 animate-pulse">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-[16px] border border-[var(--color-border)]/60 flex items-center gap-3 bg-slate-50/60"
                >
                  <div className="w-12 h-12 rounded-[12px] bg-slate-200 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="w-3/4 h-3.5 bg-slate-200 rounded" />
                    <div className="w-1/2 h-2.5 bg-slate-200 rounded" />
                    <div className="w-4/5 h-2 bg-slate-100 rounded" />
                  </div>
                  <div className="w-9 h-9 rounded-full bg-slate-200 shrink-0" />
                </div>
              ))}
            </div>
          ) : hasError ? (
            /* Error State with Retry */
            <div className="py-12 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-[var(--color-text)]">
                {api.GENERIC_USER_ERROR}
              </h4>
              <button
                type="button"
                onClick={fetchSuggestions}
                className="chest-button-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer mt-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : displayedSongs.length === 0 ? (
            /* Empty Search State */
            <div className="py-12 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-[var(--color-container)]/40 text-[var(--color-muted)] flex items-center justify-center mx-auto">
                <Disc3 className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-[var(--color-text)]">
                No matching songs found.
              </h4>
              <p className="text-xs text-[var(--color-muted)] max-w-xs mx-auto">
                Try another song title or artist name, or clear the search to see AI picks.
              </p>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => handleSearchChange('')}
                  className="chest-button-secondary px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                >
                  Clear search
                </button>
              )}
            </div>
          ) : (
            /* List of Real Song Rows */
            <div className="space-y-2.5">
              {displayedSongs.map((song) => {
                const isThisPlaying = playingSongId === song.id;
                const showArtwork = Boolean(song.artworkUrl) && !brokenArtworkIds[song.id];
                const externalHref =
                  song.externalUrl || buildSpotifySearchUrl(song.title, song.artist);

                return (
                  <div
                    key={song.id}
                    className={`p-3 rounded-[16px] bg-white border transition-all flex items-center justify-between gap-2.5 group ${
                      isThisPlaying
                        ? 'border-[var(--color-primary)] ring-1 ring-[var(--color-primary)]/30 shadow-sm'
                        : 'border-[var(--color-border)] hover:border-[var(--color-primary)]/60 hover:shadow-sm'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {/* 48px rounded album cover or colored fallback */}
                      <div
                        style={{ backgroundColor: song.coverColor }}
                        className="w-12 h-12 rounded-[12px] flex items-center justify-center shrink-0 border border-black/5 shadow-xs text-slate-700 overflow-hidden relative"
                      >
                        {showArtwork ? (
                          <img
                            src={song.artworkUrl || ''}
                            alt={`${song.title} by ${song.artist} cover`}
                            loading="lazy"
                            onError={() =>
                              setBrokenArtworkIds((prev) => ({ ...prev, [song.id]: true }))
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Music className="w-5 h-5 opacity-70" />
                        )}
                      </div>

                      {/* Title, Artist, & "Why it fits" line */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <h5 className="text-xs sm:text-sm font-bold text-[var(--color-text)] truncate">
                            {song.title}
                          </h5>
                          <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                            {song.language}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--color-muted)] truncate font-medium">
                          {song.artist} <span className="opacity-60">·</span> {song.album}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <p className="text-[11px] text-[var(--color-muted)]/90 truncate italic flex-1">
                            {song.whyItFits}
                          </p>
                          <a
                            href={externalHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Open ${song.title} by ${song.artist} in music app`}
                            className="text-[10px] font-semibold text-[var(--color-primary)] hover:underline inline-flex items-center gap-0.5 shrink-0"
                          >
                            <span>Open</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                      </div>
                    </div>

                    {/* Preview Play/Pause & Attach Buttons */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {song.previewUrl && (
                        <button
                          type="button"
                          onClick={() => handleTogglePreview(song)}
                          aria-pressed={isThisPlaying}
                          aria-label={
                            isThisPlaying
                              ? `Pause 30-second preview of ${song.title}`
                              : `Play 30-second preview of ${song.title}`
                          }
                          className={`w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
                            isThisPlaying
                              ? 'bg-[var(--color-primary)] text-white shadow-xs'
                              : 'bg-slate-100 text-[var(--color-text)] hover:bg-[var(--color-container)] hover:text-[var(--color-primary)]'
                          }`}
                          title={isThisPlaying ? 'Pause preview' : 'Play 30s preview'}
                        >
                          {isThisPlaying ? (
                            <Pause className="w-4 h-4 fill-current" />
                          ) : (
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handlePick(song)}
                        aria-label={`Attach ${song.title} by ${song.artist} to note`}
                        className="w-11 h-11 rounded-full bg-[var(--color-container)] hover:bg-[var(--color-primary)] text-[var(--color-primary)] hover:text-white transition-all flex items-center justify-center shrink-0 cursor-pointer shadow-xs active:scale-95"
                        title="Attach to note"
                      >
                        <Plus className="w-5 h-5 stroke-[2.2]" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Panel Footer */}
        <div className="p-4 border-t border-[var(--color-border)] bg-slate-50/60 rounded-b-[24px] sm:rounded-b-none text-center shrink-0">
          <p className="text-[11px] text-[var(--color-muted)]">
            Tap play for a 30s preview, Open for the full track, or + to attach to your diary entry.
          </p>
        </div>
      </div>
    </div>
  );
};

