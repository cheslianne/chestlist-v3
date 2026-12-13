-- =============================================================================
-- CHESTLIST — Daily check-ins (morning + night) for Trackers & Wrapped (ADR-030)
-- One row per user per Manila day. Structured answers are plain columns (for year grids and
-- Wrapped stats); free text (priorities, daily positive, song, book title) is AES-256-GCM
-- encrypted in private_ciphertext. Server-only: browser roles get no direct access.
-- Moods, crying and positives are sensitive personal information (RA 10173).
-- =============================================================================

create table if not exists public.daily_checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  -- Morning
  sleep_quality smallint check (sleep_quality between 1 and 5),
  energy smallint check (energy between 1 and 5),
  -- Night
  emotions text[] not null default '{}'
    check (
      cardinality(emotions) <= 3
      and emotions <@ array['excited', 'happy', 'sad', 'stressed', 'nervous', 'annoyed', 'bored',
                            'tired', 'productive', 'unwell', 'normal']::text[]
    ),
  cried_count smallint check (cried_count between 0 and 20),
  water_glasses smallint check (water_glasses between 0 and 30),
  screen_time_minutes smallint check (screen_time_minutes between 0 and 1440),
  habit_studied boolean,
  habit_prayed boolean,
  habit_read boolean,
  moment_friends boolean,
  moment_new_place boolean,
  moment_fast_food boolean,
  priorities_total smallint not null default 0 check (priorities_total between 0 and 3),
  priorities_done smallint not null default 0 check (priorities_done between 0 and 3),
  -- { priorities: [{text, done}], positive, song: {title, artist} | null, bookTitle }
  private_ciphertext text,
  morning_done_at timestamptz,
  night_done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, log_date),
  check (priorities_done <= priorities_total)
);

create index if not exists idx_daily_checkins_user_date
  on public.daily_checkins (user_id, log_date desc);

alter table public.daily_checkins enable row level security;
revoke all on table public.daily_checkins from anon, authenticated;
