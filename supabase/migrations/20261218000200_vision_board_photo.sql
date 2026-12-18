-- ADR-051: Overview vision board photo.
-- One uploaded corkboard photo per year. The image lives in the existing private
-- `memories` bucket under <user_id>/vision/ (that bucket's per-user folder policies
-- already apply); this column only remembers which object is current.
-- vision_board_years already has RLS enabled with owner-only policies.

alter table public.vision_board_years
  add column if not exists board_photo_key text
    check (board_photo_key is null or board_photo_key ~ '^[0-9a-f-]{36}/vision/[0-9]{4}-[0-9a-f-]{36}\.webp$');
