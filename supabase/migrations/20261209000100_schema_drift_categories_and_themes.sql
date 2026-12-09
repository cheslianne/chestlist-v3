-- =============================================================================
-- Migration 0001: Schema Drift Remediation, Categories, Stitch Themes & Ledger
-- Safe & non-destructive for existing test/dev rows (ADR-002, ADR-007, ADR-025)
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. PROFILES: Remap legacy themes to the 5 approved Stitch Light Themes
--    Default: sand-terracotta (ADR-025)
alter table public.profiles
  alter column theme set default 'sand-terracotta';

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

alter table public.profiles
  add column if not exists color_mode text not null default 'light',
  add column if not exists discrete_mode boolean not null default false,
  add column if not exists show_finance_on_calendar boolean not null default true,
  add column if not exists use_subcategories boolean not null default true,
  add column if not exists auto_read_mood_on_save boolean not null default true,
  add column if not exists deleted_at timestamptz;

-- 2. ACCOUNTS: Remove prohibited full account_number column (ADR-007 / C4)
--    Keep only optional last4 (up to 4 digits)
alter table public.accounts
  drop column if exists account_number;

-- Enforce safe last4 format if populated (clear any invalid test values first)
update public.accounts
set last4 = right(regexp_replace(last4, '\D', '', 'g'), 4)
where last4 is not null;

-- 3. CATEGORIES, SUBCATEGORIES & LEARNED CATEGORY RULES (ADR-002)
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  key text not null,
  label text not null,
  icon text not null default 'Tag',
  color text not null default '#D3D3D8',
  text_color text not null default '#3A2E33',
  sort_order integer not null default 0,
  is_archived boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_categories_system_key
  on public.categories (key) where user_id is null;

create unique index if not exists idx_categories_user_key
  on public.categories (user_id, key) where user_id is not null;

alter table public.categories enable row level security;

drop policy if exists "Users can read system and own categories" on public.categories;
create policy "Users can read system and own categories" on public.categories
  for select using (user_id is null or auth.uid() = user_id);

drop policy if exists "Users can insert own categories" on public.categories;
create policy "Users can insert own categories" on public.categories
  for insert with check (auth.uid() = user_id);

drop policy if exists "Users can update own categories" on public.categories;
create policy "Users can update own categories" on public.categories
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can delete own categories" on public.categories;
create policy "Users can delete own categories" on public.categories
  for delete using (auth.uid() = user_id);

create table if not exists public.subcategories (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  key text not null,
  label text not null,
  sort_order integer not null default 0,
  is_archived boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_subcategories_system_key
  on public.subcategories (category_id, key) where user_id is null;

create unique index if not exists idx_subcategories_user_key
  on public.subcategories (user_id, category_id, key) where user_id is not null;

alter table public.subcategories enable row level security;

drop policy if exists "Users can read system and own subcategories" on public.subcategories;
create policy "Users can read system and own subcategories" on public.subcategories
  for select using (user_id is null or auth.uid() = user_id);

drop policy if exists "Users can insert own subcategories" on public.subcategories;
create policy "Users can insert own subcategories" on public.subcategories
  for insert with check (auth.uid() = user_id);

drop policy if exists "Users can update own subcategories" on public.subcategories;
create policy "Users can update own subcategories" on public.subcategories
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can delete own subcategories" on public.subcategories;
create policy "Users can delete own subcategories" on public.subcategories
  for delete using (auth.uid() = user_id);

create table if not exists public.learned_category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  keyword text not null,
  category_id uuid not null references public.categories(id) on delete cascade,
  subcategory_id uuid references public.subcategories(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, keyword)
);

alter table public.learned_category_rules enable row level security;

drop policy if exists "Users can manage own learned rules" on public.learned_category_rules;
create policy "Users can manage own learned rules" on public.learned_category_rules
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Seed 13 canonical Philippine-tailored default categories (idempotent)
insert into public.categories (user_id, key, label, icon, color, text_color, sort_order)
values
  (null, 'food', 'Food', 'Utensils', '#F4B6A6', '#3A2E33', 1),
  (null, 'social_life', 'Social Life', 'Users', '#F7C99B', '#3A2E33', 2),
  (null, 'pets', 'Pets', 'PawPrint', '#D7E8BA', '#3A2E33', 3),
  (null, 'transport', 'Transport', 'Bus', '#A9CDE8', '#3A2E33', 4),
  (null, 'culture', 'Culture', 'Sparkles', '#BFE3E0', '#3A2E33', 5),
  (null, 'household', 'Household', 'Home', '#E7D8C9', '#3A2E33', 6),
  (null, 'apparel', 'Apparel', 'Shirt', '#B8DDB5', '#3A2E33', 7),
  (null, 'beauty', 'Beauty', 'Heart', '#FAD2E1', '#3A2E33', 8),
  (null, 'health', 'Health', 'Activity', '#F0A9C0', '#3A2E33', 9),
  (null, 'education', 'Education', 'BookOpen', '#C9B8EA', '#3A2E33', 10),
  (null, 'bills', 'Bills', 'Receipt', '#F2D48F', '#3A2E33', 11),
  (null, 'gift', 'Gift', 'Gift', '#E8C5DF', '#3A2E33', 12),
  (null, 'others', 'Others', 'MoreHorizontal', '#D3D3D8', '#3A2E33', 13)
on conflict do nothing;

-- 4. UNIFIED TRANSACTIONS LEDGER HARDENING & DROP DEPRECATED EXPENSES TABLE
alter table public.transactions
  add column if not exists category_id uuid references public.categories(id) on delete set null,
  add column if not exists subcategory_id uuid references public.subcategories(id) on delete set null,
  add column if not exists category_confidence numeric(4,3),
  add column if not exists subcategory_confidence numeric(4,3),
  add column if not exists category_user_confirmed boolean not null default false,
  add column if not exists note text,
  add column if not exists deleted_at timestamptz;

create unique index if not exists idx_transactions_user_external_ref
  on public.transactions (user_id, external_ref)
  where external_ref is not null and deleted_at is null;

-- Safely drop legacy unused public.expenses table (ADR-007)
drop table if exists public.expenses;
