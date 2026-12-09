-- =============================================================================
-- CHESTLIST v4.0 — Phase E Migration
-- Keepsakes -> Unlocked Monthly Photo Bookshelf & Private Storage (ADR-017, R-47)
-- =============================================================================

-- 1. MONTHLY MEMORY BOOKS (Shelf of Years — Customizable Book Spines & Quotes)
create table if not exists public.memory_books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  year integer not null check (year >= 2000 and year <= 2100),
  month integer not null check (month >= 1 and month <= 12),
  title text not null check (char_length(trim(title)) > 0 and char_length(title) <= 80),
  spine_color text not null default '#B85D43',
  spine_pattern text not null default 'linen'
    check (spine_pattern in ('linen', 'stripes', 'dots', 'ribbon')),
  favorite_quote text not null default '' check (char_length(favorite_quote) <= 280),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, year, month)
);

create index if not exists idx_memory_books_user_year
  on public.memory_books (user_id, year desc, month asc);

alter table public.memory_books enable row level security;

drop policy if exists "memory_books_select_own" on public.memory_books;
create policy "memory_books_select_own" on public.memory_books
  for select using (auth.uid() = user_id);

drop policy if exists "memory_books_insert_own" on public.memory_books;
create policy "memory_books_insert_own" on public.memory_books
  for insert with check (auth.uid() = user_id);

drop policy if exists "memory_books_update_own" on public.memory_books;
create policy "memory_books_update_own" on public.memory_books
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "memory_books_delete_own" on public.memory_books;
create policy "memory_books_delete_own" on public.memory_books
  for delete using (auth.uid() = user_id);

-- 2. MEMORY DAYS (Calendar Date Entries inside a Monthly Book)
create table if not exists public.memory_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid not null references public.memory_books(id) on delete cascade,
  memory_date date not null,
  accent_color text not null default '#B85D43',
  sticker_key text not null default '',
  frame_style text not null default 'instant_print'
    check (frame_style in ('instant_print', 'postage_stamp', 'clean_minimal')),
  caption text not null default '' check (char_length(caption) <= 280),
  is_favorite boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, memory_date)
);

create index if not exists idx_memory_days_user_book
  on public.memory_days (user_id, book_id, memory_date asc);

alter table public.memory_days enable row level security;

drop policy if exists "memory_days_select_own" on public.memory_days;
create policy "memory_days_select_own" on public.memory_days
  for select using (auth.uid() = user_id);

drop policy if exists "memory_days_insert_own" on public.memory_days;
create policy "memory_days_insert_own" on public.memory_days
  for insert with check (auth.uid() = user_id);

drop policy if exists "memory_days_update_own" on public.memory_days;
create policy "memory_days_update_own" on public.memory_days
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "memory_days_delete_own" on public.memory_days;
create policy "memory_days_delete_own" on public.memory_days
  for delete using (auth.uid() = user_id);

-- 3. MEMORY PHOTOS (Max 5 EXIF-stripped WebP Photos/Day — R-47)
create table if not exists public.memory_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day_id uuid not null references public.memory_days(id) on delete cascade,
  storage_key text not null,
  thumb_key text not null,
  width integer not null check (width > 0 and width <= 4096),
  height integer not null check (height > 0 and height <= 4096),
  byte_size integer not null check (byte_size > 0 and byte_size <= 512000),
  sort_order integer not null default 0 check (sort_order >= 0 and sort_order <= 4),
  created_at timestamptz not null default now(),
  unique (day_id, sort_order)
);

create index if not exists idx_memory_photos_user_day
  on public.memory_photos (user_id, day_id, sort_order asc);

alter table public.memory_photos enable row level security;

drop policy if exists "memory_photos_select_own" on public.memory_photos;
create policy "memory_photos_select_own" on public.memory_photos
  for select using (auth.uid() = user_id);

drop policy if exists "memory_photos_insert_own" on public.memory_photos;
create policy "memory_photos_insert_own" on public.memory_photos
  for insert with check (auth.uid() = user_id);

drop policy if exists "memory_photos_update_own" on public.memory_photos;
create policy "memory_photos_update_own" on public.memory_photos
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "memory_photos_delete_own" on public.memory_photos;
create policy "memory_photos_delete_own" on public.memory_photos
  for delete using (auth.uid() = user_id);

-- 4. PRIVATE SUPABASE STORAGE BUCKET: memories (Per-User Folder RLS, WebP only, <= 500 KB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('memories', 'memories', false, 524288, array['image/webp'])
on conflict (id) do update
set
  public = false,
  file_size_limit = 524288,
  allowed_mime_types = array['image/webp'];

drop policy if exists "memories_bucket_select_own" on storage.objects;
create policy "memories_bucket_select_own" on storage.objects
  for select to authenticated
  using (bucket_id = 'memories' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "memories_bucket_insert_own" on storage.objects;
create policy "memories_bucket_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'memories' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "memories_bucket_update_own" on storage.objects;
create policy "memories_bucket_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'memories' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'memories' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "memories_bucket_delete_own" on storage.objects;
create policy "memories_bucket_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'memories' and (storage.foldername(name))[1] = auth.uid()::text);
