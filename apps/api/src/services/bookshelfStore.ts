import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ServerConfig } from '../config.ts';
import {
  getDefaultBookTitle,
  getDefaultSpineColor,
  MAX_PHOTOS_PER_DAY,
} from '@chestlist/domain/bookshelf';
import type {
  BookSpinePattern,
  MemoryBookRecord,
  MemoryBookSummary,
  MemoryDayRecord,
  MemoryFrameStyle,
  MemoryPhotoRecord,
  MonthlyBookDetailPayload,
} from '@chestlist/domain/types';

const STORAGE_BUCKET = 'memories';
const SIGNED_URL_TTL_SECONDS = 3600; // 1-hour private signed URLs (SECURITY.md §5)

export interface ShelfYearsPayload {
  year: number;
  availableYears: number[];
  books: MemoryBookSummary[];
}

export interface SignedUploadGrant {
  mode: 'signed_url' | 'direct';
  uploadUrl: string | null;
  thumbUploadUrl: string | null;
}

export interface CreateMemoryPhotoInput {
  photoId: string;
  memoryDate: string; // YYYY-MM-DD
  storageKey: string;
  thumbKey: string;
  width: number;
  height: number;
  byteSize: number;
  imageDataUrl?: string; // Used only in direct/in-memory dev & test mode
  thumbDataUrl?: string;
}

export interface BookshelfStore {
  listShelfForYear(userId: string, year: number): Promise<ShelfYearsPayload>;
  getMonthlyBook(userId: string, year: number, month: number): Promise<MonthlyBookDetailPayload>;
  upsertMonthlyBook(
    userId: string,
    year: number,
    month: number,
    patch: {
      title?: string;
      spineColor?: string;
      spinePattern?: BookSpinePattern;
      favoriteQuote?: string;
    }
  ): Promise<MemoryBookRecord>;
  upsertMemoryDay(
    userId: string,
    memoryDate: string,
    patch: {
      accentColor?: string;
      stickerKey?: string;
      frameStyle?: MemoryFrameStyle;
      caption?: string;
      isFavorite?: boolean;
    }
  ): Promise<MemoryDayRecord>;
  countPhotosForDate(userId: string, memoryDate: string): Promise<number>;
  createSignedUploadUrls(
    storageKey: string,
    thumbKey: string
  ): Promise<SignedUploadGrant>;
  createMemoryPhoto(
    userId: string,
    input: CreateMemoryPhotoInput
  ): Promise<MemoryPhotoRecord>;
  deleteMemoryPhoto(userId: string, photoId: string): Promise<boolean>;
  deleteMemoryDay(userId: string, memoryDate: string): Promise<boolean>;
}

function parseYearMonth(dateStr: string): { year: number; month: number } {
  const [yStr, mStr] = dateStr.split('-');
  return { year: Number(yStr), month: Number(mStr) };
}

/**
 * Supabase service-role implementation of BookshelfStore.
 * Strictly scopes all DB queries by verified `userId` and generates short-lived 1h signed URLs
 * from the private `memories` Storage bucket (ADR-017, SECURITY.md §5).
 */
export class SupabaseBookshelfStore implements BookshelfStore {
  private readonly admin: SupabaseClient;

  constructor(config: ServerConfig) {
    this.admin = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }

  private mapBookRow(row: Record<string, unknown>): MemoryBookRecord {
    const year = Number(row.year);
    const month = Number(row.month);
    return {
      id: String(row.id),
      year,
      month,
      title: String(row.title || getDefaultBookTitle(year, month)),
      spineColor: String(row.spine_color || getDefaultSpineColor(month)),
      spinePattern: (row.spine_pattern as BookSpinePattern) || 'linen',
      favoriteQuote: typeof row.favorite_quote === 'string' ? row.favorite_quote : '',
      createdAt: String(row.created_at || new Date().toISOString()),
      updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
    };
  }

  private async signStoragePath(path: string): Promise<string> {
    const { data, error } = await this.admin.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (error || !data?.signedUrl) {
      return '';
    }
    return data.signedUrl;
  }

