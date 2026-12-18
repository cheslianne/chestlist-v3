import React from 'react';
import { motion } from 'motion/react';
import { formatPHP } from '@chestlist/domain/money';
import { drawIn } from '../../lib/motion';

const MAX_CUPS = 12;

/**
 * Installment cups (ADR-052): one filled cup per payment logged, then empty cups for the
 * payments still to go at her average payment, and a ring for how much is paid.
 */
export const DebtCups: React.FC<{
  paymentsMade: number;
  paidCentavos: number;
  remainingCentavos: number;
  percentagePaid: number;
  /** When she set the number of installments, cups are exact instead of estimated. */
  installmentCount?: number | null;
}> = ({ paymentsMade, paidCentavos, remainingCentavos, percentagePaid, installmentCount }) => {
  const total = paidCentavos + remainingCentavos;
  const exact = Boolean(installmentCount && installmentCount > 0);
  const each = exact ? Math.round(total / (installmentCount as number)) : 0;
  const avg = paymentsMade > 0 ? Math.round(paidCentavos / paymentsMade) : 0;
  // Exact: a cup fills for every full installment's worth paid (extra or partial payments count by amount).
  const exactFilled = exact
    ? remainingCentavos <= 0
      ? (installmentCount as number)
      : Math.min((installmentCount as number) - 1, Math.floor(paidCentavos / Math.max(1, each)))
    : 0;
  const estLeft = remainingCentavos <= 0 ? 0 : avg > 0 ? Math.ceil(remainingCentavos / avg) : 1;
  const filled = Math.min(exact ? exactFilled : paymentsMade, MAX_CUPS);
  const empty = exact
    ? Math.min((installmentCount as number) - exactFilled, Math.max(0, MAX_CUPS - filled))
    : Math.min(estLeft, Math.max(0, MAX_CUPS - filled));
  const cups = [...Array(filled).fill(true), ...Array(empty).fill(false)] as boolean[];
  const pct = Math.max(0, Math.min(100, percentagePaid));
  const r = 22;
  const c = 2 * Math.PI * r;

  return (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <ol
          className="flex flex-wrap gap-1.5"
          aria-label={
            exact
              ? `${exactFilled} of ${installmentCount} installments paid`
              : `${paymentsMade} payments made`
          }
        >
          {cups.map((done, i) => (
            <motion.li
              key={i}
              initial={{ opacity: 0, y: 6, scale: 0.8 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', stiffness: 420, damping: 22, delay: 0.05 + i * 0.04 }}
              aria-hidden="true"
            >
              <svg viewBox="0 0 24 30" width="22" height="27">
                {/* cup body */}
                <path
                  d="M4 7h16l-2 19a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"
                  fill={done ? 'var(--c-primary)' : 'var(--c-card-pure)'}
                  stroke={done ? 'var(--c-primary)' : 'var(--c-border-strong)'}
                  strokeWidth="1.5"
                />
                {/* lid and straw */}
                <rect
                  x="3"
                  y="4"
                  width="18"
                  height="4"
                  rx="2"
                  fill={done ? 'var(--c-primary-hover)' : 'var(--c-soft)'}
                />
                {done && (
                  <path
                    d="M8 13l3 3 5-6"
                    fill="none"
                    stroke="var(--sk-light)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </svg>
            </motion.li>
          ))}
          {paymentsMade > MAX_CUPS && (
            <li className="self-center text-[12px] font-bold text-[var(--c-muted)]">
              +{paymentsMade - MAX_CUPS}
            </li>
          )}
        </ol>
        <p className="mt-1.5 text-[12px] font-semibold text-[var(--c-muted)]">
          {remainingCentavos <= 0
            ? 'All paid'
            : exact
              ? `${exactFilled} of ${installmentCount} installments · ${formatPHP(each)} each`
              : paymentsMade === 0
                ? 'No payments logged yet'
                : `${paymentsMade} paid · about ${estLeft} more at ${formatPHP(avg)} (estimate)`}
        </p>
      </div>

      <div className="relative h-14 w-14 shrink-0" role="img" aria-label={`${pct}% paid`}>
        <svg viewBox="0 0 56 56" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="28" cy="28" r={r} fill="none" stroke="var(--c-soft)" strokeWidth="6" />
          <motion.circle
            cx="28"
            cy="28"
            r={r}
            fill="none"
            stroke="var(--c-secondary)"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={c}
            initial={{ strokeDashoffset: c }}
            animate={{ strokeDashoffset: c * (1 - pct / 100) }}
            transition={drawIn(0.2)}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[12px] font-extrabold text-[var(--c-tertiary)] tabular">
          {pct}%
        </span>
      </div>
    </div>
  );
};

/** Rubber-stamp "PAID" that thumps onto a settled debt. */
export const PaidStamp: React.FC = () => (
  <motion.span
    aria-hidden="true"
    initial={{ scale: 2.2, opacity: 0, rotate: -24 }}
    animate={{ scale: 1, opacity: 0.9, rotate: -12 }}
    transition={{ type: 'spring', stiffness: 380, damping: 16, delay: 0.2 }}
    className="pointer-events-none absolute right-6 top-1/2 -translate-y-1/2 rounded-[8px] border-[3px] border-[var(--c-secondary)] px-3 py-0.5 text-[22px] font-extrabold tracking-[0.2em] text-[var(--c-secondary)]"
  >
    PAID
  </motion.span>
);
