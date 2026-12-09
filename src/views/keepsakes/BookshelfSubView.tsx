import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  Heart,
  ImagePlus,
  Loader2,
  Palette,
  Quote,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { StitchButton, StitchCard, StitchMedallion } from '../../components/ui';
import {
  BOOK_SPINE_COLORS,
  BOOK_SPINE_PATTERNS,
  buildBookshelfCalendarGrid,
  computeShelfYearStats,
  MAX_BOOK_QUOTE_LENGTH,
  MAX_BOOK_TITLE_LENGTH,
  MAX_MEMORY_CAPTION_LENGTH,
  MAX_PHOTOS_PER_DAY,
  MEMORY_FRAME_STYLES,
  MEMORY_STICKERS,
  MONTH_FULL_NAMES,
  MONTH_SHORT_NAMES,
} from '../../domain/bookshelf';
import { getManilaDateString } from '../../domain/dates';
import { compressMemoryPhotoFile } from '../../lib/photoCompress';
import {
  deleteMemoryDay,
  deleteMemoryPhoto,
  fetchBookshelfYear,
  fetchMonthlyBook,
  saveMemoryDay,
  saveMonthlyBook,
  uploadMemoryPhoto,
  type BookshelfYearPayload,
} from '../../services/bookshelf';
import type {
  BookSpinePattern,
  MemoryDayRecord,
  MemoryFrameStyle,
  MemoryPhotoRecord,
  MonthlyBookDetailPayload,
} from '../../types';
import { cn } from '../../lib/cn';

interface BookshelfSubViewProps {
  showToast?: (message: string) => void;
}

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function getStickerGlyph(key: string): string {
  return MEMORY_STICKERS.find((s) => s.key === key)?.glyph ?? '';
}

function getSpinePatternStyle(pattern: BookSpinePattern): React.CSSProperties {
  switch (pattern) {
    case 'stripes':
      return {
        backgroundImage:
          'repeating-linear-gradient(0deg, rgba(255,255,255,0.16) 0px, rgba(255,255,255,0.16) 3px, transparent 3px, transparent 16px)',
      };
    case 'dots':
      return {
        backgroundImage:
          'radial-gradient(rgba(255,255,255,0.22) 1.5px, transparent 1.5px)',
        backgroundSize: '12px 12px',
      };
    case 'ribbon':
      return {
        backgroundImage:
          'linear-gradient(90deg, transparent 0%, transparent 76%, rgba(255,248,242,0.28) 76%, rgba(255,248,242,0.28) 88%, transparent 88%)',
      };
    case 'linen':
    default:
      return {
        backgroundImage:
          'linear-gradient(135deg, rgba(255,255,255,0.10) 0%, rgba(0,0,0,0.08) 100%)',
      };
  }
}

/**
 * Renders a memory photo card in its user-selected tactile frame style (ADR-017).
 */
const FramedMemoryPhoto: React.FC<{
  photo: MemoryPhotoRecord;
  frameStyle: MemoryFrameStyle;
  accentColor: string;
  caption?: string;
  dateLabel?: string;
  stickerGlyph?: string;
  onClick: () => void;
}> = ({ photo, frameStyle, accentColor, caption, dateLabel, stickerGlyph, onClick }) => {
  if (frameStyle === 'instant_print') {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group w-full text-left rounded-[12px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] p-2.5 pb-4 shadow-[0_6px_18px_-8px_var(--c-shadow)] hover:-translate-y-0.5 transition-transform cursor-pointer"
      >
        <div className="aspect-[4/3] w-full overflow-hidden rounded-[6px] bg-[var(--c-soft)]">
          <img
            src={photo.imageUrl}
            alt={caption || `Memory from ${dateLabel || 'bookshelf'}`}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
        </div>
        {(dateLabel || caption) && (
          <div className="mt-2.5 px-1 space-y-0.5">
            {dateLabel && (
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--c-muted)] flex items-center justify-between">
                <span>{dateLabel}</span>
                {stickerGlyph && <span>{stickerGlyph}</span>}
              </p>
            )}
            {caption && (
              <p className="text-xs font-bold text-[var(--c-tertiary)] line-clamp-2 leading-snug">
                {caption}
              </p>
            )}
          </div>
        )}
      </button>
    );
  }

  if (frameStyle === 'postage_stamp') {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group w-full text-left rounded-[14px] bg-[var(--c-card-pure)] p-2.5 border-2 border-dashed shadow-[0_4px_14px_-6px_var(--c-shadow)] hover:-translate-y-0.5 transition-transform cursor-pointer"
        style={{ borderColor: accentColor }}
      >
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[8px] bg-[var(--c-soft)] border border-[var(--c-border)]">
          <img
            src={photo.imageUrl}
            alt={caption || `Stamp memory from ${dateLabel || 'bookshelf'}`}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
          {dateLabel && (
            <span
              className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[9px] font-extrabold text-white shadow-sm"
              style={{ backgroundColor: accentColor }}
            >
              {stickerGlyph ? `${stickerGlyph} ` : ''}
              {dateLabel}
            </span>
          )}
        </div>
        {caption && (
          <p className="mt-2 px-1 text-xs font-bold text-[var(--c-tertiary)] line-clamp-2 leading-snug">
            {caption}
          </p>
        )}
      </button>
    );
  }

  // clean_minimal
  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full text-left rounded-[18px] overflow-hidden bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] hover:-translate-y-0.5 transition-transform cursor-pointer"
    >
      <div className="aspect-[4/3] w-full overflow-hidden bg-[var(--c-soft)]">
        <img
          src={photo.imageUrl}
          alt={caption || `Memory from ${dateLabel || 'bookshelf'}`}
          loading="lazy"
          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
        />
      </div>
      {(dateLabel || caption) && (
        <div className="px-3 py-2.5 space-y-0.5">
          {dateLabel && (
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--c-muted)] flex items-center justify-between">
              <span>{dateLabel}</span>
              {stickerGlyph && <span>{stickerGlyph}</span>}
            </p>
          )}
          {caption && (
            <p className="text-xs font-bold text-[var(--c-tertiary)] line-clamp-2 leading-snug">
              {caption}
            </p>
          )}
        </div>
      )}
    </button>
  );
};

