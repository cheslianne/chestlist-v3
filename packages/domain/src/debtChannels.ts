import type { AccountType, DebtPayment } from './types.ts';

function normalizeAccountTypeKey(
  type: string | null | undefined
): 'bank' | 'ewallet' | 'digital_bank' | 'cash_stash' {
  const normalized = (type || '').trim().toLowerCase();
  if (normalized === 'cash' || normalized === 'cash_stash' || normalized === 'cash stash') {
    return 'cash_stash';
  }
  if (normalized === 'digital bank' || normalized === 'digital_bank') {
    return 'digital_bank';
  }
  if (normalized === 'bank' || normalized === 'bank account') {
    return 'bank';
  }
  return 'ewallet';
}

export function getChannelDisplayLabel(channel: DebtPayment['channel']): string {
  if (channel === 'Bank') return 'Bank Transfer';
  if (channel === 'Cash') return 'Cash on Hand';
  return channel;
}

export function getMatchingChannelForAccount(account: {
  name: string;
  type: AccountType | string;
}): DebtPayment['channel'] {
  const dbType = normalizeAccountTypeKey(account.type);
  if (dbType === 'cash_stash') return 'Cash';
  if (dbType === 'bank' || dbType === 'digital_bank') return 'Bank';

  const nameLower = (account.name || '').trim().toLowerCase();
  if (nameLower.includes('gcash')) return 'GCash';
  if (nameLower.includes('maya')) return 'Maya';
  return 'Other';
}

export function doesAccountMatchChannel(
  account: { name: string; type: AccountType | string },
  channel: DebtPayment['channel']
): boolean {
  if (channel === 'Other') return true;
  return getMatchingChannelForAccount(account) === channel;
}

export function filterAccountsByChannel<T extends { name: string; type: AccountType | string }>(
  accounts: T[],
  channel: DebtPayment['channel']
): T[] {
  return accounts.filter((acc) => doesAccountMatchChannel(acc, channel));
}

export function validatePaymentChannelAccountMatch(
  channel: DebtPayment['channel'],
  account?: { name: string; type: AccountType | string } | null
): string | null {
  if (!account) return null;
  if (channel === 'Other') return null;

  const expectedChannel = getMatchingChannelForAccount(account);
  if (channel === expectedChannel) return null;

  const dbType = normalizeAccountTypeKey(account.type);
  const accountTypeDesc =
    dbType === 'cash_stash'
      ? 'a cash account'
      : dbType === 'bank'
        ? 'a bank account'
        : dbType === 'digital_bank'
          ? 'a digital bank account'
          : 'an e-wallet';

  const channelLabel = channel === 'Bank' ? 'Bank Transfer' : channel;

  const channelRule =
    channel === 'Cash'
      ? 'Choose Cash only for a cash account, or change the account.'
      : channel === 'Bank'
        ? 'Choose Bank Transfer only for a bank or digital bank account, or change the account.'
        : channel === 'GCash'
          ? 'Choose GCash only for a GCash e-wallet, or change the account.'
          : 'Choose Maya only for a Maya e-wallet, or change the account.';

  return `${account.name} is ${accountTypeDesc}, so it can't be paid through ${channelLabel}. ${channelRule}`;
}
