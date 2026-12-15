-- Chesty Stars for walking-streak milestones (7, 30, 100 days). Adds the 'walk_streak' reward kind.
-- Idempotency comes from the existing unique (user_id, dedupe_key) index:
-- dedupe_key = 'walk_streak:<days>:<streak start date>'.
alter table public.reward_events drop constraint if exists reward_events_kind_check;
alter table public.reward_events add constraint reward_events_kind_check
  check (kind in ('daily_checkin', 'habit_bloom', 'sunday_reset', 'savings_deposit', 'closet_unlock', 'walk_streak', 'bonus'));
