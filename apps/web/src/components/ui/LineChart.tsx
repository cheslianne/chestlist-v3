import * as React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/cn';

export interface LinePoint {
  /** Short x label, e.g. "Dec 14". */
  label: string;
  value: number;
}

export interface AnimatedLineChartProps {
  points: LinePoint[];
  /** Optional dashed pace line, e.g. where she'd be saving evenly toward the target. */
  pace?: LinePoint[];
  format: (v: number) => string;
  label: string;
  height?: number;
  color?: string;
  className?: string;
}

const PAD = { top: 16, right: 16, bottom: 28, left: 8 };

/** Smooth curve through points (monotone-ish cubic), so the line never overshoots badly. */
function smoothPath(pts: Array<[number, number]>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${pts[0][0]} ${pts[0][1]}`;
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const cx = (x0 + x1) / 2;
    d += ` C${cx} ${y0} ${cx} ${y1} ${x1} ${y1}`;
  }
  return d;
}

/**
 * Line chart (ADR-053): the line draws itself in, the area under it fades up, points pop in
 * one after another, and a dashed pace line can sit behind it. Hover or tap shows a value.
 */
export const AnimatedLineChart: React.FC<AnimatedLineChartProps> = ({
  points,
  pace,
  format,
  label,
  height = 220,
  color = 'var(--c-secondary)',
  className,
}) => {
  const id = React.useId().replace(/:/g, '');
  const [active, setActive] = React.useState<number | null>(null);
  // Draw in real pixels so labels stay 12px however wide the card is.
  const boxRef = React.useRef<HTMLDivElement>(null);
  const [W, setW] = React.useState(600);
  React.useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w > 0) setW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height;
  const all = [...points, ...(pace ?? [])].map((p) => p.value);
  const max = Math.max(1, ...all) * 1.1;
  const n = Math.max(points.length, pace?.length ?? 0);
  const x = (i: number) => PAD.left + (n <= 1 ? 0 : (i / (n - 1)) * (W - PAD.left - PAD.right));
  const y = (v: number) => PAD.top + (1 - v / max) * (H - PAD.top - PAD.bottom);
  const xy = points.map((p, i) => [x(i), y(p.value)] as [number, number]);
  const line = smoothPath(xy);
  const area = xy.length
    ? `${line} L${xy[xy.length - 1][0]} ${H - PAD.bottom} L${xy[0][0]} ${H - PAD.bottom} Z`
    : '';
  const paceLine = pace ? smoothPath(pace.map((p, i) => [x(i), y(p.value)])) : '';
  const tickEvery = Math.max(1, Math.ceil(n / 6));
  const shown = active ?? points.length - 1;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    xy.forEach(([cx], i) => {
      if (Math.abs(cx - px) < Math.abs(xy[best][0] - px)) best = i;
    });
    setActive(best);
  };

  return (
    <figure className={cn('w-full', className)}>
      {points.length > 0 && (
        <p className="mb-2 text-[13px] font-semibold text-[var(--c-muted)]" aria-live="polite">
          <span className="text-[var(--c-tertiary)] font-extrabold tabular">
            {format(points[shown].value)}
          </span>{' '}
          · {points[shown].label}
        </p>
      )}
      <div ref={boxRef} className="w-full">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          height={H}
          className="block w-full touch-none select-none"
          role="img"
          aria-label={label}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setActive(null)}
        >
          <defs>
            <linearGradient id={`a${id}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" style={{ stopColor: color, stopOpacity: 0.32 }} />
              <stop offset="1" style={{ stopColor: color, stopOpacity: 0 }} />
            </linearGradient>
            <filter id={`s${id}`} x="-5%" y="-20%" width="110%" height="140%">
              <feDropShadow
                dx="0"
                dy="4"
                stdDeviation="3"
                floodColor="var(--c-shadow)"
                floodOpacity="0.9"
              />
            </filter>
          </defs>

          {[0.25, 0.5, 0.75, 1].map((g) => (
            <line
              key={g}
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y((max * g) / 1.1)}
              y2={y((max * g) / 1.1)}
              stroke="var(--c-border)"
              strokeWidth="1"
            />
          ))}

          {paceLine && (
            <motion.path
              d={paceLine}
              fill="none"
              stroke="var(--c-muted)"
              strokeWidth="2"
              strokeDasharray="6 6"
              opacity={0.6}
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.6 }}
              transition={{ duration: 0.6, delay: 0.2 }}
            />
          )}

          {area && (
            <motion.path
              d={area}
              fill={`url(#a${id})`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8, delay: 0.5 }}
            />
          )}
          {line && (
            <motion.path
              d={line}
              fill="none"
              stroke={color}
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              filter={`url(#s${id})`}
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
            />
          )}

          {active !== null && (
            <line
              x1={xy[active][0]}
              x2={xy[active][0]}
              y1={PAD.top}
              y2={H - PAD.bottom}
              stroke="var(--c-border-strong)"
              strokeWidth="1.5"
              strokeDasharray="3 4"
            />
          )}

          {xy.map(([cx, cy], i) => (
            <motion.circle
              key={i}
              cx={cx}
              cy={cy}
              r={active === i || (active === null && i === xy.length - 1) ? 7 : 4.5}
              fill="var(--c-card-pure)"
              stroke={color}
              strokeWidth="3"
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{
                type: 'spring',
                stiffness: 500,
                damping: 20,
                delay: 0.3 + (i / Math.max(1, xy.length)) * 0.9,
              }}
              style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
            />
          ))}

          {Array.from({ length: n }, (_, i) =>
            (i % tickEvery === 0 && n - 1 - i >= tickEvery) || i === n - 1 ? (
              <text
                key={i}
                x={x(i)}
                y={H - 8}
                textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}
                fontSize="12"
                fontWeight="600"
                fill="var(--c-muted)"
              >
                {(points[i] ?? pace?.[i])?.label}
              </text>
            ) : null
          )}
        </svg>
      </div>
      <ul className="sr-only">
        {points.map((p) => (
          <li key={p.label}>
            {p.label}: {format(p.value)}
          </li>
        ))}
      </ul>
    </figure>
  );
};
