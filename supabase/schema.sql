-- Chestlist Supabase Schema & Row-Level Security Baseline (v4.0 Phase A)
-- For incremental upgrades on an existing Supabase project, run the sequential SQL
-- files inside supabase/migrations/ (0001 and 0002) in order.

create extension if not exists pgcrypto;

-- 1. PROFILES (ADR-006: Diary PIN hashes live strictly in server-only notes_security)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  theme text not null default 'sand-terracotta',
  color_mode text not null default 'light',
  discrete_mode boolean not null default false,
  show_finance_on_calendar boolean not null default true,
  use_subcategories boolean not null default true,
  auto_read_mood_on_save boolean not null default true,
  spending_style text,
  song_language text not null default 'Mixed',
  timezone text not null default 'Asia/Manila',
  weekly_budget_centavos bigint not null default 500000,
  category_limits jsonb not null default '{}'::jsonb,
  song_feedback jsonb not null default '[]'::jsonb,
  recorded_reference_numbers jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

alter table public.profiles enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- 2. ACCOUNTS (ADR-007 / C4: Manual only, last4 max 4 digits — never full account_number)
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  nickname text,
  type text not null,
  opening_balance_centavos bigint not null default 0,
  last4 text,
  card_color text default '#F3DFD8',
  text_color text default '#2B211E',
  icon text,
  last_confirmed_date text,
  is_archived boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.accounts enable row level security;

drop policy if exists "Users can manage own accounts" on public.accounts;
create policy "Users can manage own accounts" on public.accounts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3. TRANSACTIONS (Unified Ledger Source of Truth — R-36)
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete cascade,
  type text not null,
  direction text not null,
  amount_centavos bigint not null,
  description text not null,
  merchant text,
  category text,
  external_ref text,
  source text,
  tags text[],
  note text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

alter table public.transactions enable row level security;

drop policy if exists "Users can manage own transactions" on public.transactions;
create policy "Users can manage own transactions" on public.transactions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 5. SAVINGS GOALS & GOAL DEPOSITS
create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  target_centavos bigint not null,
  start_date text not null,
  deadline text not null,
  backing_account text not null,
  container_skin text not null default 'glass jar',
  is_completed boolean not null default false,
  note text,
  emoji text,
  created_at bigint not null
);

alter table public.savings_goals enable row level security;

drop policy if exists "Users can manage own savings goals" on public.savings_goals;
create policy "Users can manage own savings goals" on public.savings_goals
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.goal_deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_id uuid not null references public.savings_goals(id) on delete cascade,
  amount_centavos bigint not null,
  date text not null,
  from_account text,
  created_at bigint not null
);

alter table public.goal_deposits enable row level security;

drop policy if exists "Users can manage own goal deposits" on public.goal_deposits;
create policy "Users can manage own goal deposits" on public.goal_deposits
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 6. DEBTS & DEBT PAYMENTS
create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  creditor text,
  type text not null,
  total_centavos bigint not null,
  due_date text not null,
  due_time text,
  reminders_enabled boolean not null default true,
  notes text,
  is_archived boolean not null default false,
  was_completed boolean not null default false,
  created_at bigint not null
);

alter table public.debts enable row level security;

drop policy if exists "Users can manage own debts" on public.debts;
create policy "Users can manage own debts" on public.debts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  debt_id uuid not null references public.debts(id) on delete cascade,
  amount_centavos bigint not null,
  date text not null,
  time text,
  channel text not null default 'GCash',
  paid_from_account text,
  created_at bigint not null
);

alter table public.debt_payments enable row level security;

drop policy if exists "Users can manage own debt payments" on public.debt_payments;
create policy "Users can manage own debt payments" on public.debt_payments
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 7. CHECKLIST ITEMS
create table if not exists public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  category text not null default 'General',
  status text not null default 'Not started',
  was_started_before boolean not null default false,
  completed boolean not null default false,
  due_date text,
  completed_at bigint,
  sort_order integer not null default 0,
  created_at bigint not null
);

alter table public.checklist_items enable row level security;

drop policy if exists "Users can manage own checklist items" on public.checklist_items;
create policy "Users can manage own checklist items" on public.checklist_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 8. DIARY ENTRIES
create table if not exists public.diary_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  date text not null,
  formatted_date text,
  content text not null,
  word_count integer not null default 0,
  mood text not null default 'Calm',
  mood_source text not null default 'auto',
  location text,
  stickers jsonb not null default '[]'::jsonb,
  attached_song jsonb,
  created_at bigint not null,
  updated_at bigint not null
);

alter table public.diary_entries enable row level security;

-- Server-only: the encrypted, PIN-gated Diary is accessed exclusively through the
-- Express server (service role). No browser policies on purpose.
drop policy if exists "Users can manage own diary entries" on public.diary_entries;
revoke all on table public.diary_entries from anon, authenticated;
