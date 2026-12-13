-- =============================================================================
-- CHESTLIST — Achievements (trophy shelf) + Cravings vs actual buys (ADR-031)
-- Both server-only (Express service role); browser roles get no direct access.
-- =============================================================================

-- 1. ACHIEVEMENTS: certificates, courses, milestones, awards
create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 120),
  kind text not null default 'milestone'
    check (kind in ('certificate', 'course', 'milestone', 'award', 'other')),
  achieved_on date not null,
  -- Optional proof link (https only, checked by the server)
  proof_url text check (proof_url is null or char_length(proof_url) <= 500),
  -- Optional note, AES-256-GCM encrypted
  note_ciphertext text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_achievements_user_date
  on public.achievements (user_id, achieved_on desc);

alter table public.achievements enable row level security;
revoke all on table public.achievements from anon, authenticated;

-- 2. CRAVINGS: things wanted → bought or resisted
create table if not exists public.cravings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item text not null check (char_length(trim(item)) between 1 and 120),
  price numeric(12, 2) not null check (price >= 0 and price <= 10000000),
  wanted_on date not null,
  status text not null default 'waiting' check (status in ('waiting', 'bought', 'resisted')),
  decided_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'waiting') = (decided_on is null))
);

create index if not exists idx_cravings_user_date
  on public.cravings (user_id, wanted_on desc);

alter table public.cravings enable row level security;
revoke all on table public.cravings from anon, authenticated;
