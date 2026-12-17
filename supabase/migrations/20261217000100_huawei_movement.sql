-- ADR-047: Huawei Health Kit movement, goals and cycle import.
-- Server-only tables (service role); RLS on with no client grants, like fitness_activities.

-- 1. DAILY MOVEMENT (one row per user per Manila day)
create table if not exists public.daily_movement (
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  steps integer check (steps is null or steps between 0 and 200000),
  distance_meters integer check (distance_meters is null or distance_meters between 0 and 500000),
  active_calories integer check (active_calories is null or active_calories between 0 and 20000),
  active_minutes integer check (active_minutes is null or active_minutes between 0 and 1440),
  active_hours integer check (active_hours is null or active_hours between 0 and 24),
  steps_goal integer check (steps_goal is null or steps_goal between 0 and 200000),
  active_calories_goal integer check (active_calories_goal is null or active_calories_goal between 0 and 20000),
  active_minutes_goal integer check (active_minutes_goal is null or active_minutes_goal between 0 and 1440),
  active_hours_goal integer check (active_hours_goal is null or active_hours_goal between 0 and 24),
  source text not null default 'huawei_api' check (source in ('huawei_api', 'manual')),
  updated_at timestamptz not null default now(),
  primary key (user_id, log_date)
);

alter table public.daily_movement enable row level security;
revoke all on table public.daily_movement from anon, authenticated;

-- 2. CYCLE LOG SOURCE (manual entries always win over Huawei imports)
alter table public.cycle_logs
  add column if not exists source text not null default 'manual'
  check (source in ('manual', 'huawei_api'));
