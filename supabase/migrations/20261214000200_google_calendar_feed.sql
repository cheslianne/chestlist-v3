-- =============================================================================
-- CHESTLIST — Google Calendar read-only feed (ADR-028)
-- One-way Google → Chestlist via the calendar's "Secret address in iCal format".
-- The secret link is a credential and event details are personal, so both are stored
-- AES-256-GCM encrypted (DIARY_ENCRYPTION_KEY). Server-only: browser roles get no access.
-- =============================================================================
create table if not exists public.calendar_feeds (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text not null default 'google_ical' check (provider in ('google_ical')),
  url_ciphertext text not null,
  events_ciphertext text,
  event_count integer not null default 0 check (event_count >= 0),
  calendar_name text check (calendar_name is null or char_length(calendar_name) <= 80),
  last_synced_at timestamptz,
  last_attempt_at timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.calendar_feeds enable row level security;
revoke all on table public.calendar_feeds from anon, authenticated;
