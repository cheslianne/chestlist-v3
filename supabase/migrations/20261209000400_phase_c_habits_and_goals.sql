-- =============================================================================
-- Migration 0004: Phase C — Habits & Growing Forest, Life Compass, Goals,
-- Word of the Year, and Finance Parity Support Tables
-- Strict per-user RLS enabled in the same migration (DATABASE.md §1, §3.4, §3.6)
-- =============================================================================

-- 1. HABITS (Daily / Weekly / Monthly / Yearly + Goal-Based Streaks)
create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0 and char_length(title) <= 140),
  cadence text not null default 'daily'
    check (cadence in ('daily', 'weekly', 'monthly', 'yearly')),
  weekly_goal_count integer not null default 5 check (weekly_goal_count between 1 and 7),
  life_area text not null default 'growth'
    check (life_area in ('finances', 'career', 'growth', 'health', 'relationships', 'home')),
  icon text not null default 'sprout',
  color text not null default '#6D8C54',
  is_archived boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_habits_user_cadence
  on public.habits (user_id, cadence, is_archived, sort_order);

alter table public.habits enable row level security;

drop policy if exists "habits_select_own" on public.habits;
create policy "habits_select_own" on public.habits
  for select using (auth.uid() = user_id);

drop policy if exists "habits_insert_own" on public.habits;
create policy "habits_insert_own" on public.habits
  for insert with check (auth.uid() = user_id);

drop policy if exists "habits_update_own" on public.habits;
create policy "habits_update_own" on public.habits
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "habits_delete_own" on public.habits;
create policy "habits_delete_own" on public.habits
  for delete using (auth.uid() = user_id);

-- 2. HABIT LOGS (1-Click Ticks + Optional Habit Time Tracking)
create table if not exists public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  habit_id uuid not null references public.habits(id) on delete cascade,
  log_date date not null,
  completed boolean not null default true,
  duration_minutes integer check (duration_minutes is null or (duration_minutes >= 0 and duration_minutes <= 1440)),
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (habit_id, log_date)
);

create index if not exists idx_habit_logs_user_date
  on public.habit_logs (user_id, log_date desc);

create index if not exists idx_habit_logs_habit_date
  on public.habit_logs (habit_id, log_date desc);

alter table public.habit_logs enable row level security;

drop policy if exists "habit_logs_select_own" on public.habit_logs;
create policy "habit_logs_select_own" on public.habit_logs
  for select using (auth.uid() = user_id);

drop policy if exists "habit_logs_insert_own" on public.habit_logs;
create policy "habit_logs_insert_own" on public.habit_logs
  for insert with check (auth.uid() = user_id);

drop policy if exists "habit_logs_update_own" on public.habit_logs;
create policy "habit_logs_update_own" on public.habit_logs
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "habit_logs_delete_own" on public.habit_logs;
create policy "habit_logs_delete_own" on public.habit_logs
  for delete using (auth.uid() = user_id);

-- 3. MONTHLY LEARNINGS & REFLECTIONS
create table if not exists public.monthly_learnings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  year integer not null check (year between 2020 and 2100),
  month integer not null check (month between 1 and 12),
  learnings jsonb not null default '[]'::jsonb,
  habit_reflection text not null default '',
  mood_reflection text not null default '',
  reminders jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  unique (user_id, year, month)
);

alter table public.monthly_learnings enable row level security;

drop policy if exists "monthly_learnings_select_own" on public.monthly_learnings;
create policy "monthly_learnings_select_own" on public.monthly_learnings
  for select using (auth.uid() = user_id);

drop policy if exists "monthly_learnings_insert_own" on public.monthly_learnings;
create policy "monthly_learnings_insert_own" on public.monthly_learnings
  for insert with check (auth.uid() = user_id);

drop policy if exists "monthly_learnings_update_own" on public.monthly_learnings;
create policy "monthly_learnings_update_own" on public.monthly_learnings
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "monthly_learnings_delete_own" on public.monthly_learnings;
create policy "monthly_learnings_delete_own" on public.monthly_learnings
  for delete using (auth.uid() = user_id);

-- 4. LIFE COMPASS ITEMS (6 Areas of Life x 5 Dimensions)
create table if not exists public.life_compass_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  life_area text not null
    check (life_area in ('finances', 'career', 'growth', 'health', 'relationships', 'home')),
  dimension text not null
    check (dimension in ('current_reality', 'ideal_vision', 'non_negotiable', 'challenge', 'opportunity')),
  title text not null check (char_length(trim(title)) > 0 and char_length(title) <= 160),
  description text not null default '',
  icon text not null default 'compass',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_life_compass_user_area
  on public.life_compass_items (user_id, life_area, dimension);

alter table public.life_compass_items enable row level security;

