-- =============================================================================
-- First-use setup (ADR-040): remember when setup was finished or skipped, and the
-- daily water goal used for new days. Adds two columns to profiles; profiles keeps
-- its existing row-level security (each user reads and updates only their own row).
-- =============================================================================

alter table public.profiles
  add column if not exists setup_completed_at timestamptz,
  add column if not exists water_goal_cups smallint not null default 8;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_water_goal_cups_range'
  ) then
    alter table public.profiles
      add constraint profiles_water_goal_cups_range check (water_goal_cups between 1 and 20);
  end if;
end $$;
