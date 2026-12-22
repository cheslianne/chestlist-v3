import React, { useRef, useState } from 'react';
import { Camera, Plus, X } from 'lucide-react';
import { StitchButton } from '../../components/ui';
import { formatPHP, parsePesoToCentavos } from '@chestlist/domain/money';
import { getManilaDateString } from '@chestlist/domain/dates';
import type { AccountWallet, ReceiptScan } from '@chestlist/domain/types';
import { compressMemoryPhotoFile } from '../../lib/photoCompress';
import { scanGroceryReceipt } from '../../services/planner';

export interface ReceiptLogInput {
  title: string;
  amountCentavos: number;
  accountId: string;
  date: string;
  merchant: string | null;
  note: string;
}

interface Line {
  key: number;
  name: string;
  price: string;
}

const pesoText = (c: number) => (c / 100).toFixed(2);

/**
 * Scan a grocery receipt (ADR-063): she picks a photo, the server reads items and prices,
 * she fixes anything wrong, picks the wallet that paid, and logs one Groceries expense.
 * The photo is shrunk to WebP on her device first and is never stored.
 */
export const ReceiptScanButton: React.FC<{
  accounts: AccountWallet[];
  money: (c: number) => string;
  onLogReceipt: (input: ReceiptLogInput) => Promise<void>;
  showToast?: (message: string) => void;
}> = ({ accounts, money, onLogReceipt, showToast }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [scan, setScan] = useState<ReceiptScan | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [accountId, setAccountId] = useState('');
  const [saving, setSaving] = useState(false);
  const nextKey = useRef(0);

  const openPicker = () => fileRef.current?.click();

  const onFile = async (file: File | undefined) => {
    if (!file || reading) return;
    setReading(true);
    try {
      const photo = await compressMemoryPhotoFile(file);
      const result = await scanGroceryReceipt(photo.fullDataUrl);
      setScan(result);
      setLines(
        result.items.map((it) => ({
          key: nextKey.current++,
          name: it.name,
          price: pesoText(it.priceCentavos),
        }))
      );
      setAccountId((prev) => prev || (accounts.length === 1 ? accounts[0].id : ''));
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not read the receipt.');
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const close = () => {
    setScan(null);
    setLines([]);
  };

  const priced = lines.map((l) => ({
    name: l.name.trim(),
    cents: l.price.trim() ? parsePesoToCentavos(l.price) : 0,
  }));
  const valid = priced.filter((l) => l.name && l.cents > 0);
  const total = valid.reduce((s, l) => s + l.cents, 0);
  const printedDiffers =
    scan?.totalCentavos != null && Math.abs(scan.totalCentavos - total) >= 100;
  const account = accounts.find((a) => a.id === accountId);
  const today = getManilaDateString();
  const date = scan?.date && scan.date <= today ? scan.date : today;

  const log = async () => {
    if (!account || valid.length === 0 || saving) return;
    setSaving(true);
    try {
      await onLogReceipt({
        title: `Groceries${scan?.store ? ` at ${scan.store}` : ''}`.slice(0, 120),
        amountCentavos: total,
        accountId: account.id,
        date,
        merchant: scan?.store ?? null,
        note: valid
          .map((l) => `${l.name} ${formatPHP(l.cents)}`)
          .join('\n')
          .slice(0, 1000),
      });
      close();
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not log the receipt.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />
      {!scan && (
        <StitchButton variant="outlined" size="sm" onClick={openPicker} disabled={reading}>
          <Camera className="h-4 w-4" aria-hidden="true" />
          <span>{reading ? 'Reading the receipt…' : 'Scan a receipt'}</span>
        </StitchButton>
      )}

      {scan && (
        <div
          role="region"
          aria-label="Receipt items to check"
          className="mt-4 w-full rounded-[18px] border border-[var(--c-border)] bg-[var(--c-card-pure)] p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-[18px] text-[var(--c-tertiary)]">
                Check the receipt{scan.store ? `: ${scan.store}` : ''}
              </h3>
              <p className="text-[12px] font-semibold text-[var(--c-muted)]">
                Fix any line that looks wrong. The photo isn&apos;t saved.
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close the receipt check without logging"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <ul className="mt-3 space-y-2">
            {lines.map((l, i) => (
              <li key={l.key} className="flex items-center gap-2">
                <input
                  value={l.name}
                  onChange={(e) =>
                    setLines((ls) =>
                      ls.map((x) => (x.key === l.key ? { ...x, name: e.target.value } : x))
                    )
                  }
                  maxLength={80}
                  autoComplete="off"
                  aria-label={`Item ${i + 1}`}
                  className="chest-input min-w-0 flex-1 px-3 py-2 text-[14px]"
                />
                <input
                  value={l.price}
                  onChange={(e) =>
                    setLines((ls) =>
                      ls.map((x) => (x.key === l.key ? { ...x, price: e.target.value } : x))
                    )
                  }
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label={`Price of item ${i + 1}`}
                  className="chest-input w-[104px] px-3 py-2 text-right text-[14px] tabular-numbers"
                />
                <button
                  type="button"
                  onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                  aria-label={`Remove ${l.name || `item ${i + 1}`}`}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() =>
              setLines((ls) => [...ls, { key: nextKey.current++, name: '', price: '' }])
            }
            className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-bold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add a line
          </button>

          <div className="mt-3 border-t border-[var(--c-border)] pt-3 space-y-3">
            <p className="text-[14px] font-bold text-[var(--c-tertiary)] tabular-numbers">
              Total: {money(total)}
              {printedDiffers && scan.totalCentavos != null && (
                <span className="block text-[12px] font-semibold text-[var(--c-muted)]">
                  The receipt says {money(scan.totalCentavos)}. Check for a missing or misread
                  line.
                </span>
              )}
            </p>
            <label className="flex flex-col gap-1 text-[12px] font-bold text-[var(--c-muted)]">
              Paid from
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="chest-input px-3 py-2 text-[14px]"
              >
                <option value="">Choose a wallet</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nickname || a.name}
                  </option>
                ))}
              </select>
            </label>
            <StitchButton
              onClick={() => void log()}
              disabled={saving || !account || valid.length === 0}
              className="w-full sm:w-auto"
            >
              {account
                ? `Log ${money(total)} from ${account.nickname || account.name}`
                : 'Choose a wallet to log it'}
            </StitchButton>
          </div>
        </div>
      )}
    </>
  );
};
