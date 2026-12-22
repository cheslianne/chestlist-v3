-- ADR-063: Meals. A planned meal per day and slot, and a grocery list.
-- Eaten meals are not stored here: they come from Food expenses named after a slot
-- (Breakfast, Lunch, Merienda, Dinner, Midnight snack).
-- RLS is enabled with owner-only policies in this same migration for both tables.

create table if not exists public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  meal_date date not null,
  slot text not null check (slot in ('breakfast', 'lunch', 'merienda', 'dinner', 'midnight_snack')),
  title text not null check (char_length(title) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, meal_date, slot)
);
create index if not exists meal_plans_user_date_idx on public.meal_plans (user_id, meal_date);

create table if not exists public.grocery_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  price_centavos bigint not null default 0 check (price_centavos >= 0 and price_centavos <= 100000000),
  bought boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists grocery_items_user_idx on public.grocery_items (user_id, sort_order, created_at);

alter table public.meal_plans enable row level security;
alter table public.grocery_items enable row level security;

drop policy if exists "meal_plans_own" on public.meal_plans;
create policy "meal_plans_own" on public.meal_plans
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "grocery_items_own" on public.grocery_items;
create policy "grocery_items_own" on public.grocery_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Built-in "Midnight snack" under Food, so a late snack can fill its meal slot.
-- System row (user_id null), same id as the app's default list; no one can edit it.
insert into public.subcategories (id, category_id, user_id, key, label, sort_order, is_archived)
select '00000000-0000-4000-8000-000000010109'::uuid, c.id, null, 'midnight_snack', 'Midnight snack', 8, false
from public.categories c
where c.key = 'food' and c.user_id is null
on conflict (id) do nothing;
