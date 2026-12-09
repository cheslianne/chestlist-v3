-- =============================================================================
-- CHESTLIST v4.0 — Phase F Migration
-- Tier 3 Direct Huawei Health Kit Cloud OAuth (ADR-018)
-- & Chesty Companion, Append-Only Stars Ledger & Closet (R-32..R-34)
-- =============================================================================

-- 1. HEALTH INTEGRATIONS (Service-Role ONLY — Zero Client RLS, RA 10173 SPI)
-- Stores AES-256-GCM encrypted Huawei Health Kit OAuth access & refresh tokens.
create table if not exists public.health_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('huawei_health', 'webhook')),
  status text not null default 'disconnected'
    check (status in ('connected', 'reconnect_required', 'disconnected')),
  access_token_ciphertext text,
  refresh_token_ciphertext text,
  token_expires_at timestamptz,
  scopes text[] not null default '{}',
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists idx_health_integrations_user_provider
  on public.health_integrations (user_id, provider);

alter table public.health_integrations enable row level security;

-- Explicitly block all direct PostgREST/client access; Express server uses service-role only.
revoke all on public.health_integrations from anon, authenticated;

-- 2. CHESTY COMPANION PROFILE (R-32 — Independent of Daily Checklist Companion)
create table if not exists public.companion (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null default 'Chesty'
    check (char_length(trim(name)) > 0 and char_length(name) <= 32),
  current_streak integer not null default 0 check (current_streak >= 0),
  best_streak integer not null default 0 check (best_streak >= 0),
  last_checkin_date date,
  equipped_hat text,
  equipped_accessory text,
  equipped_aura text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.companion enable row level security;

drop policy if exists "companion_select_own" on public.companion;
create policy "companion_select_own" on public.companion
  for select using (auth.uid() = user_id);

drop policy if exists "companion_insert_own" on public.companion;
create policy "companion_insert_own" on public.companion
  for insert with check (auth.uid() = user_id);

drop policy if exists "companion_update_own" on public.companion;
create policy "companion_update_own" on public.companion
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3. APPEND-ONLY STARS LEDGER (R-33 — Single Source of Truth for Stars Balance & Evolution)
create table if not exists public.reward_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null
    check (kind in ('daily_checkin', 'habit_bloom', 'sunday_reset', 'savings_deposit', 'closet_unlock', 'bonus')),
  delta_stars integer not null check (delta_stars <> 0),
  label text not null check (char_length(trim(label)) > 0 and char_length(label) <= 120),
  dedupe_key text,
  created_at timestamptz not null default now()
);

create index if not exists idx_reward_events_user_created
  on public.reward_events (user_id, created_at desc);

create unique index if not exists idx_reward_events_user_dedupe
  on public.reward_events (user_id, dedupe_key)
  where dedupe_key is not null;

alter table public.reward_events enable row level security;

drop policy if exists "reward_events_select_own" on public.reward_events;
create policy "reward_events_select_own" on public.reward_events
  for select using (auth.uid() = user_id);

-- Only the verified Express server (service-role) appends reward_events; drop any client insert policy.
drop policy if exists "reward_events_insert_own" on public.reward_events;

-- 4. CLOSET CATALOG & USER INVENTORY (R-34)
create table if not exists public.closet_items (
  id text primary key,
  slot text not null check (slot in ('hat', 'accessory', 'aura')),
  label text not null,
  description text not null default '',
  cost_stars integer not null check (cost_stars >= 0),
  sort_order integer not null default 0
);

alter table public.closet_items enable row level security;

drop policy if exists "closet_items_read_all" on public.closet_items;
create policy "closet_items_read_all" on public.closet_items
  for select to authenticated using (true);

insert into public.closet_items (id, slot, label, description, cost_stars, sort_order) values
  ('hat-beret', 'hat', 'Terracotta Beret', 'A warm matte artist beret for calm mornings.', 0, 1),
  ('hat-sprout', 'hat', 'Leaf Sprout', 'A little green sprout cheering your daily habits.', 25, 2),
  ('hat-sakura', 'hat', 'Sakura Bow', 'Soft cherry blossom ribbon.', 45, 3),
  ('hat-crown', 'hat', 'Golden Crown', 'Tiny celebration crown for steady streaks.', 80, 4),
  ('acc-glasses', 'accessory', 'Study Glasses', 'Round warm espresso reading frames.', 20, 5),
  ('acc-scarf', 'accessory', 'Cozy Scarf', 'Knitted sage scarf for rainy afternoons.', 35, 6),
  ('acc-coffee', 'accessory', 'Iced Coffee', 'A tiny desk latte beside Chesty.', 50, 7),
  ('aura-warm', 'aura', 'Warm Hearth', 'Soft terracotta morning glow behind Chesty.', 15, 8),
  ('aura-stars', 'aura', 'Starlight Dust', 'Gentle twinkling stars around Chesty.', 60, 9)
on conflict (id) do update
set
  slot = excluded.slot,
  label = excluded.label,
  description = excluded.description,
  cost_stars = excluded.cost_stars,
  sort_order = excluded.sort_order;

create table if not exists public.user_inventory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null references public.closet_items(id) on delete cascade,
  unlocked_at timestamptz not null default now(),
  unique (user_id, item_id)
);

alter table public.user_inventory enable row level security;

drop policy if exists "user_inventory_select_own" on public.user_inventory;
create policy "user_inventory_select_own" on public.user_inventory
  for select using (auth.uid() = user_id);

-- Only the verified Express server (service-role) grants Closet unlocks after ledger verification.
drop policy if exists "user_inventory_insert_own" on public.user_inventory;
