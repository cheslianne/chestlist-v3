-- ADR-048: one shared category list for tasks, habits and time blocks (Wrapped counts by category).
-- Categories are stored by name on each row (tasks.category already is); renaming a category
-- updates those rows in the API. life_area stays separate (Life Balance wheel).

create table if not exists public.activity_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  color text not null default 'sand' check (char_length(color) between 1 and 24),
  life_area text check (
    life_area is null
    or life_area in ('finances', 'career', 'growth', 'health', 'relationships', 'home')
  ),
  sort_order integer not null default 0,
  is_archived boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists activity_categories_user_name_key
  on public.activity_categories (user_id, lower(name));

alter table public.activity_categories enable row level security;

drop policy if exists "activity_categories_select_own" on public.activity_categories;
create policy "activity_categories_select_own" on public.activity_categories
  for select using (auth.uid() = user_id);
drop policy if exists "activity_categories_insert_own" on public.activity_categories;
create policy "activity_categories_insert_own" on public.activity_categories
  for insert with check (auth.uid() = user_id);
drop policy if exists "activity_categories_update_own" on public.activity_categories;
create policy "activity_categories_update_own" on public.activity_categories
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "activity_categories_delete_own" on public.activity_categories;
create policy "activity_categories_delete_own" on public.activity_categories
  for delete using (auth.uid() = user_id);

alter table public.habits add column if not exists category text
  check (category is null or char_length(category) between 1 and 40);
alter table public.time_blocks add column if not exists category text
  check (category is null or char_length(category) between 1 and 40);
