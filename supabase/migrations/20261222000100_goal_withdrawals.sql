-- =============================================================================
-- Migration 20261222000100: Savings withdrawals (ADR-062)
-- Adds a 'kind' to goal_deposits so a goal's history holds deposits and
-- withdrawals. Amounts stay positive (goal_deposits_amount_centavos_check);
-- a withdrawal counts as negative when a goal's saved total is summed.
-- record_goal_withdrawal_atomic takes money out of a goal in one transaction:
-- it refuses more than the goal has saved, moves the money from the goal's
-- backing account to the chosen account when they differ, and reopens a
-- completed goal that drops below its target.
-- record_goal_deposit_atomic is redefined only so its totals subtract withdrawals.
-- SECURITY INVOKER with a locked search_path, so RLS and auth.uid() still apply.
-- Existing rows are untouched: they all become kind = 'deposit' by default.
-- =============================================================================

alter table public.goal_deposits
  add column if not exists kind text not null default 'deposit';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'goal_deposits_kind_check'
      and conrelid = 'public.goal_deposits'::regclass
  ) then
    alter table public.goal_deposits
      add constraint goal_deposits_kind_check check (kind in ('deposit', 'withdrawal'));
  end if;
end;
$$;

-- Deposit RPC, unchanged except that saved totals subtract withdrawals and an
-- idempotent replay only matches an earlier deposit.
create or replace function public.record_goal_deposit_atomic(
  p_goal_id uuid,
  p_amount_centavos bigint,
  p_deposit_date text,
  p_from_account_name text default null,
  p_from_account_id uuid default null,
  p_backing_account_id uuid default null,
  p_external_ref text default null
)
returns table (
  deposit_id uuid,
  transaction_id uuid,
  total_saved_centavos bigint,
  goal_completed boolean
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_goal public.savings_goals%rowtype;
  v_existing public.goal_deposits%rowtype;
  v_now_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_occurred_at timestamptz;
  v_deposit_id uuid;
  v_tx_id uuid := null;
  v_total_saved bigint;
  v_completed boolean;
  v_first_acc uuid;
  v_second_acc uuid;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED: Authentication required.';
  end if;

  if p_amount_centavos is null or p_amount_centavos <= 0 then
    raise exception 'INVALID_AMOUNT: Deposit amount must be greater than zero centavos.';
  end if;

  -- Lock target goal row first for concurrency safety
  select *
    into v_goal
  from public.savings_goals g
  where g.id = p_goal_id
    and g.user_id = v_user_id
  for update;

  if not found then
    raise exception 'GOAL_NOT_FOUND: Savings goal does not exist.';
  end if;

  -- Idempotent replay check before inserting any rows
  if p_external_ref is not null and length(trim(p_external_ref)) > 0 then
    select *
      into v_existing
    from public.goal_deposits d
    where d.user_id = v_user_id
      and d.external_ref = p_external_ref
      and d.kind = 'deposit'
    limit 1;

    if found then
      select coalesce(sum(case when d.kind = 'withdrawal' then -d.amount_centavos else d.amount_centavos end), 0)::bigint
        into v_total_saved
      from public.goal_deposits d
      where d.goal_id = v_existing.goal_id
        and d.user_id = v_user_id;

      return query
      select v_existing.id, v_existing.transaction_id, v_total_saved, (v_total_saved >= v_goal.target_centavos);
      return;
    end if;
  end if;

  v_occurred_at := ((p_deposit_date || ' 12:00:00')::timestamp at time zone 'Asia/Manila');

  -- Record a cross-account transfer only when distinct source & backing accounts exist
  if p_from_account_id is not null
     and p_backing_account_id is not null
     and p_from_account_id <> p_backing_account_id then
    -- Lock accounts in deterministic UUID order to prevent deadlocks
    v_first_acc := least(p_from_account_id, p_backing_account_id);
    v_second_acc := greatest(p_from_account_id, p_backing_account_id);

    perform 1 from public.accounts a where a.id = v_first_acc and a.user_id = v_user_id for update;
    if not found then
      raise exception 'ACCOUNT_NOT_FOUND: Account does not exist.';
    end if;
    perform 1 from public.accounts a where a.id = v_second_acc and a.user_id = v_user_id for update;
    if not found then
      raise exception 'ACCOUNT_NOT_FOUND: Account does not exist.';
    end if;

    insert into public.transactions (
      user_id,
      account_id,
      to_account_id,
      type,
      direction,
      amount_centavos,
      description,
      category,
      external_ref,
      source,
      occurred_at
    )
    values (
      v_user_id,
      p_from_account_id,
      p_backing_account_id,
      'transfer',
      null,
      p_amount_centavos,
      'Savings transfer: ' || v_goal.title,
      'others',
      p_external_ref,
      'system',
      v_occurred_at
    )
    returning id into v_tx_id;
  end if;

  insert into public.goal_deposits (
    user_id,
    goal_id,
    amount_centavos,
    date,
    from_account,
    transaction_id,
    external_ref,
    created_at
  )
  values (
    v_user_id,
    p_goal_id,
    p_amount_centavos,
    p_deposit_date,
    coalesce(p_from_account_name, v_goal.backing_account),
    v_tx_id,
    nullif(trim(coalesce(p_external_ref, '')), ''),
    v_now_ms
  )
  returning id into v_deposit_id;

  select coalesce(sum(case when d.kind = 'withdrawal' then -d.amount_centavos else d.amount_centavos end), 0)::bigint
    into v_total_saved
  from public.goal_deposits d
  where d.goal_id = p_goal_id
    and d.user_id = v_user_id;

  v_completed := v_total_saved >= v_goal.target_centavos;

  if v_completed and not v_goal.is_completed then
    update public.savings_goals
    set is_completed = true
    where id = p_goal_id
      and user_id = v_user_id;
  end if;

  return query
  select v_deposit_id, v_tx_id, v_total_saved, v_completed;
end;
$$;

-- Atomic savings withdrawal (R-12, R-36)
create or replace function public.record_goal_withdrawal_atomic(
  p_goal_id uuid,
  p_amount_centavos bigint,
  p_withdrawal_date text,
  p_to_account_name text default null,
  p_to_account_id uuid default null,
  p_backing_account_id uuid default null,
  p_external_ref text default null
)
returns table (
  withdrawal_id uuid,
  transaction_id uuid,
  total_saved_centavos bigint,
  goal_completed boolean
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_goal public.savings_goals%rowtype;
  v_existing public.goal_deposits%rowtype;
  v_now_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_occurred_at timestamptz;
  v_withdrawal_id uuid;
  v_tx_id uuid := null;
  v_saved_before bigint;
  v_total_saved bigint;
  v_completed boolean;
  v_first_acc uuid;
  v_second_acc uuid;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED: Authentication required.';
  end if;

  if p_amount_centavos is null or p_amount_centavos <= 0 then
    raise exception 'INVALID_AMOUNT: Withdrawal amount must be greater than zero centavos.';
  end if;

  select *
    into v_goal
  from public.savings_goals g
  where g.id = p_goal_id
    and g.user_id = v_user_id
  for update;

  if not found then
    raise exception 'GOAL_NOT_FOUND: Savings goal does not exist.';
  end if;

  if p_external_ref is not null and length(trim(p_external_ref)) > 0 then
    select *
      into v_existing
    from public.goal_deposits d
    where d.user_id = v_user_id
      and d.external_ref = p_external_ref
      and d.kind = 'withdrawal'
    limit 1;

    if found then
      select coalesce(sum(case when d.kind = 'withdrawal' then -d.amount_centavos else d.amount_centavos end), 0)::bigint
        into v_total_saved
      from public.goal_deposits d
      where d.goal_id = v_existing.goal_id
        and d.user_id = v_user_id;

      return query
      select v_existing.id, v_existing.transaction_id, v_total_saved, (v_total_saved >= v_goal.target_centavos);
      return;
    end if;
  end if;

  select coalesce(sum(case when d.kind = 'withdrawal' then -d.amount_centavos else d.amount_centavos end), 0)::bigint
    into v_saved_before
  from public.goal_deposits d
  where d.goal_id = p_goal_id
    and d.user_id = v_user_id;

  if p_amount_centavos > v_saved_before then
    raise exception 'INSUFFICIENT_SAVINGS: Withdrawal is more than this goal has saved.';
  end if;

  v_occurred_at := ((p_withdrawal_date || ' 12:00:00')::timestamp at time zone 'Asia/Manila');

  -- Move the money out of the backing account only when it goes to a different account.
  if p_to_account_id is not null
     and p_backing_account_id is not null
     and p_to_account_id <> p_backing_account_id then
    v_first_acc := least(p_to_account_id, p_backing_account_id);
    v_second_acc := greatest(p_to_account_id, p_backing_account_id);

    perform 1 from public.accounts a where a.id = v_first_acc and a.user_id = v_user_id for update;
    if not found then
      raise exception 'ACCOUNT_NOT_FOUND: Account does not exist.';
    end if;
    perform 1 from public.accounts a where a.id = v_second_acc and a.user_id = v_user_id for update;
    if not found then
      raise exception 'ACCOUNT_NOT_FOUND: Account does not exist.';
    end if;

    insert into public.transactions (
      user_id,
      account_id,
      to_account_id,
      type,
      direction,
      amount_centavos,
      description,
      category,
      external_ref,
      source,
      occurred_at
    )
    values (
      v_user_id,
      p_backing_account_id,
      p_to_account_id,
      'transfer',
      null,
      p_amount_centavos,
      'Savings withdrawal: ' || v_goal.title,
      'others',
      p_external_ref,
      'system',
      v_occurred_at
    )
    returning id into v_tx_id;
  end if;

  insert into public.goal_deposits (
    user_id,
    goal_id,
    amount_centavos,
    kind,
    date,
    from_account,
    transaction_id,
    external_ref,
    created_at
  )
  values (
    v_user_id,
    p_goal_id,
    p_amount_centavos,
    'withdrawal',
    p_withdrawal_date,
    coalesce(p_to_account_name, v_goal.backing_account),
    v_tx_id,
    nullif(trim(coalesce(p_external_ref, '')), ''),
    v_now_ms
  )
  returning id into v_withdrawal_id;

  v_total_saved := v_saved_before - p_amount_centavos;
  v_completed := v_total_saved >= v_goal.target_centavos;

  if v_goal.is_completed and not v_completed then
    update public.savings_goals
    set is_completed = false
    where id = p_goal_id
      and user_id = v_user_id;
  end if;

  return query
  select v_withdrawal_id, v_tx_id, v_total_saved, v_completed;
end;
$$;

revoke execute on function public.record_goal_withdrawal_atomic(uuid, bigint, text, text, uuid, uuid, text) from public, anon;
grant execute on function public.record_goal_withdrawal_atomic(uuid, bigint, text, text, uuid, uuid, text) to authenticated;
grant execute on function public.record_goal_deposit_atomic(uuid, bigint, text, text, uuid, uuid, text) to authenticated;
