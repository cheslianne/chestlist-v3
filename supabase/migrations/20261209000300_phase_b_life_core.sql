-- =============================================================================
-- Migration 0003: Phase B — Life Core (Planner, Sunday Reset, Energy & Cycle)
-- Enforces strict per-user RLS in the same migration (DATABASE.md §1, §3.3, §3.5)
-- RA 10173 Sensitive Personal Information safeguards for Cycle & Sleep data
-- =============================================================================

-- 1. PROJECTS (Planner Project Manager — 6 Areas of Life)
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0 and char_length(title) <= 140),
  life_area text not null default 'growth'
    check (life_area in ('finances', 'career', 'growth', 'health', 'relationships', 'home')),
  color text not null default '#B85D43',
  target_date date,
  status text not null default 'active'
    check (status in ('active', 'completed', 'archived')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_projects_user_status
  on public.projects (user_id, status, sort_order);

alter table public.projects enable row level security;

drop policy if exists "projects_select_own" on public.projects;
create policy "projects_select_own" on public.projects
  for select using (auth.uid() = user_id);

drop policy if exists "projects_insert_own" on public.projects;
create policy "projects_insert_own" on public.projects
  for insert with check (auth.uid() = user_id);

drop policy if exists "projects_update_own" on public.projects;
create policy "projects_update_own" on public.projects
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "projects_delete_own" on public.projects;
create policy "projects_delete_own" on public.projects
  for delete using (auth.uid() = user_id);

-- 2. TASKS (Unlocked Planner Tasks & Smart Queues — separated from Diary)
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  title text not null check (char_length(trim(title)) > 0 and char_length(title) <= 220),
  category text not null default 'General',
  priority text not null default 'medium'
    check (priority in ('very_high', 'high', 'medium', 'low')),
  status text not null default 'not_started'
    check (status in ('not_started', 'in_progress', 'done')),
  was_started_before boolean not null default false,
  is_top_three boolean not null default false,
  scheduled_date date, -- NULL = Inbox
  due_date date,
  estimated_minutes integer check (estimated_minutes is null or (estimated_minutes > 0 and estimated_minutes <= 720)),
  completed_at timestamptz,
  deferred_from_week date,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_tasks_user_scheduled
  on public.tasks (user_id, scheduled_date)
  where deleted_at is null;

create index if not exists idx_tasks_user_status
  on public.tasks (user_id, status)
  where deleted_at is null;

alter table public.tasks enable row level security;

drop policy if exists "tasks_select_own" on public.tasks;
create policy "tasks_select_own" on public.tasks
  for select using (auth.uid() = user_id);

drop policy if exists "tasks_insert_own" on public.tasks;
create policy "tasks_insert_own" on public.tasks
  for insert with check (auth.uid() = user_id);

drop policy if exists "tasks_update_own" on public.tasks;
create policy "tasks_update_own" on public.tasks
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "tasks_delete_own" on public.tasks;
create policy "tasks_delete_own" on public.tasks
  for delete using (auth.uid() = user_id);

-- 3. DAILY PLANS (Affirmation, Hydration, Notes, End-of-Day Reflection)
create table if not exists public.daily_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_date date not null,
  affirmation text not null default '',
  hydration_target integer not null default 8 check (hydration_target between 1 and 20),
  hydration_cups integer not null default 0 check (hydration_cups between 0 and 20),
  daily_notes text not null default '',
  eod_win text not null default '',
  eod_gratitude text not null default '',
  eod_tomorrow_plan text not null default '',
  top_focus text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, plan_date)
);

alter table public.daily_plans enable row level security;

drop policy if exists "daily_plans_select_own" on public.daily_plans;
create policy "daily_plans_select_own" on public.daily_plans
  for select using (auth.uid() = user_id);

drop policy if exists "daily_plans_insert_own" on public.daily_plans;
create policy "daily_plans_insert_own" on public.daily_plans
  for insert with check (auth.uid() = user_id);

drop policy if exists "daily_plans_update_own" on public.daily_plans;
create policy "daily_plans_update_own" on public.daily_plans
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "daily_plans_delete_own" on public.daily_plans;
create policy "daily_plans_delete_own" on public.daily_plans
  for delete using (auth.uid() = user_id);

