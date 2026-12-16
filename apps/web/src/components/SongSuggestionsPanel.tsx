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
  Heart,
  ThumbsDown,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import {
  CatalogSong,
  DiaryMood,
  AttachedSong,
  SongEnergy,
  SongLanguage,
  DiaryDetectedLanguage,
} from '@chestlist/domain/types';
import * as api from '../api';
import { buildSpotifySearchUrl } from '@chestlist/domain/songs';
import { AiTasteModal } from './AiTasteModal';
import { SongLyricPicker, type LyricClipSelection } from './SongLyricPicker';

const DRAWER_LANGUAGE_FILTERS: ReadonlyArray<{ value: SongLanguage; label: string }> = [
  { value: 'All', label: 'Global Mix' },
  { value: 'OPM', label: 'OPM' },
  { value: 'Western', label: 'English' },
  { value: 'Korean', label: 'Korean' },
  { value: 'Chinese', label: 'Chinese' },
  { value: 'Japanese', label: 'Japanese' },
];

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
  const [isPersonalized, setIsPersonalized] = useState(false);
  const [activeLangFilter, setActiveLangFilter] = useState<SongLanguage>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<CatalogSong[] | null>(null);
  const [playingSongId, setPlayingSongId] = useState<string | null>(null);
  const [brokenArtworkIds, setBrokenArtworkIds] = useState<Record<string, boolean>>({});
  const [lovedSongIds, setLovedSongIds] = useState<Record<string, boolean>>({});
  const [hiddenSongIds, setHiddenSongIds] = useState<Record<string, boolean>>({});
  const [isTasteModalOpen, setIsTasteModalOpen] = useState(false);
  const [lyricPickerSong, setLyricPickerSong] = useState<CatalogSong | null>(null);
  // Instagram-style: "For you" (matched to this entry) and "Trending" (PH chart this week)
  const [activeTab, setActiveTab] = useState<'forYou' | 'trending'>('forYou');
  const [trendingSongs, setTrendingSongs] = useState<CatalogSong[] | null>(null);
  const [isTrendingLoading, setIsTrendingLoading] = useState(false);
  const [trendingError, setTrendingError] = useState(false);
  // True while an instant list is shown and the AI is still finding picks for this entry
  const [isRefining, setIsRefining] = useState(false);
  const [needsSpotifyReconnect] = useState(() => api.spotifyTasteNeedsReconnect());
  const suggestSeqRef = useRef(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const searchDebounceRef = useRef<number | null>(null);
  const searchSeqRef = useRef(0);
  const seenTitlesRef = useRef<string[]>([]);

  const stopPreview = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setPlayingSongId(null);
  }, []);

  const suggestedSongsRef = useRef<CatalogSong[]>([]);
  useEffect(() => {
    suggestedSongsRef.current = suggestedSongs;
  }, [suggestedSongs]);

  /** Swaps in the AI's picks; stops a preview whose song is no longer in the list. */
  const replaceSuggestions = useCallback(
    (songs: CatalogSong[]) => {
      setSuggestedSongs(songs);
      setPlayingSongId((current) => {
        if (current && !songs.some((s) => s.id === current)) {
          audioRef.current?.pause();
          return null;
        }
        return current;
      });
    },
    []
  );

  const loadSuggestions = useCallback(
    async (options?: { excludeCurrent?: boolean; langOverride?: SongLanguage }) => {
      try {
        const seq = ++suggestSeqRef.current;
        const chosenLang = options?.langOverride ?? activeLangFilter;
        const excludeTitles = options?.excludeCurrent ? seenTitlesRef.current.slice(-18) : [];
        if (!options?.excludeCurrent) {
          const instant = await api.getInstantSongSuggestions({
            mood: noteMood,
            content: noteContent,
            themes: noteThemes,
            language: noteLanguage,
            songLanguageOverride: chosenLang,
          });
          if (seq !== suggestSeqRef.current) return;
          if (instant.length > 0) {
            setSuggestedSongs(instant);
            setIsLoading(false);
            setIsRefining(true);
          }
        }
        const res = await api.suggestSongs({
          noteId,
          content: noteContent,
          mood: noteMood,
          energy: noteEnergy,
          themes: noteThemes,
          language: noteLanguage,
          summary: noteSummary,
          excludeTitles,
          songLanguageOverride: chosenLang,
        });
        if (seq !== suggestSeqRef.current) return;
        replaceSuggestions(res.songs);
        setSummary(res.summary);
        setIsPersonalized(Boolean(res.personalized));
        setHiddenSongIds({});
        seenTitlesRef.current = options?.excludeCurrent
          ? [...seenTitlesRef.current.slice(-12), ...res.songs.map((s) => s.title)]
          : res.songs.map((s) => s.title);
        setHasError(false);
      } catch (err) {
        console.error('SongSuggestionsPanel.fetchSuggestions failed:', err);
        // Keep the instant list if one is showing; only show an error when there is nothing.
        setHasError((prev) => prev || suggestedSongsRef.current.length === 0);
      } finally {
        setIsLoading(false);
        setIsRefining(false);
      }
    },
    [
      replaceSuggestions,
      activeLangFilter,
      noteId,
      noteContent,
      noteMood,
      noteEnergy,
      noteThemes,
      noteLanguage,
      noteSummary,
    ]
  );

  const fetchSuggestions = useCallback(
    (excludeCurrent = false, langOverride?: SongLanguage) => {
      setIsLoading(true);
      setHasError(false);
      stopPreview();
      void loadSuggestions({ excludeCurrent, langOverride });
    },
    [loadSuggestions, stopPreview]
  );

  useEffect(() => {
    let active = true;
    void api
      .getSongLanguageSetting()
      .then((savedLang) => {
        const initialLang: SongLanguage = savedLang === 'Mixed' ? 'All' : savedLang;
        if (active) setActiveLangFilter(initialLang);
        return loadSuggestions({ langOverride: initialLang });
      })
      .catch((err) => {
        if (!active) return;
        console.error('SongSuggestionsPanel.initialLoad failed:', err);
        setHasError(true);
        setIsLoading(false);
      });
    return () => {
      active = false;
      // Ignore results that arrive after this entry's inputs changed or the panel closed
      suggestSeqRef.current += 1;
    };
    // loadSuggestions is intentionally not a dependency: it changes with the language filter,
    // which the pills reload explicitly. This effect reloads when the entry itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId, noteContent, noteMood, noteEnergy, noteThemes, noteLanguage, noteSummary]);

  const openTab = useCallback(
    (tab: 'forYou' | 'trending') => {
      setActiveTab(tab);
      setSearchQuery('');
      setSearchResults(null);
      if (tab !== 'trending' || trendingSongs !== null || isTrendingLoading) return;
      setIsTrendingLoading(true);
      setTrendingError(false);
      api
        .getTrendingSongs()
        .then((songs) => setTrendingSongs(songs))
        .catch((err) => {
          console.error('SongSuggestionsPanel.getTrendingSongs failed:', err);
          setTrendingError(true);
        })
        .finally(() => setIsTrendingLoading(false));
    },
    [trendingSongs, isTrendingLoading]
  );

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

  // Close panel on Escape (when taste modal is not open on top)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isTasteModalOpen) {
        stopPreview();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, stopPreview, isTasteModalOpen]);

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
    }, 280);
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

  // Explicit ❤️ Love feedback (teaches AI to favor this artist/song/vibe)
  const handleLoveSong = (song: CatalogSong) => {
    setLovedSongIds((prev) => ({ ...prev, [song.id]: true }));
    void api.recordSongFeedback(song.id, 'liked', noteMood, {
      title: song.title,
      artist: song.artist,
    });
  };

  // Explicit 👎 Not my vibe feedback (hides track & prevents AI from suggesting it again)
  const handleDislikeSong = (song: CatalogSong) => {
    if (playingSongId === song.id) {
      stopPreview();
    }
    setHiddenSongIds((prev) => ({ ...prev, [song.id]: true }));
    void api.recordSongFeedback(song.id, 'disliked', noteMood, {
      title: song.title,
      artist: song.artist,
    });
  };

  // Closing is not feedback: you may just be done browsing. Skips are recorded on pick instead.
  const handleDismiss = () => {
    stopPreview();
    onClose();
  };

  // Select song: records "picked" with title+artist and notifies parent with full metadata + optional lyric/clip
  const handlePick = (song: CatalogSong, selection?: LyricClipSelection) => {
    stopPreview();
    void api.recordSongFeedback(song.id, 'picked', noteMood, {
      title: song.title,
      artist: song.artist,
    });
    // You chose a different song over the "For you" picks you were looking at: a soft "not this time".
    if (activeTab === 'forYou' && searchResults === null && !isRefining) {
      suggestedSongs.forEach((other) => {
        if (other.id === song.id || lovedSongIds[other.id] || hiddenSongIds[other.id]) return;
        void api.recordSongFeedback(other.id, 'skipped', noteMood, {
          title: other.title,
          artist: other.artist,
        });
      });
    }
    onSelectSong({
      provider: selection?.clipSource === 'spotify' ? 'spotify' : song.provider || 'curated',
      trackId: song.id,
      title: song.title,
      artist: song.artist,
      album: song.album,
      durationMs: selection?.durationMs ?? song.durationMs,
      previewUrl: selection?.previewUrl ?? song.previewUrl ?? null,
      artworkUrl: selection?.artworkUrl ?? song.artworkUrl ?? null,
      externalUrl:
        selection?.externalUrl ?? song.externalUrl ?? buildSpotifySearchUrl(song.title, song.artist),
      coverColor: song.coverColor,
      spotifyUri: selection?.spotifyUri ?? null,
      clipSource: selection?.clipSource ?? 'preview',
      relatableLyric: selection?.relatableLyric ?? null,
      lyricTimestampSec: selection?.lyricTimestampSec ?? null,
      clipStartSec: selection?.clipStartSec ?? null,
      clipEndSec: selection?.clipEndSec ?? null,
      clipStyle: selection?.clipStyle ?? 'card',
    });
    setLyricPickerSong(null);
    onClose();
  };

  const handleOpenLyricPicker = (song: CatalogSong) => {
    stopPreview();
    setLyricPickerSong(song);
  };

  const handleSelectLanguagePill = (lang: SongLanguage) => {
    setActiveLangFilter(lang);
    setSearchQuery('');
    setSearchResults(null);
    void api.setSongLanguageSetting(lang).catch(() => {});
    fetchSuggestions(false, lang);
  };

  const tabSongs = activeTab === 'trending' ? trendingSongs ?? [] : suggestedSongs;
  const displayedSongs = (searchResults !== null ? searchResults : tabSongs).filter(
    (s) => !hiddenSongIds[s.id]
  );
  const bodyLoading =
    searchResults === null && (activeTab === 'trending' ? isTrendingLoading : isLoading);
  const bodyError =
    searchResults === null && activeTab === 'trending' ? trendingError : hasError;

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

      {/* Desktop Slide-in Panel (~440px) / Mobile Bottom Sheet */}
      <div
        className="w-full sm:max-w-md h-auto max-h-[88vh] sm:max-h-full sm:h-full bg-[var(--c-card-pure)] rounded-t-[24px] sm:rounded-t-none sm:rounded-l-[24px] shadow-2xl border-t sm:border-t-0 sm:border-l border-[var(--c-border-strong)] flex flex-col justify-between self-end sm:self-auto animate-in slide-in-from-bottom sm:slide-in-from-right duration-250"
        role="dialog"
        aria-modal="true"
        aria-labelledby="song-panel-title"
        onClick={(e) => e.stopPropagation()}
      >
        {lyricPickerSong ? (
          <SongLyricPicker
            song={lyricPickerSong}
            diaryContent={noteContent}
            diaryThemes={noteThemes}
            mode="attach"
            onCancel={() => setLyricPickerSong(null)}
            onConfirm={(selection) => handlePick(lyricPickerSong, selection)}
          />
        ) : (
        <>
        {/* Panel Header */}
        <div className="p-5 pb-3 border-b border-[var(--c-border)] shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-[var(--c-primary-ink)]">
                <Sparkles className="w-4 h-4" />
                <span className="text-xs font-extrabold uppercase tracking-wider">
                  {activeTab === 'trending'
                    ? 'Popular In The Philippines'
                    : isPersonalized
                      ? 'Matched To Your Diary · Taste Secondary'
                      : 'Matched To Your Diary Entry'}
                </span>
              </div>
              <h3
                id="song-panel-title"
                className="text-lg font-extrabold text-[var(--c-tertiary)] mt-0.5"
              >
                {activeTab === 'trending' ? 'Trending this week' : 'Songs that fit this entry'}
              </h3>
            </div>
            <button
              type="button"
              onClick={handleDismiss}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--c-muted)] hover:bg-[var(--c-soft)] hover:text-[var(--c-tertiary)] transition-colors cursor-pointer"
              aria-label="Close song suggestions"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* One-line summary of what was understood */}
          {activeTab === 'forYou' && !isLoading && !isRefining && !hasError && summary && (
            <p className="text-xs text-[var(--c-muted)] mt-1.5 font-medium leading-relaxed">
              &ldquo;{summary}&rdquo;
            </p>
          )}
          {activeTab === 'forYou' && isRefining && (
            <p
              className="text-xs text-[var(--c-muted)] mt-1.5 font-medium inline-flex items-center gap-1.5"
              role="status"
            >
              <Loader2 className="w-3 h-3 animate-spin" />
              Finding the best fits for this entry…
            </p>
          )}

          {needsSpotifyReconnect && activeTab === 'forYou' && (
            <p className="text-[12px] text-[var(--c-muted)] mt-1.5 leading-snug">
              To let suggestions learn from what you play on Spotify, open Settings &amp; data, then disconnect and connect Spotify again.
            </p>
          )}

          {/* For you / Trending tabs */}
          <div
            role="tablist"
            aria-label="Song lists"
            className="grid grid-cols-2 gap-1 p-1 mt-3 rounded-[12px] bg-[var(--c-soft)] border border-[var(--c-border)]"
          >
            {(
              [
                { id: 'forYou', label: 'For you', icon: Sparkles },
                { id: 'trending', label: 'Trending in PH', icon: TrendingUp },
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => openTab(tab.id)}
                  className={`py-1.5 rounded-[9px] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] shadow-xs'
                      : 'text-[var(--c-muted)] hover:text-[var(--c-tertiary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Action Row: Teach AI Taste + Refresh Fresh Picks */}
          {activeTab === 'forYou' && (
          <>
          <div className="flex items-center gap-2 mt-3">
            <button
              type="button"
              onClick={() => setIsTasteModalOpen(true)}
              className="flex-1 px-3 py-1.5 rounded-[11px] bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)] border border-[var(--c-border-strong)] text-xs font-extrabold hover:bg-[var(--c-primary-btn)] hover:text-white transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Taste hint (secondary)</span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => fetchSuggestions(true)}
              className="px-3 py-1.5 rounded-[11px] bg-[var(--c-card)] text-[var(--c-tertiary)] border border-[var(--c-border-strong)] text-xs font-bold hover:bg-[var(--c-soft)] transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Get 6 fresh song picks"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Fresh picks</span>
            </button>
          </div>

          {/* 1-Tap Global & Multilingual Filter Pills (Spotify / Instagram wide discovery) */}
          <div className="flex items-center gap-1.5 overflow-x-auto pt-2.5 pb-0.5 no-scrollbar">
            {DRAWER_LANGUAGE_FILTERS.map((opt) => {
              const isActive =
                activeLangFilter === opt.value ||
                (opt.value === 'All' && activeLangFilter === 'Mixed');
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => handleSelectLanguagePill(opt.value)}
                  className={`px-2.5 py-1 rounded-full text-[12px] font-bold border shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[var(--c-primary-btn)] text-white border-[var(--c-primary-btn)] shadow-xs'
                      : 'bg-[var(--c-card)] text-[var(--c-muted)] border-[var(--c-border-strong)] hover:text-[var(--c-tertiary)] hover:bg-[var(--c-soft)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          </>
          )}

          {/* Live Search field at the top */}
          <div className="relative mt-2.5">
            <Search className="w-4 h-4 text-[var(--c-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search real songs by title or artist"
              placeholder="Search any song or artist (OPM, English, K-Pop, C-Pop, J-Pop)..."
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="chest-input w-full pl-9 pr-9 py-2 text-xs"
            />
            {isSearching && (
              <Loader2 className="w-3.5 h-3.5 text-[var(--c-primary-ink)] animate-spin absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            )}
          </div>
        </div>

        {/* Panel Body: Loading / Error / Empty / List */}
        <div className="p-5 overflow-y-auto flex-1 space-y-3">
          {bodyLoading ? (
            /* Loading Skeleton */
            <div className="space-y-3 py-2 animate-pulse">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-[16px] border border-[var(--c-border)] flex items-center gap-3 bg-[var(--c-card)]"
                >
                  <div className="w-12 h-12 rounded-[12px] bg-[var(--c-soft)] shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="w-3/4 h-3.5 bg-[var(--c-soft)] rounded" />
                    <div className="w-1/2 h-2.5 bg-[var(--c-soft)] rounded" />
                    <div className="w-4/5 h-2 bg-[var(--c-soft)]/70 rounded" />
                  </div>
                  <div className="w-9 h-9 rounded-full bg-[var(--c-soft)] shrink-0" />
                </div>
              ))}
            </div>
          ) : bodyError ? (
            /* Error State with Retry */
            <div className="py-12 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-[var(--c-alert-soft)] text-[var(--c-alert)] flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-[var(--c-tertiary)]">
                {api.GENERIC_USER_ERROR}
              </h4>
              <button
                type="button"
                onClick={() => {
                  if (activeTab === 'trending') {
                    openTab('trending');
                  } else {
                    fetchSuggestions(false);
                  }
                }}
                className="chest-button-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer mt-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : displayedSongs.length === 0 ? (
            /* Empty Search / All Hidden State */
            <div className="py-12 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)] flex items-center justify-center mx-auto">
                <Disc3 className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-[var(--c-tertiary)]">
                No matching songs left.
              </h4>
              <p className="text-xs text-[var(--c-muted)] max-w-xs mx-auto">
                Try another search, tap Fresh picks, or teach Chestlist your favorite artists.
              </p>
              <div className="flex items-center justify-center gap-2">
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => handleSearchChange('')}
                    className="chest-button-secondary px-3.5 py-1.5 text-xs font-bold cursor-pointer"
                  >
                    Clear search
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => fetchSuggestions(true)}
                    className="chest-button-primary px-3.5 py-1.5 text-xs font-bold cursor-pointer"
                  >
                    Load fresh picks
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* List of Real Song Rows */
            <div className="space-y-2.5">
              {displayedSongs.map((song) => {
                const isThisPlaying = playingSongId === song.id;
                const isLoved = Boolean(lovedSongIds[song.id]);
                const showArtwork = Boolean(song.artworkUrl) && !brokenArtworkIds[song.id];
                const externalHref =
                  song.externalUrl || buildSpotifySearchUrl(song.title, song.artist);

                return (
                  <div
                    key={song.id}
                    className={`p-3 rounded-[16px] bg-[var(--c-card)] border transition-all space-y-2 ${
                      isThisPlaying
                        ? 'border-[var(--c-primary-btn)] ring-1 ring-[var(--c-primary-btn)]/30 shadow-sm'
                        : 'border-[var(--c-border-strong)] hover:border-[var(--c-primary)]/60 hover:shadow-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2.5">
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
                            <h5 className="text-xs sm:text-sm font-extrabold text-[var(--c-tertiary)] truncate">
                              {song.title}
                            </h5>
                            <span className="text-[12px] font-bold px-1.5 py-0.2 rounded bg-[var(--c-soft)] text-[var(--c-muted)] border border-[var(--c-border)] shrink-0">
                              {song.language}
                            </span>
                          </div>
                          <p className="text-[12px] text-[var(--c-muted)] truncate font-semibold">
                            {song.artist} <span className="opacity-60">·</span> {song.album}
                          </p>
                          <p className="text-[12px] text-[var(--c-muted)]/95 line-clamp-2 italic mt-0.5 leading-snug">
                            {song.whyItFits}
                          </p>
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
                                ? 'bg-[var(--c-primary-btn)] text-white shadow-xs'
                                : 'bg-[var(--c-soft)] text-[var(--c-tertiary)] hover:bg-[var(--c-primary-soft)] hover:text-[var(--c-primary-ink)]'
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
                          className="w-11 h-11 rounded-full bg-[var(--c-primary-soft)] hover:bg-[var(--c-primary-btn)] text-[var(--c-primary-ink)] hover:text-white transition-all flex items-center justify-center shrink-0 cursor-pointer shadow-xs active:scale-95"
                          title="Attach to note"
                        >
                          <Plus className="w-5 h-5 stroke-[2.2]" />
                        </button>
                      </div>
                    </div>

                    {/* Mini Learning, Pick Part & External Open Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-[var(--c-border)]/70">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenLyricPicker(song)}
                          className="px-2.5 py-0.5 rounded-full text-[12px] font-extrabold bg-[var(--c-secondary-soft)] text-[var(--c-secondary-ink)] hover:bg-[var(--c-secondary)] hover:text-[var(--c-on-secondary)] border border-[var(--c-border)] inline-flex items-center gap-1 transition-colors cursor-pointer"
                          title="Slide and choose the exact audio clip part you want"
                        >
                          <SlidersHorizontal className="w-2.5 h-2.5" />
                          <span>Pick part</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleLoveSong(song)}
                          aria-pressed={isLoved}
                          className={`px-2 py-0.5 rounded-full text-[12px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                            isLoved
                              ? 'bg-[var(--c-primary-btn)] text-white'
                              : 'bg-[var(--c-card-pure)] text-[var(--c-muted)] hover:text-[var(--c-primary-ink)] border border-[var(--c-border)]'
                          }`}
                          title="More songs like this"
                        >
                          <Heart className={`w-2.5 h-2.5 ${isLoved ? 'fill-current' : ''}`} />
                          <span>{isLoved ? 'Loved' : 'More like this'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDislikeSong(song)}
                          className="px-2 py-0.5 rounded-full text-[12px] font-bold bg-[var(--c-card-pure)] text-[var(--c-muted)] hover:text-[var(--c-alert)] border border-[var(--c-border)] inline-flex items-center gap-1 transition-colors cursor-pointer"
                          title="Hide & avoid this vibe"
                        >
                          <ThumbsDown className="w-2.5 h-2.5" />
                          <span>Not my vibe</span>
                        </button>
                      </div>

                      <a
                        href={externalHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Open ${song.title} by ${song.artist} in music app`}
                        className="text-[12px] font-extrabold text-[var(--c-primary-ink)] hover:underline inline-flex items-center gap-0.5 shrink-0"
                      >
                        <span>Open full</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Panel Footer */}
        <div className="p-4 border-t border-[var(--c-border)] bg-[var(--c-card)] rounded-b-[24px] sm:rounded-b-none text-center shrink-0">
          <p className="text-[12px] font-medium text-[var(--c-muted)]">
            {activeTab === 'trending'
              ? 'Apple Music Top Songs, Philippines · Updated a few times a day.'
              : 'Songs match your diary entry first · Tap '}
            {activeTab === 'forYou' && (
              <>
                <strong>Pick part</strong> to slide &amp; preview your favorite clip.
              </>
            )}
          </p>
        </div>
        </>
        )}
      </div>

      {/* Inline Teach Chestlist AI Modal */}
      <AiTasteModal
        isOpen={isTasteModalOpen}
        onClose={() => setIsTasteModalOpen(false)}
        onSaved={() => {
          fetchSuggestions(false);
        }}
      />
    </div>
  );
};