/**
 * Unlocked Monthly Photo Bookshelf & Calendar (Phase E — ADR-017, R-47).
 * - Always unlocked inside Keepsakes (no Diary PIN friction)
 * - Shelf of Years with customizable monthly book spines & favorite quotes
 * - Photo Calendar where tapping any date stores up to 5 EXIF-stripped WebP photos
 * - Compiled Flip-Through Monthly Photo Book with Instant Print, Postage Stamp & Clean Minimal frames
 */
export const BookshelfSubView: React.FC<BookshelfSubViewProps> = ({ showToast }) => {
  const todayStr = getManilaDateString();
  const initialYear = Number(todayStr.slice(0, 4));
  const initialMonth = Number(todayStr.slice(5, 7));

  const [shelfYear, setShelfYear] = useState<number>(initialYear);
  const [shelfData, setShelfData] = useState<BookshelfYearPayload | null>(null);

  // Active Monthly Book (opened directly to current month so it's 1-tap useful, or toggle Shelf)
  const [openMonth, setOpenMonth] = useState<number>(initialMonth);
  const [bookDetail, setBookDetail] = useState<MonthlyBookDetailPayload | null>(null);
  const [bookViewMode, setBookViewMode] = useState<'calendar' | 'flipbook'>('calendar');
  const [favoritesOnly, setFavoritesOnly] = useState<boolean>(false);

  const loadingShelf = !shelfData || shelfData.year !== shelfYear;
  const loadingBook =
    !bookDetail || bookDetail.book.year !== shelfYear || bookDetail.book.month !== openMonth;

  // Book Spine & Quote Customizer
  const [customizeOpen, setCustomizeOpen] = useState<boolean>(false);
  const [bookTitleDraft, setBookTitleDraft] = useState<string>('');
  const [bookSpineColorDraft, setBookSpineColorDraft] = useState<string>('#B85D43');
  const [bookSpinePatternDraft, setBookSpinePatternDraft] = useState<BookSpinePattern>('linen');
  const [bookQuoteDraft, setBookQuoteDraft] = useState<string>('');
  const [savingBook, setSavingBook] = useState<boolean>(false);

  // Selected Day Memory Editor
  const [selectedDayDate, setSelectedDayDate] = useState<string>(todayStr);
  const [dayCaption, setDayCaption] = useState<string>('');
  const [dayFrameStyle, setDayFrameStyle] = useState<MemoryFrameStyle>('instant_print');
  const [dayAccentColor, setDayAccentColor] = useState<string>('#B85D43');
  const [dayStickerKey, setDayStickerKey] = useState<string>('');
  const [dayIsFavorite, setDayIsFavorite] = useState<boolean>(false);
  const [savingDay, setSavingDay] = useState<boolean>(false);
  const [deletingDay, setDeletingDay] = useState<boolean>(false);
  const [confirmDeleteDay, setConfirmDeleteDay] = useState<boolean>(false);
  const [uploadingPhoto, setUploadingPhoto] = useState<boolean>(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Full-size Lightbox viewer
  const [lightboxState, setLightboxState] = useState<{
    photos: MemoryPhotoRecord[];
    index: number;
    caption: string;
    date: string;
  } | null>(null);

  const loadShelf = useCallback(async (year: number) => {
    try {
      const payload = await fetchBookshelfYear(year);
      setShelfData(payload);
    } catch {
      showToast?.('Could not load your bookshelf right now.');
    }
  }, [showToast]);

  const loadBook = useCallback(async (year: number, month: number) => {
    try {
      const detail = await fetchMonthlyBook(year, month);
      setBookDetail(detail);
    } catch {
      showToast?.('Could not open this monthly book.');
    }
  }, [showToast]);

  useEffect(() => {
    let cancelled = false;
    fetchBookshelfYear(shelfYear)
      .then((payload) => {
        if (!cancelled) setShelfData(payload);
      })
      .catch(() => {
        if (!cancelled) showToast?.('Could not load your bookshelf right now.');
      });
    return () => {
      cancelled = true;
    };
  }, [shelfYear, showToast]);

  useEffect(() => {
    let cancelled = false;
    fetchMonthlyBook(shelfYear, openMonth)
      .then((detail) => {
        if (!cancelled) setBookDetail(detail);
      })
      .catch(() => {
        if (!cancelled) showToast?.('Could not open this monthly book.');
      });
    return () => {
      cancelled = true;
    };
  }, [shelfYear, openMonth, showToast]);

  // Sync book customizer drafts using render-time revision key (React 19 ESLint clean)
  const bookSyncKey = bookDetail
    ? `${bookDetail.book.id}:${bookDetail.book.updatedAt}`
    : '';
  const [lastBookSyncKey, setLastBookSyncKey] = useState<string>('');
  if (bookDetail && bookSyncKey !== lastBookSyncKey) {
    setLastBookSyncKey(bookSyncKey);
    setBookTitleDraft(bookDetail.book.title);
    setBookSpineColorDraft(bookDetail.book.spineColor);
    setBookSpinePatternDraft(bookDetail.book.spinePattern);
    setBookQuoteDraft(bookDetail.book.favoriteQuote);
  }

  // Ensure selectedDayDate belongs to currently open year & month
  const expectedPrefix = `${shelfYear}-${String(openMonth).padStart(2, '0')}-`;
  const effectiveSelectedDate = selectedDayDate.startsWith(expectedPrefix)
    ? selectedDayDate
    : `${expectedPrefix}01`;

  const selectedDayRecord: MemoryDayRecord | null = useMemo(() => {
    return (bookDetail?.days ?? []).find((d) => d.memoryDate === effectiveSelectedDate) ?? null;
  }, [bookDetail, effectiveSelectedDate]);

  // Sync day editor fields via render-time revision key
  const daySyncKey = `${effectiveSelectedDate}:${selectedDayRecord?.updatedAt ?? 'empty'}:${bookDetail?.book.spineColor ?? ''}`;
  const [lastDaySyncKey, setLastDaySyncKey] = useState<string>('');
  if (daySyncKey !== lastDaySyncKey) {
    setLastDaySyncKey(daySyncKey);
    setDayCaption(selectedDayRecord?.caption ?? '');
    setDayFrameStyle(selectedDayRecord?.frameStyle ?? 'instant_print');
    setDayAccentColor(selectedDayRecord?.accentColor ?? bookDetail?.book.spineColor ?? '#B85D43');
    setDayStickerKey(selectedDayRecord?.stickerKey ?? '');
    setDayIsFavorite(selectedDayRecord?.isFavorite ?? false);
  }

  // Close lightbox on Escape / arrows
  useEffect(() => {
    if (!lightboxState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxState(null);
      if (e.key === 'ArrowRight') {
        setLightboxState((prev) =>
          prev ? { ...prev, index: (prev.index + 1) % prev.photos.length } : null
        );
      }
      if (e.key === 'ArrowLeft') {
        setLightboxState((prev) =>
          prev
            ? { ...prev, index: (prev.index - 1 + prev.photos.length) % prev.photos.length }
            : null
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxState]);

  const yearStats = useMemo(
    () => computeShelfYearStats(shelfData?.books ?? []),
    [shelfData]
  );

  const calendarCells = useMemo(
    () => buildBookshelfCalendarGrid(shelfYear, openMonth, bookDetail?.days ?? []),
    [shelfYear, openMonth, bookDetail]
  );

  const flipbookDays = useMemo(() => {
    const withContent = (bookDetail?.days ?? []).filter(
      (d) => d.photos.length > 0 || d.caption.trim().length > 0
    );
    return favoritesOnly ? withContent.filter((d) => d.isFavorite) : withContent;
  }, [bookDetail, favoritesOnly]);

  const handleSaveBookMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBook(true);
    try {
      await saveMonthlyBook(shelfYear, openMonth, {
        title: bookTitleDraft.trim(),
        spineColor: bookSpineColorDraft,
        spinePattern: bookSpinePatternDraft,
        favoriteQuote: bookQuoteDraft.trim(),
      });
      await Promise.all([loadBook(shelfYear, openMonth), loadShelf(shelfYear)]);
      setCustomizeOpen(false);
      showToast?.('Monthly book spine & quote updated.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not update book details.');
    } finally {
      setSavingBook(false);
    }
  };

  const handleSaveDay = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDay(true);
    try {
      await saveMemoryDay(effectiveSelectedDate, {
        caption: dayCaption,
        frameStyle: dayFrameStyle,
        accentColor: dayAccentColor,
        stickerKey: dayStickerKey,
        isFavorite: dayIsFavorite,
      });
      await Promise.all([loadBook(shelfYear, openMonth), loadShelf(shelfYear)]);
      showToast?.(`Memory saved for ${effectiveSelectedDate}.`);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not save day memory.');
    } finally {
      setSavingDay(false);
    }
  };

  const handleToggleDayFavoriteQuick = async () => {
    const nextFav = !dayIsFavorite;
    setDayIsFavorite(nextFav);
    try {
      await saveMemoryDay(effectiveSelectedDate, {
        caption: dayCaption,
        frameStyle: dayFrameStyle,
        accentColor: dayAccentColor,
        stickerKey: dayStickerKey,
        isFavorite: nextFav,
      });
      await Promise.all([loadBook(shelfYear, openMonth), loadShelf(shelfYear)]);
    } catch {
      setDayIsFavorite(!nextFav);
    }
  };

  const handlePhotoFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const currentCount = selectedDayRecord?.photos.length ?? 0;
    const remainingSlots = Math.max(0, MAX_PHOTOS_PER_DAY - currentCount);
    if (remainingSlots === 0) {
      showToast?.(`This day already has ${MAX_PHOTOS_PER_DAY} photos (daily max).`);
      return;
    }

    const batch = files.slice(0, remainingSlots);
    setUploadingPhoto(true);
    let addedCount = 0;

    try {
      // Save day style/caption first if edited so photos inherit user's chosen frame right away
      await saveMemoryDay(effectiveSelectedDate, {
        caption: dayCaption,
        frameStyle: dayFrameStyle,
        accentColor: dayAccentColor,
        stickerKey: dayStickerKey,
        isFavorite: dayIsFavorite,
      });

      for (const file of batch) {
        const compressed = await compressMemoryPhotoFile(file);
        await uploadMemoryPhoto(effectiveSelectedDate, compressed);
        addedCount += 1;
      }

      await Promise.all([loadBook(shelfYear, openMonth), loadShelf(shelfYear)]);
      showToast?.(
        addedCount === 1
          ? 'Photo compressed (EXIF stripped) and tucked into your book!'
          : `${addedCount} photos compressed (EXIF stripped) and tucked into your book!`
      );
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not upload photo right now.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    try {
      await deleteMemoryPhoto(photoId);
      await Promise.all([loadBook(shelfYear, openMonth), loadShelf(shelfYear)]);
      setLightboxState(null);
      showToast?.('Photo removed from this day.');
    } catch {
      showToast?.('Could not delete photo right now.');
    }
  };

  const handleDeleteDay = async () => {
    setDeletingDay(true);
    try {
      await deleteMemoryDay(effectiveSelectedDate);
      setConfirmDeleteDay(false);
      setDayCaption('');
      setDayStickerKey('');
      setDayIsFavorite(false);
      setLightboxState(null);
      await Promise.all([loadBook(shelfYear, openMonth), loadShelf(shelfYear)]);
      showToast?.(`Memory for ${effectiveSelectedDate} deleted.`);
    } catch {
      showToast?.('Could not delete this day memory right now.');
    } finally {
      setDeletingDay(false);
    }
  };

  const currentDayPhotos = selectedDayRecord?.photos ?? [];

  return (
    <div className="space-y-6">
      {/* SECTION 1: SHELF OF YEARS (Collectible Monthly Book Spines) */}
      <StitchCard className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <StitchMedallion tone="secondary" size="md">
              <BookOpen className="w-5 h-5" />
            </StitchMedallion>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold text-[var(--c-tertiary)]">
                  Shelf of {shelfYear}
                </h2>
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--c-secondary-soft)] text-[var(--c-secondary)]">
                  Unlocked · Private
                </span>
              </div>
              <p className="text-xs font-semibold text-[var(--c-muted)]">
                Pick any month to open its calendar &amp; photo dump book — up to 5 EXIF-stripped photos per day.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShelfYear((y) => y - 1)}
              aria-label="Previous year"
              className="w-9 h-9 rounded-[11px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] flex items-center justify-center text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 py-1.5 rounded-[11px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] text-xs font-extrabold tabular-numbers text-[var(--c-tertiary)]">
              {shelfYear}
            </span>
            <button
              type="button"
              onClick={() => setShelfYear((y) => y + 1)}
              aria-label="Next year"
              className="w-9 h-9 rounded-[11px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] flex items-center justify-center text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Year Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { label: 'Active Books', value: `${yearStats.activeBooksCount}/12` },
            { label: 'Days Captured', value: String(yearStats.totalDaysCount) },
            { label: 'Total Photos', value: String(yearStats.totalPhotosCount) },
            { label: 'Starred Days', value: String(yearStats.favoriteDaysCount) },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-[14px] bg-[var(--c-card-pure)] border border-[var(--c-border)] px-3.5 py-2.5"
            >
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--c-muted)]">
                {stat.label}
              </p>
              <p className="text-lg font-extrabold tabular-numbers text-[var(--c-tertiary)]">
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        {/* Tactile Bookshelf Rail */}
        <div className="rounded-[20px] bg-[var(--c-soft)] border border-[var(--c-border-strong)] p-4 pb-3">
          {loadingShelf && !shelfData ? (
            <div className="flex items-center justify-center py-10 text-xs font-bold text-[var(--c-muted)] gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Arranging your bookshelf...</span>
            </div>
          ) : (
            <div className="flex items-end gap-2.5 overflow-x-auto pb-3 border-b-4 border-[var(--c-border-strong)]">
              {(shelfData?.books ?? []).map((book) => {
                const isSelected = book.month === openMonth;
                const hasContent = book.photoCount > 0 || book.dayCount > 0 || book.hasCustomMeta;
                const spineHeight = hasContent ? 156 : 124;

                return (
                  <motion.button
                    key={book.month}
                    type="button"
                    whileHover={{ y: -6 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      setOpenMonth(book.month);
                      setCustomizeOpen(false);
                    }}
                    aria-pressed={isSelected}
                    className={cn(
                      'relative shrink-0 w-[86px] sm:w-[96px] rounded-t-[13px] rounded-b-[4px] p-2.5 text-left flex flex-col justify-between transition-shadow cursor-pointer overflow-hidden',
                      isSelected
                        ? 'ring-2 ring-offset-2 ring-[var(--c-tertiary)] ring-offset-[var(--c-soft)] shadow-lg'
                        : 'shadow-sm opacity-90 hover:opacity-100'
                    )}
                    style={{
                      height: `${spineHeight}px`,
                      backgroundColor: hasContent ? book.spineColor : 'var(--c-card-pure)',
                      color: hasContent ? '#FFFFFF' : 'var(--c-tertiary)',
                      border: hasContent ? 'none' : '1.5px dashed var(--c-border-strong)',
                      ...(hasContent ? getSpinePatternStyle(book.spinePattern) : {}),
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-extrabold uppercase tracking-widest opacity-90">
                        {MONTH_SHORT_NAMES[book.month - 1]}
                      </span>
                      {book.favoriteCount > 0 && (
                        <Star className="w-3 h-3 fill-current shrink-0" />
                      )}
                    </div>

                    <div className="space-y-1">
                      <p className="text-[11px] font-extrabold leading-tight line-clamp-2">
                        {hasContent ? book.title : 'Start book'}
                      </p>
                      <p className="text-[10px] font-bold opacity-85 tabular-numbers flex items-center gap-1">
                        <Camera className="w-3 h-3 shrink-0" />
                        <span>{book.photoCount}</span>
                      </p>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          )}

          <p className="text-[11px] font-semibold text-[var(--c-muted)] mt-2.5 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--c-secondary)] shrink-0" />
            <span>
              All photos are auto-compressed to WebP on your device with GPS EXIF stripped before upload.
            </span>
          </p>
        </div>
      </StitchCard>

      {/* SECTION 2: OPEN MONTHLY BOOK (Calendar View + Flip-Through Photo Book) */}
      <StitchCard className="space-y-5">
        {/* Book Header + View Switch */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[var(--c-border)]">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/15"
                style={{ backgroundColor: bookDetail?.book.spineColor || '#B85D43' }}
              />
              <h2 className="text-xl font-extrabold text-[var(--c-tertiary)] truncate">
                {bookDetail?.book.title || `${MONTH_FULL_NAMES[openMonth - 1]} ${shelfYear}`}
              </h2>
              <span className="text-xs font-bold text-[var(--c-muted)] tabular-numbers">
                ({(bookDetail?.days ?? []).reduce((acc, d) => acc + d.photos.length, 0)} photos)
              </span>
            </div>
            {bookDetail?.book.favoriteQuote && (
              <p className="text-xs font-semibold italic text-[var(--c-muted)] flex items-center gap-1.5">
                <Quote className="w-3.5 h-3.5 text-[var(--c-primary)] shrink-0" />
                <span>“{bookDetail.book.favoriteQuote}”</span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-[12px] bg-[var(--c-soft)] p-1 border border-[var(--c-border)]">
              <button
                type="button"
                onClick={() => setBookViewMode('calendar')}
                className={cn(
                  'px-3 py-1.5 rounded-[9px] text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors',
                  bookViewMode === 'calendar'
                    ? 'bg-[var(--c-primary-btn)] text-white'
                    : 'text-[var(--c-muted)] hover:text-[var(--c-tertiary)]'
                )}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Photo Calendar</span>
              </button>
              <button
                type="button"
                onClick={() => setBookViewMode('flipbook')}
                className={cn(
                  'px-3 py-1.5 rounded-[9px] text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors',
                  bookViewMode === 'flipbook'
                    ? 'bg-[var(--c-primary-btn)] text-white'
                    : 'text-[var(--c-muted)] hover:text-[var(--c-tertiary)]'
                )}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Flip Book</span>
              </button>
            </div>

            <StitchButton
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setCustomizeOpen((prev) => !prev)}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>{customizeOpen ? 'Close Spine' : 'Customize Book'}</span>
            </StitchButton>
          </div>
        </div>

        {/* Collapsible Book Spine & Favorite Quote Editor */}
        {customizeOpen && (
          <form
            onSubmit={handleSaveBookMeta}
            className="rounded-[18px] bg-[var(--c-soft)]/70 border border-[var(--c-border-strong)] p-4 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] font-extrabold text-[var(--c-muted)]">
                  Book Title
                </span>
                <input
                  type="text"
                  value={bookTitleDraft}
                  onChange={(e) => setBookTitleDraft(e.target.value)}
                  maxLength={MAX_BOOK_TITLE_LENGTH}
                  placeholder={`e.g., ${MONTH_FULL_NAMES[openMonth - 1]} Photo Dump`}
                  className="w-full chest-input px-3 py-2 text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-extrabold text-[var(--c-muted)]">
                  Favorite Quote for {MONTH_FULL_NAMES[openMonth - 1]}
                </span>
                <input
                  type="text"
                  value={bookQuoteDraft}
                  onChange={(e) => setBookQuoteDraft(e.target.value)}
                  maxLength={MAX_BOOK_QUOTE_LENGTH}
                  placeholder="A small line to remember this chapter..."
                  className="w-full chest-input px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <span className="text-[11px] font-extrabold text-[var(--c-muted)] block">
                  Spine Color
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {BOOK_SPINE_COLORS.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => setBookSpineColorDraft(swatch.hex)}
                      aria-label={`Spine color ${swatch.label}`}
                      title={swatch.label}
                      className={cn(
                        'w-7 h-7 rounded-full border-2 cursor-pointer transition-transform',
                        bookSpineColorDraft === swatch.hex
                          ? 'scale-110 border-[var(--c-tertiary)]'
                          : 'border-transparent'
                      )}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-extrabold text-[var(--c-muted)] block">
                  Spine Texture
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {BOOK_SPINE_PATTERNS.map((pat) => (
                    <button
                      key={pat.id}
                      type="button"
                      onClick={() => setBookSpinePatternDraft(pat.id)}
                      className={cn(
                        'px-2.5 py-1 rounded-[9px] text-[11px] font-bold border cursor-pointer',
                        bookSpinePatternDraft === pat.id
                          ? 'bg-[var(--c-primary-soft)] border-[var(--c-primary-btn)] text-[var(--c-tertiary)]'
                          : 'bg-[var(--c-card-pure)] border-[var(--c-border)] text-[var(--c-muted)]'
                      )}
                    >
                      {pat.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <StitchButton type="submit" size="sm" disabled={savingBook}>
                {savingBook ? 'Saving...' : 'Save Book Cover'}
              </StitchButton>
            </div>
          </form>
        )}

        {loadingBook && !bookDetail ? (
          <div className="flex items-center justify-center py-12 text-xs font-bold text-[var(--c-muted)] gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Opening {MONTH_FULL_NAMES[openMonth - 1]}...</span>
          </div>
        ) : bookViewMode === 'calendar' ? (
          /* VIEW A: PHOTO CALENDAR + SIDE DAY MEMORY EDITOR */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left 7 Cols: Monthly Photo Calendar Grid */}
            <div className="lg:col-span-7 space-y-2.5">
              <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-extrabold text-[var(--c-muted)]">
                {WEEKDAY_HEADERS.map((w) => (
                  <div key={w}>{w}</div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {calendarCells.map((cell, idx) => {
                  if (!cell.date || cell.dayNum == null) {
                    return (
                      <div
                        key={`blank-${idx}`}
                        className="aspect-square rounded-[12px] bg-[var(--c-soft)]/35"
                      />
                    );
                  }

                  const date = cell.date;
                  const isSelected = date === effectiveSelectedDate;
                  const day = cell.day;
                  const cover = day?.photos[0];
                  const extraCount = day ? Math.max(0, day.photos.length - 1) : 0;
                  const sticker = day && day.stickerKey ? getStickerGlyph(day.stickerKey) : '';

                  return (
                    <button
                      key={date}
                      type="button"
                      onClick={() => {
                        setSelectedDayDate(date);
                        setConfirmDeleteDay(false);
                      }}
                      aria-label={`Open memories for ${date}`}
                      className={cn(
                        'relative aspect-square rounded-[13px] overflow-hidden border text-left transition-all cursor-pointer group',
                        isSelected
                          ? 'ring-2 ring-[var(--c-primary-btn)] border-[var(--c-primary-btn)] scale-[1.02] z-10'
                          : 'border-[var(--c-border)] hover:border-[var(--c-border-strong)]',
                        !cover && (cell.isSunday ? 'bg-[var(--c-primary-soft)]/35' : 'bg-[var(--c-card-pure)]')
                      )}
                      style={
                        cover && !isSelected && day?.accentColor
                          ? { borderColor: day.accentColor }
                          : undefined
                      }
                    >
                      {cover ? (
                        <>
                          <img
                            src={cover.thumbUrl || cover.imageUrl}
                            alt={`Memory thumbnail ${date}`}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/45" />
                        </>
                      ) : null}

                      <span
                        className={cn(
                          'absolute top-1.5 left-1.5 text-[11px] font-extrabold tabular-numbers leading-none',
                          cover ? 'text-white drop-shadow-sm' : 'text-[var(--c-tertiary)]'
                        )}
                      >
                        {cell.dayNum}
                      </span>

                      {day?.isFavorite && (
                        <Star
                          className={cn(
                            'absolute top-1.5 right-1.5 w-3 h-3 fill-current',
                            cover ? 'text-amber-300' : 'text-[var(--c-primary)]'
                          )}
                        />
                      )}

                      {sticker && (
                        <span className="absolute bottom-1 left-1.5 text-xs leading-none">
                          {sticker}
                        </span>
                      )}

                      {extraCount > 0 && (
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-full bg-black/65 text-white text-[9px] font-extrabold tabular-numbers leading-none">
                          +{extraCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right 5 Cols: Selected Day Memory Editor (Up to 5 Photos/Day) */}
            <div className="lg:col-span-5 rounded-[20px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--c-primary)]">
                    Day Memory
                  </span>
                  <h3 className="text-base font-extrabold text-[var(--c-tertiary)] tabular-numbers">
                    {effectiveSelectedDate}
                  </h3>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleToggleDayFavoriteQuick()}
                    aria-pressed={dayIsFavorite}
                    aria-label={dayIsFavorite ? 'Remove favorite' : 'Mark day as favorite'}
                    className={cn(
                      'w-9 h-9 rounded-[11px] border flex items-center justify-center cursor-pointer transition-colors',
                      dayIsFavorite
                        ? 'bg-[var(--c-primary-soft)] border-[var(--c-primary-btn)] text-[var(--c-primary)]'
                        : 'bg-[var(--c-card)] border-[var(--c-border)] text-[var(--c-muted)] hover:text-[var(--c-tertiary)]'
                    )}
                  >
                    <Star className={cn('w-4 h-4', dayIsFavorite ? 'fill-current' : '')} />
                  </button>

                  {selectedDayRecord && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteDay((prev) => !prev)}
                      aria-label={`Delete memory for ${effectiveSelectedDate}`}
                      title="Delete day memory"
                      className="w-9 h-9 rounded-[11px] border border-[var(--c-border)] bg-[var(--c-card)] text-[var(--c-muted)] hover:text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] hover:border-[var(--c-alert)]/30 flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}

                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handlePhotoFilesSelected}
                    className="hidden"
                    aria-label="Upload photos for selected day"
                  />
                  <StitchButton
                    type="button"
                    size="sm"
                    disabled={uploadingPhoto || currentDayPhotos.length >= MAX_PHOTOS_PER_DAY}
                    onClick={() => photoInputRef.current?.click()}
                  >
                    {uploadingPhoto ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Compressing...</span>
                      </>
                    ) : (
                      <>
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>
                          Add Photo ({currentDayPhotos.length}/{MAX_PHOTOS_PER_DAY})
                        </span>
                      </>
                    )}
                  </StitchButton>
                </div>
              </div>

              {/* Photo Strip for Selected Day */}
              {currentDayPhotos.length === 0 ? (
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  disabled={uploadingPhoto}
                  className="w-full rounded-[16px] border-2 border-dashed border-[var(--c-border-strong)] bg-[var(--c-soft)]/45 py-8 px-4 text-center space-y-1.5 hover:bg-[var(--c-soft)]/75 transition-colors cursor-pointer"
                >
                  <Camera className="w-6 h-6 mx-auto text-[var(--c-primary)]" />
                  <p className="text-xs font-extrabold text-[var(--c-tertiary)]">
                    Drop up to {MAX_PHOTOS_PER_DAY} photos for this day
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--c-muted)]">
                    Automatically converted to lightweight WebP with GPS data stripped
                  </p>
                </button>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {currentDayPhotos.map((photo, index) => (
                    <div key={photo.id} className="relative group">
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxState({
                            photos: currentDayPhotos,
                            index,
                            caption: dayCaption,
                            date: effectiveSelectedDate,
                          })
                        }
                        className="w-full aspect-square rounded-[12px] overflow-hidden border border-[var(--c-border-strong)] bg-[var(--c-soft)] cursor-pointer block"
                      >
                        <img
                          src={photo.thumbUrl || photo.imageUrl}
                          alt={`Day memory ${index + 1}`}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePhoto(photo.id)}
                        aria-label={`Delete photo ${index + 1}`}
                        className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center opacity-85 hover:opacity-100 hover:bg-[var(--c-alert)] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Day Frame Style, Sticker, Accent & Caption Form */}
              <form onSubmit={handleSaveDay} className="space-y-3.5 pt-2 border-t border-[var(--c-border)]">
                <div className="space-y-1.5">
                  <span className="text-[11px] font-extrabold text-[var(--c-muted)]">
                    Frame Style in Book
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {MEMORY_FRAME_STYLES.map((frame) => (
                      <button
                        key={frame.id}
                        type="button"
                        onClick={() => setDayFrameStyle(frame.id)}
                        className={cn(
                          'px-2 py-1.5 rounded-[10px] text-[11px] font-bold border transition-colors cursor-pointer',
                          dayFrameStyle === frame.id
                            ? 'bg-[var(--c-primary-soft)] border-[var(--c-primary-btn)] text-[var(--c-tertiary)]'
                            : 'bg-[var(--c-card)] border-[var(--c-border)] text-[var(--c-muted)]'
                        )}
                      >
                        {frame.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-extrabold text-[var(--c-muted)]">
                    Calendar Sticker
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {MEMORY_STICKERS.map((sticker) => (
                      <button
                        key={sticker.key || 'none'}
                        type="button"
                        onClick={() => setDayStickerKey(sticker.key)}
                        title={sticker.label}
                        className={cn(
                          'px-2 py-1 rounded-[9px] text-xs font-bold border cursor-pointer',
                          dayStickerKey === sticker.key
                            ? 'bg-[var(--c-secondary-soft)] border-[var(--c-secondary)] text-[var(--c-tertiary)]'
                            : 'bg-[var(--c-card)] border-[var(--c-border)] text-[var(--c-muted)]'
                        )}
                      >
                        {sticker.glyph}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-extrabold text-[var(--c-muted)]">
                    Day Accent
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {BOOK_SPINE_COLORS.slice(0, 6).map((swatch) => (
                      <button
                        key={swatch.hex}
                        type="button"
                        onClick={() => setDayAccentColor(swatch.hex)}
                        aria-label={`Accent ${swatch.label}`}
                        className={cn(
                          'w-6 h-6 rounded-full border-2 cursor-pointer',
                          dayAccentColor === swatch.hex
                            ? 'scale-110 border-[var(--c-tertiary)]'
                            : 'border-transparent'
                        )}
                        style={{ backgroundColor: swatch.hex }}
                      />
                    ))}
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-extrabold text-[var(--c-muted)] flex items-center justify-between">
                    <span>Little Caption</span>
                    <span className="tabular-numbers">
                      {dayCaption.length}/{MAX_MEMORY_CAPTION_LENGTH}
                    </span>
                  </span>
                  <textarea
                    rows={2}
                    value={dayCaption}
                    onChange={(e) => setDayCaption(e.target.value)}
                    maxLength={MAX_MEMORY_CAPTION_LENGTH}
                    placeholder="What made today worth remembering?"
                    className="w-full chest-input px-3 py-2 text-xs resize-none"
                  />
                </label>

                <div className="space-y-2">
                  <StitchButton type="submit" size="sm" disabled={savingDay || deletingDay} className="w-full">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{savingDay ? 'Saving...' : 'Save Day Memory'}</span>
                  </StitchButton>

                  {selectedDayRecord && (
                    confirmDeleteDay ? (
                      <div className="rounded-[13px] border border-[var(--c-alert)]/35 bg-[var(--c-alert-soft)] p-2.5 space-y-2">
                        <p className="text-[11px] font-bold text-[var(--c-alert)] leading-snug">
                          Delete {effectiveSelectedDate}&apos;s memory
                          {currentDayPhotos.length > 0
                            ? ` and its ${currentDayPhotos.length} ${currentDayPhotos.length === 1 ? 'photo' : 'photos'}`
                            : ''}
                          ?
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={deletingDay}
                            onClick={() => setConfirmDeleteDay(false)}
                            className="flex-1 py-1.5 px-3 rounded-[9px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] text-[11px] font-bold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={deletingDay}
                            onClick={() => void handleDeleteDay()}
                            className="flex-1 py-1.5 px-3 rounded-[9px] bg-[var(--c-alert)] text-white text-[11px] font-extrabold hover:opacity-90 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{deletingDay ? 'Deleting...' : 'Confirm Delete'}</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={savingDay || deletingDay}
                        onClick={() => setConfirmDeleteDay(true)}
                        className="w-full py-2 px-3 rounded-[12px] border border-[var(--c-border-strong)] bg-[var(--c-card)] text-xs font-bold text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] hover:border-[var(--c-alert)]/30 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Day Memory</span>
                      </button>
                    )
                  )}
                </div>
              </form>
            </div>
          </div>
        ) : (
          /* VIEW B: COMPILED FLIP-THROUGH PHOTO BOOK */
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-semibold text-[var(--c-muted)]">
                Every photo you pin onto the calendar compiles automatically into this monthly keepsake book.
              </p>
              <button
                type="button"
                onClick={() => setFavoritesOnly((prev) => !prev)}
                aria-pressed={favoritesOnly}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold border cursor-pointer transition-colors',
                  favoritesOnly
                    ? 'bg-[var(--c-primary-soft)] border-[var(--c-primary-btn)] text-[var(--c-primary)]'
                    : 'bg-[var(--c-card-pure)] border-[var(--c-border)] text-[var(--c-muted)]'
                )}
              >
                <Heart className={cn('w-3.5 h-3.5', favoritesOnly ? 'fill-current' : '')} />
                <span>{favoritesOnly ? 'Favorites Only' : 'Show All Days'}</span>
              </button>
            </div>

            {flipbookDays.length === 0 ? (
              <div className="rounded-[20px] bg-[var(--c-soft)]/50 border border-dashed border-[var(--c-border-strong)] py-12 px-6 text-center space-y-3">
                <BookOpen className="w-8 h-8 mx-auto text-[var(--c-primary)]" />
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-[var(--c-tertiary)]">
                    {favoritesOnly
                      ? 'No starred days in this book yet'
                      : `${MONTH_FULL_NAMES[openMonth - 1]}’s pages are ready for your first photo`}
                  </p>
                  <p className="text-xs font-semibold text-[var(--c-muted)] max-w-md mx-auto">
                    Switch to Photo Calendar, tap any date, and add a snapshot — it will appear right here as an Instant Print, Postage Stamp, or Clean Minimal page.
                  </p>
                </div>
                <StitchButton
                  type="button"
                  size="sm"
                  onClick={() => {
                    setFavoritesOnly(false);
                    setBookViewMode('calendar');
                  }}
                >
                  Open Photo Calendar
                </StitchButton>
              </div>
            ) : (
              <div className="space-y-6">
                {flipbookDays.map((day) => {
                  const stickerGlyph = getStickerGlyph(day.stickerKey);
                  return (
                    <div
                      key={day.id}
                      className="rounded-[22px] bg-[var(--c-soft)]/45 border border-[var(--c-border)] p-4 sm:p-5 space-y-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-6 rounded-full"
                            style={{ backgroundColor: day.accentColor }}
                          />
                          <h3 className="text-sm font-extrabold text-[var(--c-tertiary)] tabular-numbers">
                            {day.memoryDate}
                          </h3>
                          {stickerGlyph && <span className="text-sm">{stickerGlyph}</span>}
                          {day.isFavorite && (
                            <Star className="w-3.5 h-3.5 text-[var(--c-primary)] fill-current" />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDayDate(day.memoryDate);
                            setBookViewMode('calendar');
                          }}
                          className="text-[11px] font-extrabold text-[var(--c-primary)] hover:underline cursor-pointer"
                        >
                          Edit day →
                        </button>
                      </div>

                      {day.photos.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          {day.photos.map((photo, idx) => (
                            <FramedMemoryPhoto
                              key={photo.id}
                              photo={photo}
                              frameStyle={day.frameStyle}
                              accentColor={day.accentColor}
                              dateLabel={day.memoryDate}
                              stickerGlyph={stickerGlyph}
                              caption={idx === 0 ? day.caption : undefined}
                              onClick={() =>
                                setLightboxState({
                                  photos: day.photos,
                                  index: idx,
                                  caption: day.caption,
                                  date: day.memoryDate,
                                })
                              }
                            />
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs font-semibold text-[var(--c-tertiary)] italic px-2">
                          “{day.caption}”
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </StitchCard>

      {/* Full-Size Photo Lightbox Modal */}
      {lightboxState && lightboxState.photos[lightboxState.index] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full size memory photo"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxState(null)}
        >
          <div
            className="relative max-w-3xl w-full rounded-[22px] bg-[var(--c-card-pure)] border border-[var(--c-border-strong)] p-4 sm:p-5 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[var(--c-tertiary)] tabular-numbers">
                {lightboxState.date} · Photo {lightboxState.index + 1} of{' '}
                {lightboxState.photos.length}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void handleDeletePhoto(lightboxState.photos[lightboxState.index].id)
                  }
                  aria-label="Delete photo"
                  className="px-2.5 py-1.5 rounded-[9px] text-xs font-bold text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxState(null)}
                  aria-label="Close photo viewer"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="relative rounded-[14px] overflow-hidden bg-black/20 flex items-center justify-center max-h-[68vh]">
              <img
                src={lightboxState.photos[lightboxState.index].imageUrl}
                alt={lightboxState.caption || `Photo from ${lightboxState.date}`}
                className="max-h-[68vh] w-auto object-contain"
              />

              {lightboxState.photos.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    onClick={() =>
                      setLightboxState((prev) =>
                        prev
                          ? {
                              ...prev,
                              index:
                                (prev.index - 1 + prev.photos.length) % prev.photos.length,
                            }
                          : null
                      )
                    }
                    className="absolute left-3 w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    onClick={() =>
                      setLightboxState((prev) =>
                        prev ? { ...prev, index: (prev.index + 1) % prev.photos.length } : null
                      )
                    }
                    className="absolute right-3 w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            {lightboxState.caption && (
              <p className="text-xs font-bold text-[var(--c-tertiary)] text-center">
                {lightboxState.caption}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
