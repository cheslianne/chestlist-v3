-- The diary is server-only (ADR-006): bodies are AES-256-GCM encrypted with
-- DIARY_ENCRYPTION_KEY and read/written by the Express server (service role) through
-- /api/v1/notes after the PIN unlock. The live database already denies browser roles
-- direct access to diary_entries; this records that state so new environments match.
-- The service role keeps full access (it bypasses RLS and is not affected).
revoke all on table public.diary_entries from anon, authenticated;
