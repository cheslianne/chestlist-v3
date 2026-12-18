-- ADR-059: per-account daily usage counters (AI helps), server-only.
-- RLS is enabled in this same migration; there are no client policies, so only the
-- service role (the API) can read or change counts.

create table if not exists public.usage_counters (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('ai')),
  count integer not null default 0 check (count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, day, kind)
);

alter table public.usage_counters enable row level security;
revoke all on public.usage_counters from anon, authenticated;

-- Counts one use if the account is still under its daily limit, in a single atomic step.
-- Returns the count after this call, or -1 when the limit was already reached.
create or replace function public.consume_usage(
  p_user_id uuid,
  p_day date,
  p_kind text,
  p_limit integer
) returns integer
language plpgsql
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.usage_counters as u (user_id, day, kind, count, updated_at)
  values (p_user_id, p_day, p_kind, 1, now())
  on conflict (user_id, day, kind)
  do update set count = u.count + 1, updated_at = now()
    where u.count < p_limit
  returning u.count into v_count;

  if v_count is null then
    return -1;
  end if;
  return v_count;
end;
$$;

revoke all on function public.consume_usage(uuid, date, text, integer) from public, anon, authenticated;
grant execute on function public.consume_usage(uuid, date, text, integer) to service_role;