drop policy if exists "life_compass_items_select_own" on public.life_compass_items;
create policy "life_compass_items_select_own" on public.life_compass_items
  for select using (auth.uid() = user_id);

drop policy if exists "life_compass_items_insert_own" on public.life_compass_items;
create policy "life_compass_items_insert_own" on public.life_compass_items
  for insert with check (auth.uid() = user_id);

drop policy if exists "life_compass_items_update_own" on public.life_compass_items;
create policy "life_compass_items_update_own" on public.life_compass_items
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "life_compass_items_delete_own" on public.life_compass_items;
create policy "life_compass_items_delete_own" on public.life_compass_items
  for delete using (auth.uid() = user_id);

-- 5. LIFE GOALS & SUB-GOALS (Monthly & Yearly across 6 Areas of Life)
create table if not exists public.life_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0 and char_length(title) <= 180),
  life_area text not null
    check (life_area in ('finances', 'career', 'growth', 'health', 'relationships', 'home')),
  year integer not null check (year between 2020 and 2100),
  month integer check (month is null or (month between 1 and 12)),
  status text not null default 'not_started'
    check (status in ('not_started', 'in_progress', 'achieved')),
  target_date date,
  created_at timestamptz not null default now()
);

create index if not exists idx_life_goals_user_year
  on public.life_goals (user_id, year, life_area);

alter table public.life_goals enable row level security;

drop policy if exists "life_goals_select_own" on public.life_goals;
create policy "life_goals_select_own" on public.life_goals
  for select using (auth.uid() = user_id);

drop policy if exists "life_goals_insert_own" on public.life_goals;
create policy "life_goals_insert_own" on public.life_goals
  for insert with check (auth.uid() = user_id);

drop policy if exists "life_goals_update_own" on public.life_goals;
create policy "life_goals_update_own" on public.life_goals
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "life_goals_delete_own" on public.life_goals;
create policy "life_goals_delete_own" on public.life_goals
  for delete using (auth.uid() = user_id);

create table if not exists public.life_subgoals (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.life_goals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0 and char_length(title) <= 180),
  completed boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_life_subgoals_goal
  on public.life_subgoals (goal_id, sort_order);

alter table public.life_subgoals enable row level security;

drop policy if exists "life_subgoals_select_own" on public.life_subgoals;
create policy "life_subgoals_select_own" on public.life_subgoals
  for select using (auth.uid() = user_id);

drop policy if exists "life_subgoals_insert_own" on public.life_subgoals;
create policy "life_subgoals_insert_own" on public.life_subgoals
  for insert with check (auth.uid() = user_id);

drop policy if exists "life_subgoals_update_own" on public.life_subgoals;
create policy "life_subgoals_update_own" on public.life_subgoals
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "life_subgoals_delete_own" on public.life_subgoals;
create policy "life_subgoals_delete_own" on public.life_subgoals
  for delete using (auth.uid() = user_id);

-- 6. WORD OF THE YEAR & YEARLY FOCUS (Vision Board Year Intentions)
create table if not exists public.vision_board_years (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  year integer not null check (year between 2020 and 2100),
  word_of_year text not null default '',
  yearly_focus text not null default '',
  big_vision jsonb not null default '[]'::jsonb,
  non_negotiables jsonb not null default '[]'::jsonb,
  gratitude_intentions jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  unique (user_id, year)
);

alter table public.vision_board_years enable row level security;

drop policy if exists "vision_board_years_select_own" on public.vision_board_years;
create policy "vision_board_years_select_own" on public.vision_board_years
  for select using (auth.uid() = user_id);

drop policy if exists "vision_board_years_insert_own" on public.vision_board_years;
create policy "vision_board_years_insert_own" on public.vision_board_years
  for insert with check (auth.uid() = user_id);

drop policy if exists "vision_board_years_update_own" on public.vision_board_years;
create policy "vision_board_years_update_own" on public.vision_board_years
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "vision_board_years_delete_own" on public.vision_board_years;
create policy "vision_board_years_delete_own" on public.vision_board_years
  for delete using (auth.uid() = user_id);

-- 7. CALM RESET SNAPSHOTS (R-29)
create table if not exists public.calm_reset_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_calm_reset_snapshots_user
  on public.calm_reset_snapshots (user_id, created_at desc);

alter table public.calm_reset_snapshots enable row level security;

drop policy if exists "calm_reset_snapshots_select_own" on public.calm_reset_snapshots;
create policy "calm_reset_snapshots_select_own" on public.calm_reset_snapshots
  for select using (auth.uid() = user_id);

drop policy if exists "calm_reset_snapshots_insert_own" on public.calm_reset_snapshots;
create policy "calm_reset_snapshots_insert_own" on public.calm_reset_snapshots
  for insert with check (auth.uid() = user_id);
