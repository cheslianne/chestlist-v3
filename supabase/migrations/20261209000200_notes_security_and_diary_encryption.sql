-- =============================================================================
-- Migration 0002: Server-Verified Diary PIN & Field-Level AES-256-GCM Encryption
-- ADR-006 / SECURITY.md — Service-role-only PIN tables & encrypted diary body
-- =============================================================================

-- 1. SERVER-ONLY NOTES SECURITY TABLE (RLS enabled, ZERO client policies)
--    Readable and writable strictly by the Express backend using SUPABASE_SERVICE_ROLE_KEY.
create table if not exists public.notes_security (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null default '',
  is_configured boolean not null default false,
  failed_attempts integer not null default 0,
  lockout_level integer not null default 0,
  locked_until timestamptz,
  pin_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.notes_security enable row level security;
revoke all on table public.notes_security from anon, authenticated;

-- 2. SERVER-ONLY NOTES UNLOCK SESSIONS (10-minute sliding HttpOnly token hashes)
create table if not exists public.notes_unlock_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  last_activity_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notes_unlock_sessions_user_active
  on public.notes_unlock_sessions (user_id, expires_at)
  where revoked_at is null;

alter table public.notes_unlock_sessions enable row level security;
revoke all on table public.notes_unlock_sessions from anon, authenticated;

-- 3. ENCRYPTED DIARY BODY COLUMN (preserving existing rows cleanly during transition)
alter table public.diary_entries
  add column if not exists body_ciphertext text,
  add column if not exists detected_language text,
  add column if not exists ai_summary text,
  add column if not exists ai_energy text,
  add column if not exists ai_themes text[],
  add column if not exists analyzed_hash text,
  add column if not exists deleted_at timestamptz;

alter table public.diary_entries
  alter column content set default '';

-- 4. REMOVE CLIENT-EXPOSED PIN COLUMNS FROM PROFILES (ADR-006)
alter table public.profiles
  drop column if exists notes_pin_hash,
  drop column if exists notes_pin_configured,
  drop column if exists notes_pin_failed_attempts,
  drop column if exists notes_pin_locked_until,
  drop column if exists notes_pin_lockout_level;
