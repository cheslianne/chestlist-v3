-- =============================================================================
-- Migration 0009: Atomic PL/pgSQL Finance RPCs & Ledger Performance Indexes
-- Enforces ACID multi-table writes for savings deposits, debt payments (R-17),
-- auditable balance adjustments (R-2), and integer-centavo ledger integrity (R-36).
-- All functions run as SECURITY INVOKER with locked search_path so PostgreSQL RLS
-- and auth.uid() boundaries are strictly preserved.
-- =============================================================================

-- 1. Core Ledger Indexes (docs/DATABASE.md §5)
create index if not exists idx_transactions_user_occurred_active
  on public.transactions (user_id, occurred_at desc)
  where deleted_at is null;

create index if not exists idx_transactions_account_active
  on public.transactions (user_id, account_id)
  where deleted_at is null;

create index if not exists idx_goal_deposits_user_goal
  on public.goal_deposits (user_id, goal_id);

create index if not exists idx_debt_payments_user_debt
  on public.debt_payments (user_id, debt_id);

-- 2. Reconciled Account Balance Calculator (R-36: derived strictly from real ledger)
create or replace function public.compute_account_balance_centavos(
  p_account_id uuid
)
returns bigint
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_opening bigint;
  v_ledger_net bigint;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED: Authentication required.';
  end if;

  select a.opening_balance_centavos
    into v_opening
  from public.accounts a
  where a.id = p_account_id
    and a.user_id = v_user_id;

  if not found then
    raise exception 'ACCOUNT_NOT_FOUND: Account does not exist or is not accessible.';
  end if;

  select coalesce(
    sum(
      case
        when lower(t.direction) = 'inflow' then t.amount_centavos
        else -t.amount_centavos
      end
    ),
    0
  )::bigint
    into v_ledger_net
  from public.transactions t
  where t.user_id = v_user_id
    and t.account_id = p_account_id
    and t.deleted_at is null;

  return v_opening + v_ledger_net;
end;
$$;

