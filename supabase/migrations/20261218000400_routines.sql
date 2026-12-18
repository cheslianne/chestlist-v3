-- ADR-056: Planner routines (Morning, Night, or her own) with checklist items ticked per day.
-- RLS is enabled with owner-only policies in this same migration for all three tables.

create table if not exists public.routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  icon text not null default 'sun' check (char_length(icon) between 1 and 24),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists routines_user_idx on public.routines (user_id, sort_order);

create table if not exists public.routine_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  routine_id uuid not null references public.routines(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists routine_items_routine_idx on public.routine_items (routine_id, sort_order);

create table if not exists public.routine_item_checks (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id uuid not null references public.routine_items(id) on delete cascade,
  check_date date not null,
  created_at timestamptz not null default now(),
  primary key (item_id, check_date)
);
create index if not exists routine_item_checks_user_date_idx on public.routine_item_checks (user_id, check_date);

alter table public.routines enable row level security;
alter table public.routine_items enable row level security;
alter table public.routine_item_checks enable row level security;

drop policy if exists "routines_own" on public.routines;
create policy "routines_own" on public.routines
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "routine_items_own" on public.routine_items;
create policy "routine_items_own" on public.routine_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "routine_item_checks_own" on public.routine_item_checks;
create policy "routine_item_checks_own" on public.routine_item_checks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
