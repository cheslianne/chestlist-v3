-- =============================================================================
-- Migration: Make public.diary_entries server-only (ADR-006 hardening)
--
-- The Diary is encrypted and PIN-gated by the Express server, which uses the
-- service-role key. The old "Users can manage own diary entries" policy still let
-- any signed-in browser session talk to this table directly, which:
--   * exposed titles, AI summaries, themes and moods without entering the PIN, and
--   * allowed writing plaintext `content` that bypassed AES-256-GCM encryption.
-- After this migration only the service role (the server) can read or write it.
-- =============================================================================

drop policy if exists "Users can manage own diary entries" on public.diary_entries;

alter table public.diary_entries enable row level security;
revoke all on table public.diary_entries from anon, authenticated;
