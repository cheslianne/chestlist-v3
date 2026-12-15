-- =============================================================================
-- CHESTLIST — Focus timer labels (ADR-031)
-- What a focus session was for: studies, work or learning. Older sessions stay null.
-- =============================================================================
alter table public.focus_sessions
  add column if not exists category text
    check (category is null or category in ('studies', 'work', 'learning'));

create index if not exists idx_focus_sessions_user_category_date
  on public.focus_sessions (user_id, category, session_date);
