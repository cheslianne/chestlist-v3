-- =============================================================================
-- CHESTLIST v4.0 — Phase D Migration
-- Compact Focus Timer, Warm Dark Mode Preferences, .ics Deduplication,
-- & Tier 2 Infinix Android Health Sync Webhook Tokens (ADR-015, ADR-018, ADR-022, ADR-025)
-- =============================================================================

-- 1. Profile color_mode (Warm Dark Mode) & swappable habit tree style
alter table public.profiles
  add column if not exists color_mode text not null default 'light'
    check (color_mode in ('light', 'dark'));

alter table public.profiles
  add column if not exists icon_pack_tree text not null default 'botanical'
    check (icon_pack_tree in ('botanical', 'sakura', 'pine'));

-- 2. Focus Sessions (Compact Optional Focus Timer inside Planner -> Today, ADR-015)
create table if not exists public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_date date not null,
  time_block_id uuid references public.time_blocks(id) on delete set null,
  task_id uuid references public.tasks(id) on delete set null,
  label text not null default 'Focus block'
    check (char_length(trim(label)) > 0 and char_length(label) <= 140),
  duration_seconds integer not null check (duration_seconds > 0 and duration_seconds <= 14400),
  started_at timestamptz not null default now(),
  ended_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_focus_sessions_user_date
  on public.focus_sessions (user_id, session_date desc, created_at desc);

alter table public.focus_sessions enable row level security;

drop policy if exists "focus_sessions_select_own" on public.focus_sessions;
create policy "focus_sessions_select_own" on public.focus_sessions
  for select using (auth.uid() = user_id);

drop policy if exists "focus_sessions_insert_own" on public.focus_sessions;
create policy "focus_sessions_insert_own" on public.focus_sessions
  for insert with check (auth.uid() = user_id);

drop policy if exists "focus_sessions_update_own" on public.focus_sessions;
create policy "focus_sessions_update_own" on public.focus_sessions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "focus_sessions_delete_own" on public.focus_sessions;
create policy "focus_sessions_delete_own" on public.focus_sessions
  for delete using (auth.uid() = user_id);

-- 3. Idempotent .ics Calendar Import deduplication index (ADR-022)
create unique index if not exists idx_time_blocks_user_date_ics_uid
  on public.time_blocks (user_id, plan_date, external_ics_uid)
  where external_ics_uid is not null;

-- 4. Service-role-only Android Health Sync Webhook Tokens (Tier 2 — ADR-018, SECURITY.md §3)
-- Stores ONLY the SHA-256 hash of each user's personal sync token (never plaintext).
-- Zero client access: strictly revoked from anon and authenticated roles.
create table if not exists public.health_sync_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token_hash text not null unique,
  token_prefix text not null,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists idx_health_sync_tokens_hash
  on public.health_sync_tokens (token_hash)
  where revoked_at is null;

alter table public.health_sync_tokens enable row level security;

-- Explicitly block all direct PostgREST/client access; Express server uses service-role only.
revoke all on public.health_sync_tokens from anon, authenticated;
