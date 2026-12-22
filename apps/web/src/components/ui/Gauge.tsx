import * as React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/cn';
import { drawIn } from '../../lib/motion';

export interface HalfGaugeProps {
  value: number;
  /** Value that fills the whole arc (usually the daily goal). */
  max: number;
  /** Screen-reader sentence, e.g. "19,538 steps of an 8,000 goal". Empty when the parent already says it. */
  label: string;
  tone?: string;
  ticks?: number;
  className?: string;
  /** Center content: the big number and its caption. */
  children?: React.ReactNode;
}

const CX = 100;
const CY = 104;
const R = 80;

/**
 * Half-circle gauge with engraved ticks; the arc draws in and the pointer sweeps to the value.
 */
export const HalfGauge: React.FC<HalfGaugeProps> = ({
  value,
  max,
  label,
  tone = 'var(--c-water)',
  ticks = 11,
  className,
  children,
}) => {
  const f = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  const arc = `M${CX - R} ${CY} A${R} ${R} 0 0 1 ${CX + R} ${CY}`;
  const id = React.useId().replace(/:/g, '');
  // Start at 0 and sweep to the value after mount (reduced motion skips the transition via CSS).
  const [sweep, setSweep] = React.useState(0);
  React.useEffect(() => {
    const raf = requestAnimationFrame(() => setSweep(f));
    return () => cancelAnimationFrame(raf);
  }, [f]);

  return (
    <div
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      className={cn('relative mx-auto w-full max-w-[300px]', className)}
    >
      <svg viewBox="0 0 200 116" className="block w-full" aria-hidden="true">
        <defs>
          <linearGradient id={`g${id}`} x1="0" x2="1" y1="0" y2="0">
            <stop
              offset="0"
              style={{ stopColor: `color-mix(in srgb, ${tone} 55%, var(--c-card-pure))` }}
            />
            <stop offset="1" style={{ stopColor: tone }} />
          </linearGradient>
        </defs>
        <path d={arc} fill="none" stroke="var(--c-soft)" strokeWidth={20} strokeLinecap="round" />
        <motion.path
          d={arc}
          fill="none"
          stroke={`url(#g${id})`}
          strokeWidth={20}
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: f }}
          transition={drawIn(0.1)}
        />
        {Array.from({ length: ticks }, (_, i) => {
          const a = Math.PI - (i / (ticks - 1)) * Math.PI;
          const r1 = R - 17;
          const r2 = R - (i % 5 === 0 ? 24 : 21);
          const p = (r: number, dy = 0) =>
            [CX + r * Math.cos(a), CY - r * Math.sin(a) + dy] as const;
          const [x1, y1] = p(r1);
          const [x2, y2] = p(r2);
          const [hx1, hy1] = p(r1, 0.8);
          const [hx2, hy2] = p(r2, 0.8);
          return (
            <g key={i}>
              <line
                x1={hx1}
                y1={hy1}
                x2={hx2}
                y2={hy2}
                stroke="var(--sk-highlight)"
                strokeWidth={1.4}
                strokeLinecap="round"
              />
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="var(--c-border-strong)"
                strokeWidth={1.4}
                strokeLinecap="round"
              />
            </g>
          );
        })}
        {/* Plain CSS rotation: SVG transform-origin in view-box units is reliable here */}
        <g
          style={{
            transformBox: 'view-box',
            transformOrigin: `${CX}px ${CY}px`,
            transform: `rotate(${sweep * 180}deg)`,
            transition: 'transform 900ms cubic-bezier(0.16, 1, 0.3, 1) 100ms',
          }}
        >
          <path
            d={`M${CX - R - 12} ${CY - 4.5} L${CX - R + 6} ${CY} L${CX - R - 12} ${CY + 4.5} Z`}
            fill="var(--c-tertiary)"
            stroke="var(--c-card-pure)"
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
        </g>
      </svg>
      {children && (
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center text-center">
          {children}
        </div>
      )}
    </div>
  );
};
