-- =============================================================================
-- CHESTLIST — Google Calendar via Google sign-in (ADR-029)
-- Reuses calendar_feeds. For provider 'google_api', url_ciphertext holds the Google refresh token
-- (AES-256-GCM, DIARY_ENCRYPTION_KEY) and events_ciphertext holds { events, calendars }.
-- Read-only scopes only; the table stays server-only (no anon/authenticated access).
-- =============================================================================
alter table public.calendar_feeds drop constraint if exists calendar_feeds_provider_check;
alter table public.calendar_feeds
  add constraint calendar_feeds_provider_check check (provider in ('google_ical', 'google_api'));
