-- Migration: AI Taste & Learning Profile on public.profiles
-- Lets users feed favorite artists, genres, songs, vibes to avoid, and personal context
-- so Chestlist AI adapts diary song recommendations, diary mood reflections, and day coaching.

alter table public.profiles
  add column if not exists ai_taste_profile jsonb not null default '{}'::jsonb;
