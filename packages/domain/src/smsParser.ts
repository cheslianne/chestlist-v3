import { parsePesoToCentavos } from './money.ts';
import type { AccountWallet, CategoryName, ParsedMessageResult } from './types.ts';

/**
 * Pure local bank/e-wallet SMS/paste transaction parser.
 * Strips OTPs, verification PINs, and 12-19 digit account/card numbers before extracting
 * merchant, integer centavos amount, direction, and reference number. Never stores raw text.
 */
export function parseBankOrWalletMessagePure(params: {
  rawMessage: string;
  accounts: AccountWallet[];
  knownReferences?: string[];
  suggestCategory: (merchant: string) => CategoryName;
}): { parsed: ParsedMessageResult | null; error?: string } {
  const { rawMessage, accounts, knownReferences = [], suggestCategory } = params;
  if (!rawMessage || !rawMessage.trim()) {
    return { parsed: null, error: 'Please paste a message.' };
  }

  const cleaned = rawMessage
    .replace(
      /(?:OTP|one-time\s*pin|verification\s*code|auth\s*code|pin\s*code|security\s*code|code)\s*[:is-]*\s*([0-9]{4,8})/gi,
      ''
    )
    .replace(/\b(?:code|pin|otp)\s+is\s+([0-9]{4,8})/gi, '')
    .replace(/\b[0-9]{4,8}\s+is\s+your\s+(?:otp|code|verification|pin)/gi, '')
    .replace(/\b\d{12,19}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const amountMatch = cleaned.match(
    /(?:PHP|Php|php|₱|amount\s*(?:of)?|paid|received|sent|debited|credited|transferred)\s*[:\s]*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i
  );

  if (!amountMatch) {
    return { parsed: null, error: 'No transaction found in this message.' };
  }

  const rawAmountStr = amountMatch[1].replace(/,/g, '');
  const numericPesos = parseFloat(rawAmountStr);
  if (isNaN(numericPesos) || numericPesos <= 0) {
    return { parsed: null, error: 'No transaction found in this message.' };
  }
  const amountCentavos = parsePesoToCentavos(rawAmountStr);

  const isCredit =
    /(?:received|credited|cash\s*in|incoming|deposit|refund|has\s+sent\s+you|transfer\s+from)/i.test(
      cleaned
    );
  const direction: 'debit' | 'credit' = isCredit ? 'credit' : 'debit';

  let merchant: string;
  const toMatch = cleaned.match(
    /(?:to|at|paid to)\s+([A-Za-z0-9\s.,&'-]+?)(?:\s+(?:on|via|ref|using|with|balance|amount|\.|\n)|$)/i
  );
  const fromMatch = cleaned.match(
    /(?:from|received from)\s+([A-Za-z0-9\s.,&'-]+?)(?:\s+(?:on|via|ref|using|with|balance|amount|\.|\n)|$)/i
  );

  if (direction === 'credit' && fromMatch) {
    merchant = fromMatch[1].trim();
  } else if (toMatch) {
    merchant = toMatch[1].trim();
  } else {
    merchant = direction === 'credit' ? 'Incoming transfer' : 'Store purchase';
  }

  merchant = merchant.replace(/^[.\s]+|[.\s]+$/g, '');
  if (merchant.length > 30) {
    merchant = merchant.slice(0, 30).trim();
  }

  let referenceNumber = '';
  const refMatch = cleaned.match(
    /(?:Ref\.?\s*(?:No\.?)?|Reference(?:\s*No\.?)?|Trace\s*ID|Txn\s*ID)[:\s#]*([A-Za-z0-9]{5,20})/i
  );
  if (refMatch) {
    referenceNumber = refMatch[1].trim();
  }

  const isDuplicate = Boolean(referenceNumber && knownReferences.includes(referenceNumber));

  let suggestedAccount = accounts[0];
  const lowerCleaned = cleaned.toLowerCase();
  if (lowerCleaned.includes('gcash')) {
    const match = accounts.find((a) => a.name.toLowerCase().includes('gcash'));
    if (match) suggestedAccount = match;
  } else if (lowerCleaned.includes('maya') || lowerCleaned.includes('paymaya')) {
    const match = accounts.find((a) => a.name.toLowerCase().includes('maya'));
    if (match) suggestedAccount = match;
  } else if (lowerCleaned.includes('bpi')) {
    const match = accounts.find((a) => a.name.toLowerCase().includes('bpi'));
    if (match) suggestedAccount = match;
  } else if (lowerCleaned.includes('gotyme')) {
    const match = accounts.find((a) => a.name.toLowerCase().includes('gotyme'));
    if (match) suggestedAccount = match;
  } else if (lowerCleaned.includes('unionbank') || lowerCleaned.includes('ubp')) {
    const match = accounts.find((a) => a.name.toLowerCase().includes('unionbank'));
    if (match) suggestedAccount = match;
  }

  const category = suggestCategory(merchant);

  return {
    parsed: {
      amountCentavos,
      merchant,
      direction,
      category,
      suggestedAccountId: suggestedAccount?.id,
      suggestedAccountName: suggestedAccount?.name || 'GCash',
      referenceNumber,
      isDuplicate,
    },
  };
}
