import { diffCalendarDays } from './dates.ts';

/**
 * Pure debt payment validation, overpayment guard (R-17), status (R-18), and 3-day reminder rules (R-19).
 */

export type DebtDerivedStatus = 'paid' | 'overdue' | 'due soon' | 'active';

export function validateDebtPaymentAmount(
  paymentCentavos: number,
  remainingCentavos: number
): { valid: true } | { valid: false; reason: string } {
  const amt = Math.trunc(paymentCentavos);
  const rem = Math.max(0, Math.trunc(remainingCentavos));
  if (!Number.isFinite(paymentCentavos) || amt <= 0) {
    return { valid: false, reason: 'Payment amount must be greater than ₱0.' };
  }
  if (amt > rem) {
    return { valid: false, reason: 'Payment cannot exceed the remaining balance.' };
  }
  return { valid: true };
}

export function computeDebtStatus(params: {
  totalCentavos: number;
  paidCentavos: number;
  dueDate: string;
  todayDate: string;
}): {
  paidCentavos: number;
  remainingCentavos: number;
  percentagePaid: number;
  daysLeft: number;
  status: DebtDerivedStatus;
  isDueToday: boolean;
  isDueSoon: boolean;
  isOverdue: boolean;
} {
  const total = Math.max(1, Math.trunc(params.totalCentavos));
  const paid = Math.max(0, Math.min(total, Math.trunc(params.paidCentavos)));
  const remaining = Math.max(0, total - paid);
  const percentagePaid = Math.min(100, Math.round((paid / total) * 100));
  const daysLeft = diffCalendarDays(params.todayDate, params.dueDate);

  if (remaining === 0) {
    return {
      paidCentavos: paid,
      remainingCentavos: 0,
      percentagePaid: 100,
      daysLeft,
      status: 'paid',
      isDueToday: false,
      isDueSoon: false,
      isOverdue: false,
    };
  }

  const isOverdue = daysLeft < 0;
  const isDueToday = daysLeft === 0;
  const isDueSoon = daysLeft >= 0 && daysLeft <= 3;
  const status: DebtDerivedStatus = isOverdue ? 'overdue' : isDueSoon ? 'due soon' : 'active';

  return {
    paidCentavos: paid,
    remainingCentavos: remaining,
    percentagePaid,
    daysLeft,
    status,
    isDueToday,
    isDueSoon,
    isOverdue,
  };
}
