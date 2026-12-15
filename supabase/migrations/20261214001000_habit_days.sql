-- =============================================================================
-- Habit pick days (ADR-041): a daily habit can be due only on chosen weekdays
-- (0 = Sunday … 6 = Saturday). Null means every day, so existing habits are unchanged.
-- habits keeps its existing row-level security.
-- =============================================================================

alter table public.habits
  add column if not exists days_of_week smallint[];

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'habits_days_of_week_valid') then
    alter table public.habits
      add constraint habits_days_of_week_valid check (
        days_of_week is null
        or (
          cardinality(days_of_week) between 1 and 7
          and days_of_week <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
        )
      );
  end if;
end $$;
