import { describe, expect, it } from 'vitest';
import {
  doesAccountMatchChannel,
  getMatchingChannelForAccount,
  validatePaymentChannelAccountMatch,
} from '@chestlist/domain/debtChannels';
import { parseBankOrWalletMessagePure } from '@chestlist/domain/smsParser';
import type { AccountWallet } from '@chestlist/domain/types';

const SAMPLE_ACCOUNTS: AccountWallet[] = [
  {
    id: 'acc-gcash',
    name: 'GCash Main',
    type: 'E-wallet',
    balanceCentavos: 250_000,
    openingBalanceCentavos: 250_000,
    lastConfirmedDate: '2026-12-14',
    isStale: false,
    color: '#D8EAF7',
    isArchived: false,
    transactions: [],
  },
  {
    id: 'acc-bpi',
    name: 'BPI Savings',
    type: 'Bank',
    balanceCentavos: 1_000_000,
    openingBalanceCentavos: 1_000_000,
    lastConfirmedDate: '2026-12-14',
    isStale: false,
    color: '#F3DFD8',
    isArchived: false,
    transactions: [],
  },
];

describe('Domain: SMS Parser & Debt Payment Channels', () => {
  it('strips OTP codes and full card numbers while extracting integer centavos, merchant, and duplicate status', () => {
    const res = parseBankOrWalletMessagePure({
      rawMessage:
        'GCash: OTP is 482910. You paid PHP 1,245.50 to Jollibee Katipunan using 1234567890123456. Ref No. GC998877.',
      accounts: SAMPLE_ACCOUNTS,
      knownReferences: ['GC998877'],
      suggestCategory: () => 'Food',
    });

    expect(res.error).toBeUndefined();
    expect(res.parsed?.amountCentavos).toBe(124_550);
    expect(res.parsed?.direction).toBe('debit');
    expect(res.parsed?.merchant).toBe('Jollibee Katipunan');
    expect(res.parsed?.suggestedAccountId).toBe('acc-gcash');
    expect(res.parsed?.referenceNumber).toBe('GC998877');
    expect(res.parsed?.isDuplicate).toBe(true);
  });

  it('strips 16-digit card numbers and OTP codes even when embedded in the merchant position', () => {
    const withCard = parseBankOrWalletMessagePure({
      rawMessage: 'Paid PHP 250.00 to Shop 1234567890123456 via GCash',
      accounts: SAMPLE_ACCOUNTS,
      suggestCategory: () => 'Shopping',
    });
    expect(withCard.error).toBeUndefined();
    expect(withCard.parsed?.merchant).toBe('Shop');

    const withOtp = parseBankOrWalletMessagePure({
      rawMessage: 'Paid PHP 250.00 to Shop OTP is 482910 via GCash',
      accounts: SAMPLE_ACCOUNTS,
      suggestCategory: () => 'Shopping',
    });
    expect(withOtp.error).toBeUndefined();
    expect(withOtp.parsed?.merchant).toBe('Shop');
  });

  it('matches debt payment channels accurately and rejects mismatched bank/e-wallet pairings', () => {
    expect(getMatchingChannelForAccount({ name: 'GCash Main', type: 'ewallet' })).toBe('GCash');
    expect(getMatchingChannelForAccount({ name: 'BPI Payroll', type: 'bank' })).toBe('Bank');
    expect(doesAccountMatchChannel({ name: 'GCash Main', type: 'ewallet' }, 'GCash')).toBe(true);
    expect(doesAccountMatchChannel({ name: 'GCash Main', type: 'ewallet' }, 'Bank')).toBe(false);

    const err = validatePaymentChannelAccountMatch('GCash', {
      name: 'BPI Savings',
      type: 'bank',
    });
    expect(err).toContain('BPI Savings');
    expect(err).toContain('GCash');
  });
});