-- 4. TIME BLOCKS (Color-Coded Custom Daily/Weekly Schedule)
create table if not exists public.time_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_date date not null,
  task_id uuid references public.tasks(id) on delete set null,
  title text not null check (char_length(trim(title)) > 0 and char_length(title) <= 160),
  life_area text check (life_area is null or life_area in ('finances', 'career', 'growth', 'health', 'relationships', 'home')),
  priority text not null default 'medium'
    check (priority in ('very_high', 'high', 'medium', 'low')),
  start_minute integer not null check (start_minute >= 0 and start_minute <= 1439),
  end_minute integer not null check (end_minute > start_minute and end_minute <= 1440),
  color text not null default '#B85D43',
  source text not null default 'manual'
    check (source in ('manual', 'ics_import', 'ai_plan')),
  external_ics_uid text,
  is_completed boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_time_blocks_user_date
  on public.time_blocks (user_id, plan_date, start_minute);

alter table public.time_blocks enable row level security;

drop policy if exists "time_blocks_select_own" on public.time_blocks;
create policy "time_blocks_select_own" on public.time_blocks
  for select using (auth.uid() = user_id);

drop policy if exists "time_blocks_insert_own" on public.time_blocks;
create policy "time_blocks_insert_own" on public.time_blocks
  for insert with check (auth.uid() = user_id);

drop policy if exists "time_blocks_update_own" on public.time_blocks;
create policy "time_blocks_update_own" on public.time_blocks
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "time_blocks_delete_own" on public.time_blocks;
create policy "time_blocks_delete_own" on public.time_blocks
  for delete using (auth.uid() = user_id);

-- 5. WEEKLY REVIEWS (Sunday Reset & Immutable Unaccomplished History — R-38, R-39)
create table if not exists public.weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  reset_date date not null,
  status text not null default 'open' check (status in ('open', 'completed')),
  tasks_completed_count integer not null default 0,
  tasks_unaccomplished_count integer not null default 0,
  unaccomplished_items jsonb not null default '[]'::jsonb,
  habit_completion_pct numeric(5, 2) not null default 0,
  avg_sleep_minutes integer,
  top_mood text,
  total_spent_centavos bigint not null default 0,
  closing_balance_centavos bigint not null default 0,
  next_week_focus text not null default '',
  reflection_note text not null default '',
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, week_start)
);

create index if not exists idx_weekly_reviews_user_week
  on public.weekly_reviews (user_id, week_start desc);

alter table public.weekly_reviews enable row level security;

drop policy if exists "weekly_reviews_select_own" on public.weekly_reviews;
create policy "weekly_reviews_select_own" on public.weekly_reviews
  for select using (auth.uid() = user_id);

drop policy if exists "weekly_reviews_insert_own" on public.weekly_reviews;
create policy "weekly_reviews_insert_own" on public.weekly_reviews
  for insert with check (auth.uid() = user_id);

drop policy if exists "weekly_reviews_update_own" on public.weekly_reviews;
create policy "weekly_reviews_update_own" on public.weekly_reviews
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "weekly_reviews_delete_own" on public.weekly_reviews;
create policy "weekly_reviews_delete_own" on public.weekly_reviews
  for delete using (auth.uid() = user_id);

-- 6. DAILY ENERGY LOGS (Sleep, Energy Level, Mood & Weather — RA 10173 SPI)
create table if not exists public.daily_energy_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  sleep_minutes integer check (sleep_minutes is null or (sleep_minutes >= 0 and sleep_minutes <= 1440)),
  bedtime time,
  wake_time time,
  sleep_score integer check (sleep_score is null or (sleep_score >= 0 and sleep_score <= 100)),
  sleep_stages jsonb,
  resting_hr integer check (resting_hr is null or (resting_hr >= 30 and resting_hr <= 220)),
  stress_score integer check (stress_score is null or (stress_score >= 0 and stress_score <= 100)),
  steps integer check (steps is null or steps >= 0),
  energy_level text check (energy_level is null or energy_level in ('rest', '30', '50', '100')),
  recommended_capacity_minutes integer check (recommended_capacity_minutes is null or recommended_capacity_minutes >= 0),
  mood text,
  weather text,
  mood_reflection text not null default '',
  source text not null default 'manual'
    check (source in ('manual', 'huawei_screenshot', 'webhook', 'huawei_api')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, log_date)
);

create index if not exists idx_daily_energy_logs_user_date
  on public.daily_energy_logs (user_id, log_date desc);

