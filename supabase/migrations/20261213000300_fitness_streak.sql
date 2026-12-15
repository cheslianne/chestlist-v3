-- =============================================================================
-- CHESTLIST — Fitness Streak (ADR-027)
-- Recorded workouts (from the Huawei export / Health Kit) + personal daily step goal.
-- Daily step totals stay in daily_energy_logs.steps. Both tables are server-only:
-- the Express server (service role) reads/writes them; browser roles get no direct access.
-- =============================================================================

-- 1. FITNESS ACTIVITIES (recorded walks, runs, hikes, rides — no GPS tracks stored)
create table if not exists public.fitness_activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_date date not null,
  kind text not null check (kind in ('walk', 'run', 'hike', 'cycle', 'other')),
  start_at timestamptz not null,
  duration_minutes integer not null check (duration_minutes between 1 and 1440),
  distance_meters integer check (distance_meters is null or distance_meters between 0 and 500000),
  steps integer check (steps is null or steps between 0 and 200000),
  source text not null default 'huawei_export'
    check (source in ('huawei_export', 'huawei_api', 'manual')),
  external_id text not null check (char_length(external_id) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (user_id, external_id)
);

create index if not exists idx_fitness_activities_user_date
  on public.fitness_activities (user_id, activity_date desc);

alter table public.fitness_activities enable row level security;
revoke all on table public.fitness_activities from anon, authenticated;

-- 2. FITNESS SETTINGS (one row per user; absent row = default 5,000-step goal)
create table if not exists public.fitness_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  daily_step_goal integer not null default 5000 check (daily_step_goal between 1000 and 50000),
  updated_at timestamptz not null default now()
);

alter table public.fitness_settings enable row level security;
revoke all on table public.fitness_settings from anon, authenticated;
