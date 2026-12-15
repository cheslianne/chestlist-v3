-- =============================================================================
-- CHESTLIST — Letter to future me (ADR-032)
-- One letter per user per year, AES-256-GCM encrypted. The server refuses to return the
-- text before opens_on (December 1 of that year, Asia/Manila). Server-only table.
-- =============================================================================
create table if not exists public.future_letters (
  user_id uuid not null references auth.users(id) on delete cascade,
  year integer not null check (year between 2020 and 2100),
  body_ciphertext text not null,
  written_on date not null,
  opens_on date not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, year),
  check (opens_on >= written_on)
);

alter table public.future_letters enable row level security;
revoke all on table public.future_letters from anon, authenticated;
