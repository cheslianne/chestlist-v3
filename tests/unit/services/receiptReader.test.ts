import { describe, expect, it } from 'vitest';
import { normalizeReceiptExtraction } from '../../../apps/api/src/services/receiptReader';

describe('normalizeReceiptExtraction (ADR-063)', () => {
  it('turns peso prices into centavos and keeps store, date and total', () => {
    const scan = normalizeReceiptExtraction({
      readable: true,
      store: '  Puregold   Cubao ',
      date: '2026-12-22',
      items: [
        { name: 'Eggs 12s', price: 108.5 },
        { name: 'Bear Brand 300g', price: '₱89.00' },
      ],
      total: 197.5,
    });
    expect(scan).toEqual({
      store: 'Puregold Cubao',
      date: '2026-12-22',
      items: [
        { name: 'Eggs 12s', priceCentavos: 10850 },
        { name: 'Bear Brand 300g', priceCentavos: 8900 },
      ],
      totalCentavos: 19750,
    });
  });

  it('drops lines without a name or a positive price, and bad dates', () => {
    const scan = normalizeReceiptExtraction({
      readable: true,
      date: '12/22/2026',
      items: [
        { name: '', price: 5 },
        { name: 'Change', price: -20 },
        { name: 'Rice 5kg', price: 290 },
      ],
    });
    expect(scan?.items).toEqual([{ name: 'Rice 5kg', priceCentavos: 29000 }]);
    expect(scan?.date).toBeNull();
    expect(scan?.totalCentavos).toBeNull();
  });

  it('returns null when it is not a readable receipt', () => {
    expect(normalizeReceiptExtraction({ readable: false, items: [] })).toBeNull();
    expect(
      normalizeReceiptExtraction({ readable: true, items: [{ name: 'x', price: 0 }] })
    ).toBeNull();
    expect(normalizeReceiptExtraction({})).toBeNull();
  });
});