  private async ensureBookRow(
    userId: string,
    year: number,
    month: number
  ): Promise<MemoryBookRecord> {
    const { data: existing, error: selErr } = await this.admin
      .from('memory_books')
      .select('*')
      .eq('user_id', userId)
      .eq('year', year)
      .eq('month', month)
      .maybeSingle();
    if (selErr) throw selErr;
    if (existing) return this.mapBookRow(existing as Record<string, unknown>);

    const { data: created, error: insErr } = await this.admin
      .from('memory_books')
      .upsert(
        {
          user_id: userId,
          year,
          month,
          title: getDefaultBookTitle(year, month),
          spine_color: getDefaultSpineColor(month),
          spine_pattern: 'linen',
          favorite_quote: '',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,year,month' }
      )
      .select('*')
      .single();
    if (insErr) throw insErr;
    return this.mapBookRow(created as Record<string, unknown>);
  }

  private async hydratePhotos(rows: Record<string, unknown>[]): Promise<MemoryPhotoRecord[]> {
    const sorted = [...rows].sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
    return Promise.all(
      sorted.map(async (row) => {
        const storageKey = String(row.storage_key);
        const thumbKey = String(row.thumb_key);
        const [imageUrl, thumbUrl] = await Promise.all([
          this.signStoragePath(storageKey),
          this.signStoragePath(thumbKey),
        ]);
        return {
          id: String(row.id),
          dayId: String(row.day_id),
          storageKey,
          thumbKey,
          imageUrl,
          thumbUrl: thumbUrl || imageUrl,
          width: Number(row.width),
          height: Number(row.height),
          byteSize: Number(row.byte_size),
          sortOrder: Number(row.sort_order),
          createdAt: String(row.created_at || new Date().toISOString()),
        };
      })
    );
  }

  async listShelfForYear(userId: string, year: number): Promise<ShelfYearsPayload> {
    const [{ data: allYearRows, error: yearErr }, { data: yearBooks, error: bookErr }] =
      await Promise.all([
        this.admin.from('memory_books').select('year').eq('user_id', userId),
        this.admin
          .from('memory_books')
          .select('*')
          .eq('user_id', userId)
          .eq('year', year)
          .order('month', { ascending: true }),
      ]);
    if (yearErr) throw yearErr;
    if (bookErr) throw bookErr;

    const yearSet = new Set<number>([year]);
    for (const r of allYearRows || []) {
      yearSet.add(Number((r as { year: number }).year));
    }

    const bookMap = new Map<number, MemoryBookRecord>();
    const bookIds: string[] = [];
    for (const row of yearBooks || []) {
      const mapped = this.mapBookRow(row as Record<string, unknown>);
      bookMap.set(mapped.month, mapped);
      bookIds.push(mapped.id);
    }

    const daysByBookId = new Map<string, Array<{ id: string; isFavorite: boolean }>>();
    const photosByDayId = new Map<string, Array<{ thumbKey: string }>>();

    if (bookIds.length > 0) {
      const { data: dayRows, error: dayErr } = await this.admin
        .from('memory_days')
        .select('id, book_id, is_favorite, memory_date')
        .eq('user_id', userId)
        .in('book_id', bookIds)
        .order('memory_date', { ascending: false });
      if (dayErr) throw dayErr;

      const dayIds: string[] = [];
      for (const r of dayRows || []) {
        const rec = r as { id: string; book_id: string; is_favorite: boolean };
        dayIds.push(rec.id);
        const list = daysByBookId.get(rec.book_id) ?? [];
        list.push({ id: rec.id, isFavorite: Boolean(rec.is_favorite) });
        daysByBookId.set(rec.book_id, list);
      }

      if (dayIds.length > 0) {
        const { data: photoRows, error: photoErr } = await this.admin
          .from('memory_photos')
          .select('day_id, thumb_key, sort_order')
          .eq('user_id', userId)
          .in('day_id', dayIds)
          .order('sort_order', { ascending: true });
        if (photoErr) throw photoErr;

        for (const r of photoRows || []) {
          const rec = r as { day_id: string; thumb_key: string };
          const list = photosByDayId.get(rec.day_id) ?? [];
          list.push({ thumbKey: rec.thumb_key });
          photosByDayId.set(rec.day_id, list);
        }
      }
    }

    const books: MemoryBookSummary[] = await Promise.all(
      Array.from({ length: 12 }, async (_, idx) => {
        const month = idx + 1;
        const book = bookMap.get(month);
        if (!book) {
          return {
            id: null,
            year,
            month,
            title: getDefaultBookTitle(year, month),
            spineColor: getDefaultSpineColor(month),
            spinePattern: 'linen' as BookSpinePattern,
            favoriteQuote: '',
            dayCount: 0,
            photoCount: 0,
            favoriteCount: 0,
            coverThumbUrl: null,
            hasCustomMeta: false,
          };
        }

        const days = daysByBookId.get(book.id) ?? [];
        let photoCount = 0;
        let favoriteCount = 0;
        let firstThumbKey: string | null = null;

        for (const d of days) {
          if (d.isFavorite) favoriteCount += 1;
          const dPhotos = photosByDayId.get(d.id) ?? [];
          photoCount += dPhotos.length;
          if (!firstThumbKey && dPhotos[0]?.thumbKey) {
            firstThumbKey = dPhotos[0].thumbKey;
          }
        }

        const coverThumbUrl = firstThumbKey ? await this.signStoragePath(firstThumbKey) : null;
        return {
          id: book.id,
          year,
          month,
          title: book.title,
          spineColor: book.spineColor,
          spinePattern: book.spinePattern,
          favoriteQuote: book.favoriteQuote,
          dayCount: days.length,
          photoCount,
          favoriteCount,
          coverThumbUrl,
          hasCustomMeta:
            book.title !== getDefaultBookTitle(year, month) ||
            book.favoriteQuote.trim().length > 0 ||
            book.spinePattern !== 'linen',
        };
      })
    );

    return {
      year,
      availableYears: Array.from(yearSet).sort((a, b) => b - a),
      books,
    };
  }

  async getMonthlyBook(
    userId: string,
    year: number,
    month: number
  ): Promise<MonthlyBookDetailPayload> {
    const { data: existingBook, error: bookErr } = await this.admin
      .from('memory_books')
      .select('*')
      .eq('user_id', userId)
      .eq('year', year)
      .eq('month', month)
      .maybeSingle();
    if (bookErr) throw bookErr;

    if (!existingBook) {
      const now = new Date().toISOString();
      return {
        book: {
          id: `draft-${year}-${month}`,
          year,
          month,
          title: getDefaultBookTitle(year, month),
          spineColor: getDefaultSpineColor(month),
          spinePattern: 'linen',
          favoriteQuote: '',
          createdAt: now,
          updatedAt: now,
        },
        days: [],
      };
    }

    const book = this.mapBookRow(existingBook as Record<string, unknown>);
    const { data: dayRows, error: dayErr } = await this.admin
      .from('memory_days')
      .select('*')
      .eq('user_id', userId)
      .eq('book_id', book.id)
      .order('memory_date', { ascending: true });
    if (dayErr) throw dayErr;

    const dayIds = (dayRows || []).map((d) => String((d as Record<string, unknown>).id));
    const photosByDayId = new Map<string, Record<string, unknown>[]>();

    if (dayIds.length > 0) {
      const { data: photoRows, error: photoErr } = await this.admin
        .from('memory_photos')
        .select('*')
        .eq('user_id', userId)
        .in('day_id', dayIds)
        .order('sort_order', { ascending: true });
      if (photoErr) throw photoErr;

      for (const row of photoRows || []) {
        const rec = row as Record<string, unknown>;
        const dId = String(rec.day_id);
        const list = photosByDayId.get(dId) ?? [];
        list.push(rec);
        photosByDayId.set(dId, list);
      }
    }

    const days: MemoryDayRecord[] = await Promise.all(
      (dayRows || []).map(async (row) => {
        const r = row as Record<string, unknown>;
        const dayId = String(r.id);
        const photos = await this.hydratePhotos(photosByDayId.get(dayId) ?? []);
        return {
          id: dayId,
          bookId: book.id,
          memoryDate: String(r.memory_date),
          accentColor: String(r.accent_color || book.spineColor),
          stickerKey: typeof r.sticker_key === 'string' ? r.sticker_key : '',
          frameStyle: (r.frame_style as MemoryFrameStyle) || 'instant_print',
          caption: typeof r.caption === 'string' ? r.caption : '',
          isFavorite: Boolean(r.is_favorite),
          photos,
          updatedAt: String(r.updated_at || r.created_at || new Date().toISOString()),
        };
      })
    );

    return { book, days };
  }

  async upsertMonthlyBook(
    userId: string,
    year: number,
    month: number,
    patch: {
      title?: string;
      spineColor?: string;
      spinePattern?: BookSpinePattern;
      favoriteQuote?: string;
    }
  ): Promise<MemoryBookRecord> {
    const existing = await this.ensureBookRow(userId, year, month);
    const { data, error } = await this.admin
      .from('memory_books')
      .update({
        title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
        spine_color: patch.spineColor ?? existing.spineColor,
        spine_pattern: patch.spinePattern ?? existing.spinePattern,
        favorite_quote:
          patch.favoriteQuote !== undefined ? patch.favoriteQuote.trim() : existing.favoriteQuote,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
      .eq('user_id', userId)
      .select('*')
      .single();
    if (error) throw error;
    return this.mapBookRow(data as Record<string, unknown>);
  }

  async upsertMemoryDay(
    userId: string,
    memoryDate: string,
    patch: {
      accentColor?: string;
      stickerKey?: string;
      frameStyle?: MemoryFrameStyle;
      caption?: string;
      isFavorite?: boolean;
    }
  ): Promise<MemoryDayRecord> {
    const { year, month } = parseYearMonth(memoryDate);
    const book = await this.ensureBookRow(userId, year, month);

    const { data: existing, error: selErr } = await this.admin
      .from('memory_days')
      .select('*')
      .eq('user_id', userId)
      .eq('memory_date', memoryDate)
      .maybeSingle();
    if (selErr) throw selErr;

    const prev = (existing as Record<string, unknown> | null) ?? null;
    const { data: saved, error: upsertErr } = await this.admin
      .from('memory_days')
      .upsert(
        {
          user_id: userId,
          book_id: book.id,
          memory_date: memoryDate,
          accent_color: patch.accentColor ?? (prev ? String(prev.accent_color) : book.spineColor),
          sticker_key:
            patch.stickerKey !== undefined
              ? patch.stickerKey
              : prev
                ? String(prev.sticker_key || '')
                : '',
          frame_style:
            patch.frameStyle ??
            (prev ? (prev.frame_style as MemoryFrameStyle) : 'instant_print'),
          caption:
            patch.caption !== undefined
              ? patch.caption.trim()
              : prev
                ? String(prev.caption || '')
                : '',
          is_favorite:
            patch.isFavorite !== undefined ? patch.isFavorite : Boolean(prev?.is_favorite),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,memory_date' }
      )
      .select('*')
      .single();
    if (upsertErr) throw upsertErr;

    const savedRow = saved as Record<string, unknown>;
    const dayId = String(savedRow.id);
    const { data: photoRows, error: photoErr } = await this.admin
      .from('memory_photos')
      .select('*')
      .eq('user_id', userId)
      .eq('day_id', dayId)
      .order('sort_order', { ascending: true });
    if (photoErr) throw photoErr;

    const photos = await this.hydratePhotos((photoRows || []) as Record<string, unknown>[]);
    return {
      id: dayId,
      bookId: book.id,
      memoryDate,
      accentColor: String(savedRow.accent_color || book.spineColor),
      stickerKey: typeof savedRow.sticker_key === 'string' ? savedRow.sticker_key : '',
      frameStyle: (savedRow.frame_style as MemoryFrameStyle) || 'instant_print',
      caption: typeof savedRow.caption === 'string' ? savedRow.caption : '',
      isFavorite: Boolean(savedRow.is_favorite),
      photos,
      updatedAt: String(savedRow.updated_at || new Date().toISOString()),
    };
  }

  async countPhotosForDate(userId: string, memoryDate: string): Promise<number> {
    const { data: dayRow, error: dayErr } = await this.admin
      .from('memory_days')
      .select('id')
      .eq('user_id', userId)
      .eq('memory_date', memoryDate)
      .maybeSingle();
    if (dayErr) throw dayErr;
    if (!dayRow) return 0;

    const { count, error } = await this.admin
      .from('memory_photos')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('day_id', String((dayRow as { id: string }).id));
    if (error) throw error;
    return count ?? 0;
  }

  async createSignedUploadUrls(
    storageKey: string,
    thumbKey: string
  ): Promise<SignedUploadGrant> {
    const [fullRes, thumbRes] = await Promise.all([
      this.admin.storage.from(STORAGE_BUCKET).createSignedUploadUrl(storageKey),
      this.admin.storage.from(STORAGE_BUCKET).createSignedUploadUrl(thumbKey),
    ]);
    if (fullRes.error || thumbRes.error || !fullRes.data?.signedUrl || !thumbRes.data?.signedUrl) {
      throw new Error('Could not create private upload URLs right now.');
    }
    return {
      mode: 'signed_url',
      uploadUrl: fullRes.data.signedUrl,
      thumbUploadUrl: thumbRes.data.signedUrl,
    };
  }

  async createMemoryPhoto(
    userId: string,
    input: CreateMemoryPhotoInput
  ): Promise<MemoryPhotoRecord> {
    const day = await this.upsertMemoryDay(userId, input.memoryDate, {});
    const existingSlots = new Set(day.photos.map((p) => p.sortOrder));
    if (day.photos.length >= MAX_PHOTOS_PER_DAY) {
      throw Object.assign(new Error(`Daily limit of ${MAX_PHOTOS_PER_DAY} photos reached.`), {
        code: 'DAILY_PHOTO_LIMIT_REACHED',
      });
    }

    let nextSlot = 0;
    while (existingSlots.has(nextSlot) && nextSlot < MAX_PHOTOS_PER_DAY) {
      nextSlot += 1;
    }

    const { data, error } = await this.admin
      .from('memory_photos')
      .insert({
        id: input.photoId,
        user_id: userId,
        day_id: day.id,
        storage_key: input.storageKey,
        thumb_key: input.thumbKey,
        width: input.width,
        height: input.height,
        byte_size: input.byteSize,
        sort_order: nextSlot,
      })
      .select('*')
      .single();
    if (error) throw error;

    const hydrated = await this.hydratePhotos([data as Record<string, unknown>]);
    return hydrated[0];
  }

  async deleteMemoryPhoto(userId: string, photoId: string): Promise<boolean> {
    const { data: existing, error: selErr } = await this.admin
      .from('memory_photos')
      .select('id, storage_key, thumb_key')
      .eq('id', photoId)
      .eq('user_id', userId)
      .maybeSingle();
    if (selErr) throw selErr;
    if (!existing) return false;

    const row = existing as { id: string; storage_key: string; thumb_key: string };
    const { error: delErr } = await this.admin
      .from('memory_photos')
      .delete()
      .eq('id', photoId)
      .eq('user_id', userId);
    if (delErr) throw delErr;

    // Best-effort remove underlying objects from private Supabase Storage bucket
    await this.admin.storage
      .from(STORAGE_BUCKET)
      .remove([row.storage_key, row.thumb_key])
      .catch(() => {});

    return true;
  }

  async deleteMemoryDay(userId: string, memoryDate: string): Promise<boolean> {
    const { data: dayRow, error: daySelErr } = await this.admin
      .from('memory_days')
      .select('id')
      .eq('user_id', userId)
      .eq('memory_date', memoryDate)
      .maybeSingle();
    if (daySelErr) throw daySelErr;
    if (!dayRow) return false;

    const dayId = String((dayRow as { id: string }).id);
    const { data: photoRows, error: photoSelErr } = await this.admin
      .from('memory_photos')
      .select('storage_key, thumb_key')
      .eq('user_id', userId)
      .eq('day_id', dayId);
    if (photoSelErr) throw photoSelErr;

    const storageKeys: string[] = [];
    for (const p of photoRows || []) {
      const rec = p as { storage_key?: string; thumb_key?: string };
      if (rec.storage_key) storageKeys.push(rec.storage_key);
      if (rec.thumb_key) storageKeys.push(rec.thumb_key);
    }

    const { error: delPhotosErr } = await this.admin
      .from('memory_photos')
      .delete()
      .eq('user_id', userId)
      .eq('day_id', dayId);
    if (delPhotosErr) throw delPhotosErr;

    const { error: delDayErr } = await this.admin
      .from('memory_days')
      .delete()
      .eq('user_id', userId)
      .eq('id', dayId);
    if (delDayErr) throw delDayErr;

    if (storageKeys.length > 0) {
      await this.admin.storage
        .from(STORAGE_BUCKET)
        .remove(storageKeys)
        .catch(() => {});
    }

    return true;
  }
}

/**
 * In-memory BookshelfStore for deterministic Vitest integration tests & local dev without service role key.
 */
export class InMemoryBookshelfStore implements BookshelfStore {
  private readonly books = new Map<string, MemoryBookRecord[]>(); // userId -> books
  private readonly days = new Map<string, MemoryDayRecord[]>(); // userId -> days (photos hydrated from map)
  private readonly photos = new Map<string, Array<MemoryPhotoRecord & { userId: string }>>(); // dayId -> photos

  private ensureBook(userId: string, year: number, month: number): MemoryBookRecord {
    const list = this.books.get(userId) ?? [];
    const existing = list.find((b) => b.year === year && b.month === month);
    if (existing) return existing;

    const now = new Date().toISOString();
    const created: MemoryBookRecord = {
      id: crypto.randomUUID(),
      year,
      month,
      title: getDefaultBookTitle(year, month),
      spineColor: getDefaultSpineColor(month),
      spinePattern: 'linen',
      favoriteQuote: '',
      createdAt: now,
      updatedAt: now,
    };
    list.push(created);
    this.books.set(userId, list);
    return created;
  }

  private hydrateDay(day: MemoryDayRecord): MemoryDayRecord {
    const dayPhotos = [...(this.photos.get(day.id) ?? [])]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((photo) => ({
        id: photo.id,
        dayId: photo.dayId,
        storageKey: photo.storageKey,
        thumbKey: photo.thumbKey,
        imageUrl: photo.imageUrl,
        thumbUrl: photo.thumbUrl,
        width: photo.width,
        height: photo.height,
        byteSize: photo.byteSize,
        sortOrder: photo.sortOrder,
        createdAt: photo.createdAt,
      }));
    return { ...day, photos: dayPhotos };
  }

  async listShelfForYear(userId: string, year: number): Promise<ShelfYearsPayload> {
    const userBooks = this.books.get(userId) ?? [];
    const userDays = this.days.get(userId) ?? [];
    const yearSet = new Set<number>([year]);
    for (const b of userBooks) yearSet.add(b.year);

    const books: MemoryBookSummary[] = Array.from({ length: 12 }, (_, idx) => {
      const month = idx + 1;
      const book = userBooks.find((b) => b.year === year && b.month === month);
      if (!book) {
        return {
          id: null,
          year,
          month,
          title: getDefaultBookTitle(year, month),
          spineColor: getDefaultSpineColor(month),
          spinePattern: 'linen' as BookSpinePattern,
          favoriteQuote: '',
          dayCount: 0,
          photoCount: 0,
          favoriteCount: 0,
          coverThumbUrl: null,
          hasCustomMeta: false,
        };
      }

      const bookDays = userDays
        .filter((d) => d.bookId === book.id)
        .sort((a, b) => (a.memoryDate < b.memoryDate ? 1 : -1));
      let photoCount = 0;
      let favoriteCount = 0;
      let coverThumbUrl: string | null = null;

      for (const d of bookDays) {
        if (d.isFavorite) favoriteCount += 1;
        const dPhotos = this.photos.get(d.id) ?? [];
        photoCount += dPhotos.length;
        if (!coverThumbUrl && dPhotos[0]?.thumbUrl) {
          coverThumbUrl = dPhotos[0].thumbUrl;
        }
      }

      return {
        id: book.id,
        year,
        month,
        title: book.title,
        spineColor: book.spineColor,
        spinePattern: book.spinePattern,
        favoriteQuote: book.favoriteQuote,
        dayCount: bookDays.length,
        photoCount,
        favoriteCount,
        coverThumbUrl,
        hasCustomMeta:
          book.title !== getDefaultBookTitle(year, month) ||
          book.favoriteQuote.trim().length > 0 ||
          book.spinePattern !== 'linen',
      };
    });

    return {
      year,
      availableYears: Array.from(yearSet).sort((a, b) => b - a),
      books,
    };
  }

  async getMonthlyBook(
    userId: string,
    year: number,
    month: number
  ): Promise<MonthlyBookDetailPayload> {
    const userBooks = this.books.get(userId) ?? [];
    const existing = userBooks.find((b) => b.year === year && b.month === month);
    if (!existing) {
      const now = new Date().toISOString();
      return {
        book: {
          id: `draft-${year}-${month}`,
          year,
          month,
          title: getDefaultBookTitle(year, month),
          spineColor: getDefaultSpineColor(month),
          spinePattern: 'linen',
          favoriteQuote: '',
          createdAt: now,
          updatedAt: now,
        },
        days: [],
      };
    }

    const userDays = (this.days.get(userId) ?? [])
      .filter((d) => d.bookId === existing.id)
      .sort((a, b) => a.memoryDate.localeCompare(b.memoryDate))
      .map((d) => this.hydrateDay(d));

    return { book: existing, days: userDays };
  }

  async upsertMonthlyBook(
    userId: string,
    year: number,
    month: number,
    patch: {
      title?: string;
      spineColor?: string;
      spinePattern?: BookSpinePattern;
      favoriteQuote?: string;
    }
  ): Promise<MemoryBookRecord> {
    const book = this.ensureBook(userId, year, month);
    const list = this.books.get(userId) ?? [];
    const idx = list.findIndex((b) => b.id === book.id);
    const updated: MemoryBookRecord = {
      ...book,
      title: patch.title !== undefined ? patch.title.trim() || book.title : book.title,
      spineColor: patch.spineColor ?? book.spineColor,
      spinePattern: patch.spinePattern ?? book.spinePattern,
      favoriteQuote:
        patch.favoriteQuote !== undefined ? patch.favoriteQuote.trim() : book.favoriteQuote,
      updatedAt: new Date().toISOString(),
    };
    list[idx] = updated;
    return updated;
  }

  async upsertMemoryDay(
    userId: string,
    memoryDate: string,
    patch: {
      accentColor?: string;
      stickerKey?: string;
      frameStyle?: MemoryFrameStyle;
      caption?: string;
      isFavorite?: boolean;
    }
  ): Promise<MemoryDayRecord> {
    const { year, month } = parseYearMonth(memoryDate);
    const book = this.ensureBook(userId, year, month);
    const list = this.days.get(userId) ?? [];
    const idx = list.findIndex((d) => d.memoryDate === memoryDate);
    const now = new Date().toISOString();

    if (idx >= 0) {
      const prev = list[idx];
      const updated: MemoryDayRecord = {
        ...prev,
        accentColor: patch.accentColor ?? prev.accentColor,
        stickerKey: patch.stickerKey !== undefined ? patch.stickerKey : prev.stickerKey,
        frameStyle: patch.frameStyle ?? prev.frameStyle,
        caption: patch.caption !== undefined ? patch.caption.trim() : prev.caption,
        isFavorite: patch.isFavorite !== undefined ? patch.isFavorite : prev.isFavorite,
        updatedAt: now,
      };
      list[idx] = updated;
      return this.hydrateDay(updated);
    }

    const created: MemoryDayRecord = {
      id: crypto.randomUUID(),
      bookId: book.id,
      memoryDate,
      accentColor: patch.accentColor ?? book.spineColor,
      stickerKey: patch.stickerKey ?? '',
      frameStyle: patch.frameStyle ?? 'instant_print',
      caption: patch.caption?.trim() ?? '',
      isFavorite: Boolean(patch.isFavorite),
      photos: [],
      updatedAt: now,
    };
    list.push(created);
    this.days.set(userId, list);
    return this.hydrateDay(created);
  }

  async countPhotosForDate(userId: string, memoryDate: string): Promise<number> {
    const day = (this.days.get(userId) ?? []).find((d) => d.memoryDate === memoryDate);
    if (!day) return 0;
    return (this.photos.get(day.id) ?? []).length;
  }

  async createSignedUploadUrls(): Promise<SignedUploadGrant> {
    return { mode: 'direct', uploadUrl: null, thumbUploadUrl: null };
  }

  async createMemoryPhoto(
    userId: string,
    input: CreateMemoryPhotoInput
  ): Promise<MemoryPhotoRecord> {
    const day = await this.upsertMemoryDay(userId, input.memoryDate, {});
    const list = this.photos.get(day.id) ?? [];
    if (list.length >= MAX_PHOTOS_PER_DAY) {
      throw Object.assign(new Error(`Daily limit of ${MAX_PHOTOS_PER_DAY} photos reached.`), {
        code: 'DAILY_PHOTO_LIMIT_REACHED',
      });
    }

    const usedSlots = new Set(list.map((p) => p.sortOrder));
    let nextSlot = 0;
    while (usedSlots.has(nextSlot) && nextSlot < MAX_PHOTOS_PER_DAY) nextSlot += 1;

    const record: MemoryPhotoRecord & { userId: string } = {
      userId,
      id: input.photoId,
      dayId: day.id,
      storageKey: input.storageKey,
      thumbKey: input.thumbKey,
      imageUrl: input.imageDataUrl || `https://signed.local/${input.storageKey}`,
      thumbUrl:
        input.thumbDataUrl || input.imageDataUrl || `https://signed.local/${input.thumbKey}`,
      width: input.width,
      height: input.height,
      byteSize: input.byteSize,
      sortOrder: nextSlot,
      createdAt: new Date().toISOString(),
    };
    list.push(record);
    this.photos.set(day.id, list);

    return {
      id: record.id,
      dayId: record.dayId,
      storageKey: record.storageKey,
      thumbKey: record.thumbKey,
      imageUrl: record.imageUrl,
      thumbUrl: record.thumbUrl,
      width: record.width,
      height: record.height,
      byteSize: record.byteSize,
      sortOrder: record.sortOrder,
      createdAt: record.createdAt,
    };
  }

  async deleteMemoryPhoto(userId: string, photoId: string): Promise<boolean> {
    for (const [dayId, list] of this.photos.entries()) {
      const idx = list.findIndex((p) => p.id === photoId && p.userId === userId);
      if (idx >= 0) {
        list.splice(idx, 1);
        this.photos.set(dayId, list);
        return true;
      }
    }
    return false;
  }

  async deleteMemoryDay(userId: string, memoryDate: string): Promise<boolean> {
    const userDays = this.days.get(userId) ?? [];
    const idx = userDays.findIndex((d) => d.memoryDate === memoryDate);
    if (idx < 0) return false;
    const [removed] = userDays.splice(idx, 1);
    this.days.set(userId, userDays);
    this.photos.delete(removed.id);
    return true;
  }
}
