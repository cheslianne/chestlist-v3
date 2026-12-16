import React, { useState, useEffect } from 'react';
import {
  X,
  Sparkles,
  Music,
  Plus,
  Check,
  Heart,
  ThumbsDown,
  Trash2,
  Brain,
  Tags,
  Activity,
} from 'lucide-react';
import type { AiTasteProfile, SongFeedbackRecord } from '@chestlist/domain/types';
import {
  CURATED_ARTIST_SUGGESTIONS,
  CURATED_GENRE_SUGGESTIONS,
  DEFAULT_AI_TASTE_PROFILE,
  parsePastedFavorites,
} from '@chestlist/domain/songs';
import * as api from '../api';

interface AiTasteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (profile: AiTasteProfile) => void;
}

export const AiTasteModal: React.FC<AiTasteModalProps> = (props) => {
  if (!props.isOpen) return null;
  return <AiTasteModalContent {...props} />;
};

const AiTasteModalContent: React.FC<AiTasteModalProps> = ({ onClose, onSaved }) => {
  const [profile, setProfile] = useState<AiTasteProfile>({ ...DEFAULT_AI_TASTE_PROFILE });
  const [feedbackSummary, setFeedbackSummary] = useState<{
    liked: SongFeedbackRecord[];
    disliked: SongFeedbackRecord[];
  }>({ liked: [], disliked: [] });

  const [artistDraft, setArtistDraft] = useState('');
  const [genreDraft, setGenreDraft] = useState('');
  const [songsPasteDraft, setSongsPasteDraft] = useState('');
  const [avoidDraft, setAvoidDraft] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([api.getAiTasteProfile(), api.getSongFeedbackHistory()]).then(
      ([loadedProfile, history]) => {
        if (!active) return;
        setProfile(loadedProfile);
        setSongsPasteDraft(loadedProfile.favoriteSongs.join('\n'));
        const liked = history.filter((h) => h.action === 'liked' || h.action === 'picked');
        const disliked = history.filter((h) => h.action === 'disliked');
        setFeedbackSummary({ liked, disliked });
      }
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const toggleChip = (
    field: 'favoriteArtists' | 'favoriteGenres' | 'avoidVibes',
    value: string,
    max: number
  ) => {
    const clean = value.trim();
    if (!clean) return;
    setProfile((prev) => {
      const exists = prev[field].some((item) => item.toLowerCase() === clean.toLowerCase());
      if (exists) {
        return {
          ...prev,
          [field]: prev[field].filter((item) => item.toLowerCase() !== clean.toLowerCase()),
        };
      }
      if (prev[field].length >= max) return prev;
      return { ...prev, [field]: [...prev[field], clean] };
    });
  };

  const addCustomItems = (
    field: 'favoriteArtists' | 'favoriteGenres' | 'avoidVibes',
    raw: string,
    clear: () => void,
    max: number
  ) => {
    const parsed = parsePastedFavorites(raw, max);
    if (parsed.length === 0) return;
    setProfile((prev) => {
      const seen = new Set(prev[field].map((i) => i.toLowerCase()));
      const merged = [...prev[field]];
      for (const item of parsed) {
        if (!seen.has(item.toLowerCase()) && merged.length < max) {
          seen.add(item.toLowerCase());
          merged.push(item);
        }
      }
      return { ...prev, [field]: merged };
    });
    clear();
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const nextProfile: AiTasteProfile = {
        ...profile,
        favoriteSongs: parsePastedFavorites(songsPasteDraft, 40),
        updatedAt: Date.now(),
      };
      const saved = await api.saveAiTasteProfile(nextProfile);
      setProfile(saved);
      setSavedBanner(true);
      onSaved?.(saved);
      window.setTimeout(() => {
        onClose();
      }, 350);
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearSongHistory = async () => {
    await api.clearSongFeedbackHistory();
    setFeedbackSummary({ liked: [], disliked: [] });
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-taste-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] bg-[var(--c-card-pure)] rounded-[24px] border border-[var(--c-border-strong)] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--c-border)] flex items-start justify-between gap-3 shrink-0 bg-[var(--c-card)]">
          <div>
            <div className="flex items-center gap-1.5 text-[var(--c-primary-ink)]">
              <Brain className="w-4 h-4" />
              <span className="text-[12px] font-extrabold uppercase tracking-wider">
                Personal AI Memory
              </span>
            </div>
            <h2
              id="ai-taste-modal-title"
              className="text-lg sm:text-xl font-extrabold text-[var(--c-tertiary)] mt-0.5"
            >
              Teach Chestlist AI Your Taste
            </h2>
            <p className="text-xs font-medium text-[var(--c-muted)] mt-0.5">
              Feed your favorite artists, songs, and vibe so Diary song picks and AI suggestions feel made for you.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Teach Chestlist AI"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--c-muted)] hover:bg-[var(--c-soft)] hover:text-[var(--c-tertiary)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {/* 1. Favorite Artists */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-extrabold uppercase tracking-wider text-[var(--c-tertiary)] flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5 text-[var(--c-primary-ink)]" />
                <span>Favorite Artists ({profile.favoriteArtists.length})</span>
              </label>
              <span className="text-[12px] font-semibold text-[var(--c-muted)]">
                Tap to pick or type your own
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CURATED_ARTIST_SUGGESTIONS.map((artist) => {
                const selected = profile.favoriteArtists.some(
                  (a) => a.toLowerCase() === artist.toLowerCase()
                );
                return (
                  <button
                    key={artist}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleChip('favoriteArtists', artist, 30)}
                    className={`px-2.5 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                      selected
                        ? 'bg-[var(--c-primary-btn)] text-white border-[var(--c-primary-btn)] shadow-xs'
                        : 'bg-[var(--c-card)] text-[var(--c-tertiary)] border-[var(--c-border-strong)] hover:bg-[var(--c-soft)]'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3" strokeWidth={3} />}
                    <span>{artist}</span>
                  </button>
                );
              })}

              {/* Custom artists added by user */}
              {profile.favoriteArtists
                .filter(
                  (a) =>
                    !CURATED_ARTIST_SUGGESTIONS.some((c) => c.toLowerCase() === a.toLowerCase())
                )
                .map((custom) => (
                  <button
                    key={custom}
                    type="button"
                    onClick={() => toggleChip('favoriteArtists', custom, 30)}
                    className="px-2.5 py-1.5 rounded-full text-xs font-bold bg-[var(--c-secondary)] text-[var(--c-on-secondary)] border border-[var(--c-secondary)] inline-flex items-center gap-1 cursor-pointer"
                    title="Remove artist"
                  >
                    <span>{custom}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={artistDraft}
                onChange={(e) => setArtistDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomItems('favoriteArtists', artistDraft, () => setArtistDraft(''), 30);
                  }
                }}
                placeholder="Add any artist (e.g., Earl Agustin, IV of Spades, NewJeans, Coldplay)..."
                className="chest-input flex-1 px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  addCustomItems('favoriteArtists', artistDraft, () => setArtistDraft(''), 30)
                }
                className="px-3.5 py-2 rounded-[12px] bg-[var(--c-primary-soft)] text-[var(--c-primary-ink)] border border-[var(--c-border-strong)] text-xs font-extrabold hover:bg-[var(--c-primary-btn)] hover:text-white transition-colors cursor-pointer inline-flex items-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </section>

          {/* 2. Favorite Genres & Vibes */}
          <section className="space-y-2.5">
            <label className="text-xs font-extrabold uppercase tracking-wider text-[var(--c-tertiary)] block">
              Favorite Genres &amp; Vibes ({profile.favoriteGenres.length})
            </label>
            <div className="flex flex-wrap gap-1.5">
              {CURATED_GENRE_SUGGESTIONS.map((genre) => {
                const selected = profile.favoriteGenres.some(
                  (g) => g.toLowerCase() === genre.toLowerCase()
                );
                return (
                  <button
                    key={genre}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleChip('favoriteGenres', genre, 20)}
                    className={`px-2.5 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                      selected
                        ? 'bg-[var(--c-secondary)] text-[var(--c-on-secondary)] border-[var(--c-secondary)] shadow-xs'
                        : 'bg-[var(--c-card)] text-[var(--c-tertiary)] border-[var(--c-border-strong)] hover:bg-[var(--c-soft)]'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3" strokeWidth={3} />}
                    <span>{genre}</span>
                  </button>
                );
              })}

              {profile.favoriteGenres
                .filter(
                  (g) =>
                    !CURATED_GENRE_SUGGESTIONS.some((c) => c.toLowerCase() === g.toLowerCase())
                )
                .map((custom) => (
                  <button
                    key={custom}
                    type="button"
                    onClick={() => toggleChip('favoriteGenres', custom, 20)}
                    className="px-2.5 py-1.5 rounded-full text-xs font-bold bg-[var(--c-secondary)] text-[var(--c-on-secondary)] border border-[var(--c-secondary)] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{custom}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={genreDraft}
                onChange={(e) => setGenreDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomItems('favoriteGenres', genreDraft, () => setGenreDraft(''), 20);
                  }
                }}
                placeholder="Add another vibe (e.g., Shoegaze, J-Pop, Cozy Jazz, Worship)..."
                className="chest-input flex-1 px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  addCustomItems('favoriteGenres', genreDraft, () => setGenreDraft(''), 20)
                }
                className="px-3.5 py-2 rounded-[12px] bg-[var(--c-soft)] text-[var(--c-tertiary)] border border-[var(--c-border-strong)] text-xs font-extrabold hover:bg-[var(--c-primary-soft)] transition-colors cursor-pointer inline-flex items-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </section>

          {/* 3. Paste Favorite Songs / Playlist Tracks */}
          <section className="space-y-1.5">
            <label
              htmlFor="ai-taste-songs"
              className="text-xs font-extrabold uppercase tracking-wider text-[var(--c-tertiary)] block"
            >
              Paste Songs You Love (Spotify / Instagram Notes / On Repeat)
            </label>
            <p className="text-[12px] font-medium text-[var(--c-muted)]">
              Paste one song per line or separated by commas — Chestlist uses these as your exact taste anchor.
            </p>
            <textarea
              id="ai-taste-songs"
              rows={3}
              value={songsPasteDraft}
              onChange={(e) => setSongsPasteDraft(e.target.value)}
              placeholder={`Tingin - Cup of Joe & Janine\nGlue Song - beabadoobee\nPalagi - TJ Monterde\nseasons - wave to earth`}
              className="chest-input w-full px-3 py-2.5 text-xs leading-relaxed resize-y"
            />
          </section>

          {/* 4. Vibes or Artists to Avoid */}
          <section className="space-y-2">
            <label className="text-xs font-extrabold uppercase tracking-wider text-[var(--c-tertiary)] block">
              Vibes or Artists to Avoid (Optional)
            </label>
            {profile.avoidVibes.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {profile.avoidVibes.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleChip('avoidVibes', item, 20)}
                    className="px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--c-alert-soft)] text-[var(--c-alert)] border border-[var(--c-alert)]/30 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{item}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                value={avoidDraft}
                onChange={(e) => setAvoidDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomItems('avoidVibes', avoidDraft, () => setAvoidDraft(''), 20);
                  }
                }}
                placeholder="e.g., breakup songs when I just miss someone, heavy metal, EDM..."
                className="chest-input flex-1 px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  addCustomItems('avoidVibes', avoidDraft, () => setAvoidDraft(''), 20)
                }
                className="px-3.5 py-2 rounded-[12px] bg-[var(--c-soft)] text-[var(--c-tertiary)] border border-[var(--c-border-strong)] text-xs font-extrabold hover:bg-[var(--c-alert-soft)] hover:text-[var(--c-alert)] transition-colors cursor-pointer inline-flex items-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </section>

          {/* 5. Personal Context for Chestlist AI */}
          <section className="space-y-1.5">
            <label
              htmlFor="ai-personal-context"
              className="text-xs font-extrabold uppercase tracking-wider text-[var(--c-tertiary)] flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--c-secondary-ink)]" />
              <span>About You (Helps Diary Reader &amp; Day Coach Adapt)</span>
            </label>
            <textarea
              id="ai-personal-context"
              rows={2}
              maxLength={500}
              value={profile.personalContext}
              onChange={(e) =>
                setProfile((prev) => ({ ...prev, personalContext: e.target.value }))
              }
              placeholder="e.g., College student in Manila. When I write Taglish entries about people I care about, keep the tone warm and gentle."
              className="chest-input w-full px-3 py-2 text-xs leading-relaxed resize-y"
            />
          </section>

          {/* 6. Learned From Your Taps + How Chestlist Learns Automatically */}
          <section className="p-4 rounded-[18px] bg-[var(--c-card)] border border-[var(--c-border-strong)] space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-3 text-xs font-bold text-[var(--c-tertiary)]">
                <span className="inline-flex items-center gap-1 text-[var(--c-primary-ink)]">
                  <Heart className="w-3.5 h-3.5 fill-current" />
                  {feedbackSummary.liked.length} loved/picked
                </span>
                <span className="inline-flex items-center gap-1 text-[var(--c-muted)]">
                  <ThumbsDown className="w-3.5 h-3.5" />
                  {feedbackSummary.disliked.length} avoided
                </span>
              </div>
              {(feedbackSummary.liked.length > 0 || feedbackSummary.disliked.length > 0) && (
                <button
                  type="button"
                  onClick={() => void handleClearSongHistory()}
                  className="text-[12px] font-bold text-[var(--c-alert)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Reset song history</span>
                </button>
              )}
            </div>

            <div className="pt-2 border-t border-[var(--c-border)] space-y-1.5 text-[12px] font-medium text-[var(--c-muted)]">
              <p className="font-extrabold text-[var(--c-tertiary)]">
                How Chestlist learns from you automatically:
              </p>
              <p className="flex items-start gap-1.5">
                <Music className="w-3.5 h-3.5 text-[var(--c-primary-ink)] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[var(--c-tertiary)]">Diary Songs:</strong> Learns from this taste profile plus every song you attach, ❤️ love, or 👎 mark as not your vibe.
                </span>
              </p>
              <p className="flex items-start gap-1.5">
                <Tags className="w-3.5 h-3.5 text-[var(--c-secondary-ink)] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[var(--c-tertiary)]">Budget Categorizer:</strong> Automatically saves a merchant rule every time you choose or edit a category for an expense.
                </span>
              </p>
              <p className="flex items-start gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[var(--c-primary-ink)] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[var(--c-tertiary)]">Energy &amp; Cycle Coach:</strong> Learns your personal rhythm from your daily sleep, energy, cycle, and habit logs over 14–60 days.
                </span>
              </p>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[var(--c-border)] bg-[var(--c-card)] flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs font-bold text-[var(--c-secondary-ink)]">
            {savedBanner ? 'Saved! Your AI will use this right away.' : 'Stored privately in your account.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] text-xs font-bold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleSave()}
              className="chest-button-primary px-5 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving…' : 'Save & Teach AI'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
