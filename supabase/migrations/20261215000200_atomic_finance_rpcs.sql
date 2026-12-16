-- =============================================================================
-- Migration 20261215000200: Atomic PL/pgSQL Finance RPCs & Ledger Indexes
-- Enforces ACID multi-table writes for savings deposits, debt payments (R-17),
-- auditable balance adjustments (R-2), transfer credit/debit parity, idempotent
-- retries, Asia/Manila timestamps, and integer-centavo integrity (R-36).
-- All functions run as SECURITY INVOKER with locked search_path so PostgreSQL
-- RLS and auth.uid() boundaries remain strictly enforced.
--
-- Live schema contract (checked against production 2026-12-16):
--   transactions.direction is NULL for every type except 'adjustment', which
--   uses 'in' / 'out' (transactions_direction_check). Non-adjustment rows are
--   money out of account_id, except type 'income' (money in). Transfers also
--   credit to_account_id.
-- =============================================================================

-- 1. Durable Links, Transfer Columns & Idempotency Support (idempotent DDL)
alter table public.transactions
  add column if not exists to_account_id uuid references public.accounts(id) on delete set null;

alter table public.goal_deposits
  add column if not exists transaction_id uuid references public.transactions(id) on delete set null,
  add column if not exists external_ref text;

alter table public.debt_payments
  add column if not exists transaction_id uuid references public.transactions(id) on delete set null,
  add column if not exists external_ref text;

-- Calendar day (YYYY-MM-DD, Asia/Manila) of the last balance confirmation.
-- Listed in supabase/schema.sql but missing from the live accounts table.
alter table public.accounts
  add column if not exists last_confirmed_date text;

-- 2. Core Ledger & Idempotency Indexes (docs/DATABASE.md §5)
create index if not exists idx_transactions_user_occurred_active
  on public.transactions (user_id, occurred_at desc)
  where deleted_at is null;

create index if not exists idx_transactions_account_active
  on public.transactions (user_id, account_id)
  where deleted_at is null;

create index if not exists idx_transactions_to_account_active
  on public.transactions (user_id, to_account_id)
  where to_account_id is not null and deleted_at is null;

create index if not exists idx_goal_deposits_user_goal
  on public.goal_deposits (user_id, goal_id);

create unique index if not exists idx_goal_deposits_user_external_ref
  on public.goal_deposits (user_id, external_ref)
  where external_ref is not null;

create index if not exists idx_debt_payments_user_debt
  on public.debt_payments (user_id, debt_id);

create unique index if not exists idx_debt_payments_user_external_ref
  on public.debt_payments (user_id, external_ref)
  where external_ref is not null;

-- 3. Reconciled Account Balance Calculator (R-36)
--    Includes both primary account rows (inflow/outflow) and destination credits
--    for cross-account transfers stored in transactions.to_account_id.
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
        when t.account_id = p_account_id
          and (lower(coalesce(t.direction, '')) in ('in', 'inflow')
               or (t.direction is null and lower(t.type) = 'income'))
          then t.amount_centavos
        when t.account_id = p_account_id then -t.amount_centavos
        when t.to_account_id = p_account_id and (t.account_id is null or t.account_id <> p_account_id) then t.amount_centavos
        else 0
      end
    ),
    0
  )::bigint
    into v_ledger_net
  from public.transactions t
  where t.user_id = v_user_id
    and t.deleted_at is null
    and (t.account_id = p_account_id or t.to_account_id = p_account_id);

  return v_opening + v_ledger_net;
end;
$$;

-- 4. Atomic Savings Goal Deposit (R-12, R-14, R-15, R-36)
--    - Supports idempotent retries via p_external_ref (returns prior row safely).
--    - Moves money between distinct source and backing accounts as a single
--      transfer row (crediting destination via to_account_id); skips account
--      movement when source and backing accounts are identical.
--    - Uses lowercase 'others' category key and Asia/Manila occurred_at.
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
    limit 1;

    if found then
      select coalesce(sum(d.amount_centavos), 0)::bigint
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

-- 5. Atomic Debt Payment with Overpayment Guard & Idempotency (R-17, R-20, R-36)
--    - Resolves idempotent retries on p_external_ref before remaining check.
--    - Persists debt_payments.transaction_id for clean cascade deletion.
--    - Uses lowercase 'bills' category key and Asia/Manila occurred_at.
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
  v_existing public.debt_payments%rowtype;
  v_paid_before bigint;
  v_remaining_before bigint;
  v_remaining_after bigint;
  v_now_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_occurred_at timestamptz;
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

  -- Idempotent replay check before overpayment guard
  if p_external_ref is not null and length(trim(p_external_ref)) > 0 then
    select *
      into v_existing
    from public.debt_payments p
    where p.user_id = v_user_id
      and p.external_ref = p_external_ref
    limit 1;

    if found then
      select coalesce(sum(p.amount_centavos), 0)::bigint
        into v_paid_before
      from public.debt_payments p
      where p.debt_id = v_existing.debt_id
        and p.user_id = v_user_id;

      v_remaining_after := greatest(v_debt.total_centavos - v_paid_before, 0);
      return query
      select v_existing.id, v_existing.transaction_id, v_remaining_after, (v_remaining_after = 0);
      return;
    end if;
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

  v_occurred_at := ((p_payment_date || ' ' || coalesce(nullif(trim(p_payment_time), ''), '12:00'))::timestamp at time zone 'Asia/Manila');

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
      null,
      p_amount_centavos,
      'Debt payment: ' || v_debt.title,
      'bills',
      nullif(trim(coalesce(p_external_ref, '')), ''),
      'system',
      v_occurred_at
    )
    returning id into v_tx_id;
  end if;

  insert into public.debt_payments (
    user_id,
    debt_id,
    amount_centavos,
    date,
    time,
    channel,
    paid_from_account,
    transaction_id,
    external_ref,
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
    v_tx_id,
    nullif(trim(coalesce(p_external_ref, '')), ''),
    v_now_ms
  )
  returning id into v_payment_id;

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

-- 6. Auditable Manual Balance Adjustment (R-2, R-36, R-37)
--    Computes delta against reconciled ledger balance (including incoming
--    transfers), writes lowercase 'others' adjustment row on Manila date, and
--    updates last_confirmed_date atomically.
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
  v_occurred_at timestamptz;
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
  v_occurred_at := ((p_confirmed_date || ' 12:00:00')::timestamp at time zone 'Asia/Manila');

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
      case when v_delta > 0 then 'in' else 'out' end,
      abs(v_delta),
      'Balance adjustment',
      'others',
      'manual',
      p_note,
      v_occurred_at
    )
    returning id into v_tx_id;
  end if;

  update public.accounts
  set last_confirmed_date = p_confirmed_date,
      balance_confirmed_at = now()
  where id = p_account_id
    and user_id = v_user_id;

  return query
  select v_tx_id, v_prev_balance, p_target_balance_centavos, v_delta;
end;
$$;

grant execute on function public.compute_account_balance_centavos(uuid) to authenticated;
grant execute on function public.record_goal_deposit_atomic(uuid, bigint, text, text, uuid, uuid, text) to authenticated;
grant execute on function public.record_debt_payment_atomic(uuid, bigint, text, text, text, text, uuid, text) to authenticated;
grant execute on function public.adjust_account_balance_atomic(uuid, bigint, text, text) to authenticated;
