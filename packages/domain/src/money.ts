/**
 * Pure integer centavo money math & PHP formatting (R-1 to R-5, R-36).
 * ZERO floating-point accumulation — all amounts are integer centavos.
 */

export function parsePesoToCentavos(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return 0;
    return Math.round(input * 100);
  }

  const cleaned = input.replace(/[₱,\s]/g, '').trim();
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return 0;

  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [wholePart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const centavos = Number(wholePart) * 100 + Number(paddedFrac);

  if (!Number.isSafeInteger(centavos)) return 0;
  return negative ? -centavos : centavos;
}

export function sumCentavos(values: readonly number[]): number {
  let total = 0;
  for (const val of values) {
    if (Number.isFinite(val)) {
      total += Math.trunc(val);
    }
  }
  return total;
}

export function formatPHP(
  centavos: number,
  options?: { showDecimals?: boolean; discrete?: boolean }
): string {
  if (options?.discrete) return '₱••••';
  const safe = Number.isFinite(centavos) ? Math.trunc(centavos) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const pesos = Math.floor(abs / 100);
  const rem = abs % 100;
  const formattedPesos = pesos.toLocaleString('en-PH');
  const showDecimals = options?.showDecimals ?? rem !== 0;
  const suffix = showDecimals ? `.${String(rem).padStart(2, '0')}` : '';
  return `${negative ? '-' : ''}₱${formattedPesos}${suffix}`;
}

export function computeBalanceFromLedger(
  openingBalanceCentavos: number,
  entries: ReadonlyArray<{ direction: 'inflow' | 'outflow'; amountCentavos: number }>
): number {
  let balance = Math.trunc(openingBalanceCentavos);
  for (const entry of entries) {
    const amt = Math.max(0, Math.trunc(entry.amountCentavos));
    balance += entry.direction === 'inflow' ? amt : -amt;
  }
  return balance;
}
