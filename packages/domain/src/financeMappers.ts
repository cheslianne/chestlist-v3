import { getManilaDateString } from './dates.ts';
import type { DebtType } from './types.ts';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalizes database or API debt type values (e.g. `'paylater'`, `'Pay later'`, `'loan'`)
 * into the canonical UI `DebtType` union.
 */
export function normalizeDebtType(rawType: unknown): DebtType {
  const key = String(rawType ?? '')
    .trim()
    .toLowerCase();
  if (key === 'paylater' || key === 'pay later') return 'Pay later';
  if (key === 'loan') return 'Loan';
  if (key === 'other') return 'Other';
  return 'Personal';
}

function normalizeIsoDateString(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const candidate = trimmed.slice(0, 10);
  return ISO_DATE_RE.test(candidate) ? candidate : undefined;
}

/**
 * Selects the most recent balance-confirmation calendar date (`YYYY-MM-DD`, Asia/Manila)
 * across `accounts.balance_confirmed_at` (ISO timestamp) and `accounts.last_confirmed_date`
 * (written by atomic SQL RPCs), falling back cleanly through local cache, latest adjustment,
 * and account creation date.
 */
export function pickLatestConfirmationDate(params: {
  balanceConfirmedAt?: string | null;
  lastConfirmedDate?: string | null;
  fallbackDate?: string | null;
  latestAdjustmentDate?: string | null;
  createdDate: string;
}): string {
  let confirmedFromTs: string | undefined;
  if (typeof params.balanceConfirmedAt === 'string' && params.balanceConfirmedAt.trim()) {
    const parsedTs = new Date(params.balanceConfirmedAt);
    if (!Number.isNaN(parsedTs.getTime())) {
      confirmedFromTs = getManilaDateString(parsedTs);
    }
  }
  const confirmedFromDate = normalizeIsoDateString(params.lastConfirmedDate);

  const confirmedDay =
    confirmedFromTs && confirmedFromDate
      ? confirmedFromTs >= confirmedFromDate
        ? confirmedFromTs
        : confirmedFromDate
      : confirmedFromTs || confirmedFromDate;

  return (
    confirmedDay ||
    normalizeIsoDateString(params.fallbackDate) ||
    normalizeIsoDateString(params.latestAdjustmentDate) ||
    params.createdDate
  );
}

export type LedgerDirection = 'inflow' | 'outflow';
export type DbTransactionDirection = 'in' | 'out';

/**
 * Maps an API ledger direction onto `transactions.direction` as the live database stores it:
 * `'in'` / `'out'` for adjustments only, `NULL` for every other type (the type implies the sign).
 */
export function toDbTransactionDirection(
  type: string,
  direction: LedgerDirection
): DbTransactionDirection | null {
  if (type.trim().toLowerCase() !== 'adjustment') return null;
  return direction === 'inflow' ? 'in' : 'out';
}

/**
 * Reads `transactions.direction` back into an API ledger direction. Accepts `'in'` / `'out'`
 * (and the older `'inflow'` / `'outflow'`); when the column is `NULL`, only `income` is money in.
 */
export function fromDbTransactionDirection(dbDirection: unknown, dbType: unknown): LedgerDirection {
  const dir = String(dbDirection ?? '')
    .trim()
    .toLowerCase();
  if (dir === 'in' || dir === 'inflow') return 'inflow';
  if (dir === 'out' || dir === 'outflow') return 'outflow';
  const type = String(dbType ?? '')
    .trim()
    .toLowerCase();
  return type === 'income' ? 'inflow' : 'outflow';
}
