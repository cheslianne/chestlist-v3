-- ADR-053: optional number of installments for a debt (e.g. GCash PayLater 6 months),
-- so the Debts page can show exact installment cups. debts already has RLS (owner-only).
alter table public.debts
  add column if not exists installment_count smallint
    check (installment_count is null or installment_count between 1 and 120);
