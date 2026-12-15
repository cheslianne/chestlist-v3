-- =============================================================================
-- Migration 0000b: Replace legacy CHECK constraints from the original v3 schema
-- Runs before 0001. Without this, 0001's theme remap fails on any existing profile,
-- and the app cannot save the 5 Stitch themes (ADR-025), the 7 song-language
-- choices, or expenses in the 13 default / custom categories (ADR-002).
-- Safe to re-run: every statement is IF EXISTS / guarded.
-- =============================================================================

-- 1. profiles.theme: legacy blush/sage/sky/lavender -> 5 Stitch themes.
--    Drop the old check, remap existing rows (0001 repeats this harmlessly), add the new check.
alter table public.profiles drop constraint if exists profiles_theme_check;

update public.profiles
set theme = case lower(coalesce(theme, ''))
  when 'blush' then 'blush-espresso'
  when 'sage' then 'pistachio-cream'
  when 'sky' then 'sand-terracotta'
  when 'lavender' then 'sakura-blossom'
  when 'sand-terracotta' then 'sand-terracotta'
  when 'blush-espresso' then 'blush-espresso'
  when 'pistachio-cream' then 'pistachio-cream'
  when 'honeybee-amber' then 'honeybee-amber'
  when 'sakura-blossom' then 'sakura-blossom'
  else 'sand-terracotta'
end;

alter table public.profiles alter column theme set default 'sand-terracotta';
alter table public.profiles
  add constraint profiles_theme_check
  check (theme in ('sand-terracotta', 'blush-espresso', 'pistachio-cream', 'honeybee-amber', 'sakura-blossom'));

-- 2. profiles.song_language: add All / Korean / Chinese / Japanese
alter table public.profiles drop constraint if exists profiles_song_language_check;
update public.profiles
set song_language = 'mixed'
where song_language is null
   or song_language not in ('all', 'mixed', 'opm', 'western', 'korean', 'chinese', 'japanese');
alter table public.profiles
  add constraint profiles_song_language_check
  check (song_language in ('all', 'mixed', 'opm', 'western', 'korean', 'chinese', 'japanese'));

-- 3. transactions.category: categories are now per-user rows (public.categories, 0001),
--    including custom ones, so a fixed list can't be enforced here. Keep it a short key.
alter table public.transactions drop constraint if exists transactions_category_check;
alter table public.transactions drop constraint if exists transactions_category_key_format;
alter table public.transactions
  add constraint transactions_category_key_format
  check (category is null or category ~ '^[a-z0-9_]{1,80}$');
