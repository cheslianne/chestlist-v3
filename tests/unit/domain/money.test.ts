import { describe, expect, it } from 'vitest';
import {
  computeBalanceFromLedger,
  formatPHP,
  parsePesoToCentavos,
  sumCentavos,
} from '../../../src/domain/money';

describe('src/domain/money (R-1 to R-5, R-36)', () => {
  it('parses peso strings and numbers to exact integer centavos without float drift', () => {
    expect(parsePesoToCentavos('19.99')).toBe(1999);
    expect(parsePesoToCentavos('₱1,250.50')).toBe(125050);
    expect(parsePesoToCentavos('0.1')).toBe(10);
    expect(parsePesoToCentavos(123.45)).toBe(12345);
    expect(parsePesoToCentavos('-50.25')).toBe(-5025);
    expect(parsePesoToCentavos('invalid')).toBe(0);
  });

  it('sums integer centavos accurately (0.10 + 0.20 === 0.30)', () => {
    const a = parsePesoToCentavos('0.10');
    const b = parsePesoToCentavos('0.20');
    expect(sumCentavos([a, b])).toBe(30);
    expect(formatPHP(sumCentavos([a, b]), { showDecimals: true })).toBe('₱0.30');
  });

  it('formats PHP values and honors Discrete Mode masking', () => {
    expect(formatPHP(150000)).toBe('₱1,500');
    expect(formatPHP(150075)).toBe('₱1,500.75');
    expect(formatPHP(-25000)).toBe('-₱250');
    expect(formatPHP(150000, { discrete: true })).toBe('₱••••');
  });

  it('derives account balance strictly from opening balance and ledger entries', () => {
    const balance = computeBalanceFromLedger(100000, [
      { direction: 'inflow', amountCentavos: 50000 },
      { direction: 'outflow', amountCentavos: 17550 },
      { direction: 'outflow', amountCentavos: 2450 },
    ]);
    expect(balance).toBe(130000);
  });
});