-- 3. Atomic Savings Goal Deposit (R-12, R-14, R-15, R-36)
--    Locks target goal row, inserts goal_deposits + optional ledger transaction,
--    and flips is_completed automatically when cumulative deposits >= target_centavos.
create or replace function public.record_goal_deposit_atomic(
  p_goal_id uuid,
  p_amount_centavos bigint,
  p_deposit_date text,
  p_from_account_name text default null,
  p_account_id uuid default null,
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
  v_now_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_deposit_id uuid;
  v_tx_id uuid := null;
  v_total_saved bigint;
  v_completed boolean;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED: Authentication required.';
  end if;

  if p_amount_centavos is null or p_amount_centavos <= 0 then
    raise exception 'INVALID_AMOUNT: Deposit amount must be greater than zero centavos.';
  end if;

  -- Lock the goal row for this transaction to prevent concurrent race conditions
  select *
    into v_goal
  from public.savings_goals g
  where g.id = p_goal_id
    and g.user_id = v_user_id
  for update;

  if not found then
    raise exception 'GOAL_NOT_FOUND: Savings goal does not exist.';
  end if;

  insert into public.goal_deposits (
    user_id,
    goal_id,
    amount_centavos,
    date,
    from_account,
    created_at
  )
  values (
    v_user_id,
    p_goal_id,
    p_amount_centavos,
    p_deposit_date,
    coalesce(p_from_account_name, v_goal.backing_account),
    v_now_ms
  )
  returning id into v_deposit_id;

  -- Optionally record a matching outflow on the funding account in the unified ledger
  if p_account_id is not null then
    perform 1
    from public.accounts a
    where a.id = p_account_id
      and a.user_id = v_user_id
    for update;

    if not found then
      raise exception 'ACCOUNT_NOT_FOUND: Funding account does not exist.';
    end if;

    insert into public.transactions (
      user_id,
      account_id,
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
      p_account_id,
      'savings_deposit',
      'outflow',
      p_amount_centavos,
      'Savings deposit: ' || v_goal.title,
      'Others',
      p_external_ref,
      'system',
      now()
    )
    returning id into v_tx_id;
  end if;

  select coalesce(sum(d.amount_centavos), 0)::bigint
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

-- 4. Atomic Debt Payment with Overpayment Guard (R-17, R-20, R-36)
--    Locks debt row, rejects overpayment > remaining_centavos, writes debt_payments
--    + optional ledger transaction atomically, and updates was_completed when settled.
create or replace function public.record_debt_payment_atomic(
  p_debt_id uuid,
  p_amount_centavos bigint,
  p_payment_date text,
  p_payment_time text default null,
  p_channel text default 'GCash',
  p_paid_from_account text default null,
  p_account_id uuid default null,
  p_external_ref text default null
)
returns table (
  payment_id uuid,
  transaction_id uuid,
  remaining_centavos bigint,
  debt_settled boolean
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_debt public.debts%rowtype;
  v_paid_before bigint;
  v_remaining_before bigint;
  v_remaining_after bigint;
  v_now_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_payment_id uuid;
  v_tx_id uuid := null;
  v_settled boolean;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED: Authentication required.';
  end if;

  if p_amount_centavos is null or p_amount_centavos <= 0 then
    raise exception 'INVALID_AMOUNT: Payment amount must be greater than zero centavos.';
  end if;

  -- Lock target debt row to enforce R-17 overpayment guard atomically
  select *
    into v_debt
  from public.debts d
  where d.id = p_debt_id
    and d.user_id = v_user_id
  for update;

  if not found then
    raise exception 'DEBT_NOT_FOUND: Obligation does not exist.';
  end if;

  select coalesce(sum(p.amount_centavos), 0)::bigint
    into v_paid_before
  from public.debt_payments p
  where p.debt_id = p_debt_id
    and p.user_id = v_user_id;

  v_remaining_before := greatest(v_debt.total_centavos - v_paid_before, 0);

  if p_amount_centavos > v_remaining_before then
    raise exception 'OVERPAYMENT_NOT_ALLOWED: Payment (% centavos) exceeds remaining balance (% centavos).',
      p_amount_centavos, v_remaining_before;
  end if;

  insert into public.debt_payments (
    user_id,
    debt_id,
    amount_centavos,
    date,
    time,
    channel,
    paid_from_account,
    created_at
  )
  values (
    v_user_id,
    p_debt_id,
    p_amount_centavos,
    p_payment_date,
    p_payment_time,
    coalesce(nullif(trim(p_channel), ''), 'GCash'),
    p_paid_from_account,
    v_now_ms
  )
  returning id into v_payment_id;

  if p_account_id is not null then
    perform 1
    from public.accounts a
    where a.id = p_account_id
      and a.user_id = v_user_id
    for update;

    if not found then
      raise exception 'ACCOUNT_NOT_FOUND: Payment source account does not exist.';
    end if;

    insert into public.transactions (
      user_id,
      account_id,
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
      p_account_id,
      'debt_payment',
      'outflow',
      p_amount_centavos,
      'Debt payment: ' || v_debt.title,
      'Bills',
      p_external_ref,
      'system',
      now()
    )
    returning id into v_tx_id;
  end if;

  v_remaining_after := v_remaining_before - p_amount_centavos;
  v_settled := v_remaining_after = 0;

  if v_settled and not v_debt.was_completed then
    update public.debts
    set was_completed = true
    where id = p_debt_id
      and user_id = v_user_id;
  end if;

  return query
  select v_payment_id, v_tx_id, v_remaining_after, v_settled;
end;
$$;

-- 5. Auditable Manual Balance Adjustment (R-2, R-36, R-37)
--    Computes delta against reconciled ledger balance, inserts an adjustment
--    transaction when non-zero, and stamps last_confirmed_date atomically.
create or replace function public.adjust_account_balance_atomic(
  p_account_id uuid,
  p_target_balance_centavos bigint,
  p_confirmed_date text,
  p_note text default 'Manual balance confirmation'
)
returns table (
  adjustment_transaction_id uuid,
  previous_balance_centavos bigint,
  new_balance_centavos bigint,
  delta_centavos bigint
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_prev_balance bigint;
  v_delta bigint;
  v_tx_id uuid := null;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED: Authentication required.';
  end if;

  perform 1
  from public.accounts a
  where a.id = p_account_id
    and a.user_id = v_user_id
  for update;

  if not found then
    raise exception 'ACCOUNT_NOT_FOUND: Account does not exist.';
  end if;

  v_prev_balance := public.compute_account_balance_centavos(p_account_id);
  v_delta := p_target_balance_centavos - v_prev_balance;

  if v_delta <> 0 then
    insert into public.transactions (
      user_id,
      account_id,
      type,
      direction,
      amount_centavos,
      description,
      category,
      source,
      note,
      occurred_at
    )
    values (
      v_user_id,
      p_account_id,
      'adjustment',
      case when v_delta > 0 then 'inflow' else 'outflow' end,
      abs(v_delta),
      'Balance adjustment',
      'Others',
      'manual',
      p_note,
      now()
    )
    returning id into v_tx_id;
  end if;

  update public.accounts
  set last_confirmed_date = p_confirmed_date
  where id = p_account_id
    and user_id = v_user_id;

  return query
  select v_tx_id, v_prev_balance, p_target_balance_centavos, v_delta;
end;
$$;

grant execute on function public.compute_account_balance_centavos(uuid) to authenticated;
grant execute on function public.record_goal_deposit_atomic(uuid, bigint, text, text, uuid, text) to authenticated;
grant execute on function public.record_debt_payment_atomic(uuid, bigint, text, text, text, text, uuid, text) to authenticated;
grant execute on function public.adjust_account_balance_atomic(uuid, bigint, text, text) to authenticated;
