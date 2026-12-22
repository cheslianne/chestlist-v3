-- ADR-063: an Achievement can carry a proof photo, not only a link.
-- The photo is a WebP in the private `memories` bucket, in her own folder
-- (`<userId>/achievements/<achievementId>-<uuid>.webp`); only the server hands out
-- short-lived links. The existing owner-only RLS on achievements covers the new column.

alter table public.achievements
  add column if not exists proof_photo_key text
    check (proof_photo_key is null or char_length(proof_photo_key) between 10 and 200);
