import { describe, expect, it } from 'vitest';
import {
  signedGoalMovementCentavos,
  validateGoalWithdrawal,
} from '../../../packages/domain/src/savings';

describe('savings withdrawals (ADR-062)', () => {
  it('counts withdrawals as negative and everything else as a deposit', () => {
    expect(signedGoalMovementCentavos(50_000, 'withdrawal')).toBe(-50_000);
    expect(signedGoalMovementCentavos(-50_000, 'withdrawal')).toBe(-50_000);
    expect(signedGoalMovementCentavos(50_000, 'deposit')).toBe(50_000);
    expect(signedGoalMovementCentavos(50_000, null)).toBe(50_000);
    const rows = [
      signedGoalMovementCentavos(100_000, 'deposit'),
      signedGoalMovementCentavos(30_000, 'withdrawal'),
    ];
    expect(rows.reduce((s, n) => s + n, 0)).toBe(70_000);
  });

  it('allows up to what is saved and no more', () => {
    expect(validateGoalWithdrawal({ savedCentavos: 70_000, amountCentavos: 70_000 })).toBeNull();
    expect(validateGoalWithdrawal({ savedCentavos: 70_000, amountCentavos: 70_001 })).toBe(
      'INSUFFICIENT_SAVINGS'
    );
    expect(validateGoalWithdrawal({ savedCentavos: 70_000, amountCentavos: 0 })).toBe(
      'INVALID_AMOUNT'
    );
    expect(validateGoalWithdrawal({ savedCentavos: 0, amountCentavos: 100 })).toBe(
      'INSUFFICIENT_SAVINGS'
    );
  });
});