alter table public.daily_energy_logs enable row level security;

drop policy if exists "daily_energy_logs_select_own" on public.daily_energy_logs;
create policy "daily_energy_logs_select_own" on public.daily_energy_logs
  for select using (auth.uid() = user_id);

drop policy if exists "daily_energy_logs_insert_own" on public.daily_energy_logs;
create policy "daily_energy_logs_insert_own" on public.daily_energy_logs
  for insert with check (auth.uid() = user_id);

drop policy if exists "daily_energy_logs_update_own" on public.daily_energy_logs;
create policy "daily_energy_logs_update_own" on public.daily_energy_logs
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "daily_energy_logs_delete_own" on public.daily_energy_logs;
create policy "daily_energy_logs_delete_own" on public.daily_energy_logs
  for delete using (auth.uid() = user_id);

-- 7. CYCLE SETTINGS (Opt-in Menstrual Cycle Tracking — RA 10173 SPI, ADR-020)
create table if not exists public.cycle_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tracking_enabled boolean not null default false,
  avg_cycle_length integer not null default 28 check (avg_cycle_length between 20 and 45),
  avg_period_length integer not null default 5 check (avg_period_length between 2 and 10),
  consent_accepted_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.cycle_settings enable row level security;

drop policy if exists "cycle_settings_select_own" on public.cycle_settings;
create policy "cycle_settings_select_own" on public.cycle_settings
  for select using (auth.uid() = user_id);

drop policy if exists "cycle_settings_insert_own" on public.cycle_settings;
create policy "cycle_settings_insert_own" on public.cycle_settings
  for insert with check (auth.uid() = user_id);

drop policy if exists "cycle_settings_update_own" on public.cycle_settings;
create policy "cycle_settings_update_own" on public.cycle_settings
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "cycle_settings_delete_own" on public.cycle_settings;
create policy "cycle_settings_delete_own" on public.cycle_settings
  for delete using (auth.uid() = user_id);

-- 8. CYCLE LOGS (Period dates & AES-256-GCM encrypted optional notes — RA 10173 SPI)
create table if not exists public.cycle_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start_date date not null,
  period_end_date date check (period_end_date is null or period_end_date >= period_start_date),
  notes_ciphertext text,
  created_at timestamptz not null default now(),
  unique (user_id, period_start_date)
);

create index if not exists idx_cycle_logs_user_date
  on public.cycle_logs (user_id, period_start_date desc);

alter table public.cycle_logs enable row level security;

drop policy if exists "cycle_logs_select_own" on public.cycle_logs;
create policy "cycle_logs_select_own" on public.cycle_logs
  for select using (auth.uid() = user_id);

drop policy if exists "cycle_logs_insert_own" on public.cycle_logs;
create policy "cycle_logs_insert_own" on public.cycle_logs
  for insert with check (auth.uid() = user_id);

drop policy if exists "cycle_logs_update_own" on public.cycle_logs;
create policy "cycle_logs_update_own" on public.cycle_logs
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "cycle_logs_delete_own" on public.cycle_logs;
create policy "cycle_logs_delete_own" on public.cycle_logs
  for delete using (auth.uid() = user_id);

-- 9. AI ENERGY INSIGHTS (Day Plans & 14-60 Day Personal Pattern Summaries)
create table if not exists public.ai_energy_insights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('day_plan', 'pattern_report')),
  window_start date not null,
  window_end date not null,
  payload jsonb not null default '{}'::jsonb,
  applied boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_energy_insights_user_kind
  on public.ai_energy_insights (user_id, kind, created_at desc);

alter table public.ai_energy_insights enable row level security;

drop policy if exists "ai_energy_insights_select_own" on public.ai_energy_insights;
create policy "ai_energy_insights_select_own" on public.ai_energy_insights
  for select using (auth.uid() = user_id);

drop policy if exists "ai_energy_insights_insert_own" on public.ai_energy_insights;
create policy "ai_energy_insights_insert_own" on public.ai_energy_insights
  for insert with check (auth.uid() = user_id);

drop policy if exists "ai_energy_insights_update_own" on public.ai_energy_insights;
create policy "ai_energy_insights_update_own" on public.ai_energy_insights
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "ai_energy_insights_delete_own" on public.ai_energy_insights;
create policy "ai_energy_insights_delete_own" on public.ai_energy_insights
  for delete using (auth.uid() = user_id);
