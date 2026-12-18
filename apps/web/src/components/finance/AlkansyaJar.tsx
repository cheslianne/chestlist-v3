import React, { useId } from 'react';
import { motion } from 'motion/react';
import type { ContainerSkin } from '@chestlist/domain/types';

/**
 * Alkansya (ADR-052): a glass jar, a bamboo tube or a glass piggy that fills with
 * Philippine coins as the goal grows. New coins drop in through the slot; a full one
 * gets a ribbon. Drawn in SVG, tinted from the theme; coins keep their metal colours.
 */

type Style = 'jar' | 'bamboo' | 'pig';

export function jarStyleFor(skin: ContainerSkin | string): Style {
  if (skin === 'piggy bank') return 'pig';
  if (skin === 'bamboo') return 'bamboo';
  return 'jar';
}

// Coin faces: [rim, face, inner] — ₱20 bimetal, ₱10, ₱5 (brass), ₱1 (silver).
const COINS = [
  ['var(--coin-silver-rim)', 'var(--coin-gold)', 'var(--coin-gold-hi)'],
  ['var(--coin-silver-rim)', 'var(--coin-silver)', 'var(--coin-silver-hi)'],
  ['var(--coin-gold-rim)', 'var(--coin-gold)', 'var(--coin-gold-hi)'],
  ['var(--coin-silver-rim)', 'var(--coin-silver)', 'var(--coin-silver-hi)'],
] as const;

const CAPACITY = 54;

/** Deterministic little wobble so the pile looks tossed, not gridded. */
const jitter = (i: number, k: number) => (((i * 9301 + k * 49297) % 233280) / 233280 - 0.5) * 2;

interface Area {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

const AREA: Record<Style, Area> = {
  jar: { left: 22, right: 98, bottom: 128, top: 40 },
  bamboo: { left: 40, right: 80, bottom: 124, top: 36 },
  pig: { left: 26, right: 96, bottom: 104, top: 50 },
};

function coinPositions(style: Style, count: number) {
  const a = AREA[style];
  const w = a.right - a.left;
  const perRow = style === 'bamboo' ? 3 : 6;
  const spacing = w / perRow;
  const rowH = (a.bottom - a.top) / Math.ceil(CAPACITY / perRow);
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    return {
      x: a.left + spacing / 2 + col * spacing + (row % 2 ? spacing / 3 : 0) + jitter(i, 1) * 2,
      y: a.bottom - 5 - row * rowH + jitter(i, 2) * 1.5,
      kind: (i * 7 + row) % 4,
      tilt: jitter(i, 3) * 14,
    };
  });
}

export interface AlkansyaJarProps {
  skin: ContainerSkin | string;
  /** 0..100 */
  percentage: number;
  size?: number;
  className?: string;
}

export const AlkansyaJar: React.FC<AlkansyaJarProps> = ({
  skin,
  percentage,
  size = 150,
  className,
}) => {
  const style = jarStyleFor(skin);
  const uid = useId().replace(/:/g, '');
  const pct = Math.max(0, Math.min(100, percentage));
  const count = Math.round((pct / 100) * CAPACITY);
  const coins = coinPositions(style, count);
  const full = pct >= 100;

  const glass = 'color-mix(in srgb, var(--c-water) 14%, transparent)';
  const glassEdge = 'color-mix(in srgb, var(--c-tertiary) 22%, transparent)';

  return (
    <svg
      viewBox="0 0 120 150"
      width={size}
      height={size * 1.25}
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={`${uid}in`}>
          {style === 'jar' && <rect x="20" y="34" width="80" height="98" rx="16" />}
          {style === 'bamboo' && <rect x="38" y="30" width="44" height="98" rx="6" />}
          {style === 'pig' && <ellipse cx="60" cy="80" rx="40" ry="30" />}
        </clipPath>
        <linearGradient id={`${uid}bam`} x1="0" x2="1">
          <stop offset="0" stopColor="var(--sk-bamboo-dark)" />
          <stop offset="0.35" stopColor="var(--sk-bamboo)" />
          <stop offset="1" stopColor="var(--sk-bamboo-dark)" />
        </linearGradient>
      </defs>

      {/* contact shadow */}
      <ellipse cx="60" cy="140" rx="44" ry="5" fill="var(--c-shadow)" />

      {/* back of the container */}
      {style === 'jar' && (
        <>
          <rect
            x="16"
            y="30"
            width="88"
            height="106"
            rx="20"
            fill={glass}
            stroke={glassEdge}
            strokeWidth="2"
          />
        </>
      )}
      {style === 'bamboo' && (
        <>
          <rect x="30" y="20" width="60" height="118" rx="10" fill={`url(#${uid}bam)`} />
          {[56, 96].map((y) => (
            <rect
              key={y}
              x="28"
              y={y}
              width="64"
              height="5"
              rx="2.5"
              fill="var(--sk-bamboo-node)"
            />
          ))}
          {/* carved window to see the coins */}
          <rect x="38" y="30" width="44" height="98" rx="6" fill="var(--sk-bamboo-inside)" />
        </>
      )}
      {style === 'pig' && (
        <>
          {[38, 70].map((x) => (
            <rect
              key={x}
              x={x}
              y="98"
              width="12"
              height="20"
              rx="5"
              fill="color-mix(in srgb, var(--c-alert) 30%, var(--c-card-pure))"
            />
          ))}
          <ellipse
            cx="60"
            cy="80"
            rx="44"
            ry="34"
            fill={glass}
            stroke={glassEdge}
            strokeWidth="2"
          />
        </>
      )}

      {/* coins */}
      <g clipPath={`url(#${uid}in)`}>
        {coins.map((c, i) => {
          const [rim, face, hi] = COINS[c.kind];
          // `initial` only runs when a coin mounts: coins already in the jar stay put and
          // only the ones a deposit adds fall in through the slot.
          return (
            <motion.g
              key={i}
              initial={{ y: -110, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{
                type: 'spring',
                stiffness: 260,
                damping: 20,
                delay: 0.08 + (i % 18) * 0.03,
              }}
            >
              <g transform={`rotate(${c.tilt} ${c.x} ${c.y})`}>
                <ellipse cx={c.x} cy={c.y + 1.4} rx="8.6" ry="3.6" fill={rim} />
                <ellipse cx={c.x} cy={c.y} rx="8.6" ry="3.6" fill={face} />
                <ellipse cx={c.x} cy={c.y - 0.3} rx="5" ry="1.9" fill={hi} opacity="0.8" />
              </g>
            </motion.g>
          );
        })}
      </g>

      {/* front: glass highlights, lid, slot, face */}
      {style === 'jar' && (
        <>
          <rect
            x="16"
            y="30"
            width="88"
            height="106"
            rx="20"
            fill="none"
            stroke={glassEdge}
            strokeWidth="2"
          />
          <rect
            x="24"
            y="40"
            width="7"
            height="72"
            rx="3.5"
            fill="var(--sk-light)"
            opacity="0.45"
          />
          <rect x="26" y="14" width="68" height="20" rx="6" fill="var(--c-primary)" />
          <rect x="26" y="14" width="68" height="6" rx="3" fill="var(--sk-light)" opacity="0.3" />
          <rect
            x="47"
            y="19"
            width="26"
            height="4"
            rx="2"
            fill="color-mix(in srgb, var(--c-tertiary) 70%, transparent)"
          />
        </>
      )}
      {style === 'bamboo' && (
        <>
          <ellipse cx="60" cy="20" rx="30" ry="6" fill="var(--sk-bamboo)" />
          <rect
            x="48"
            y="18"
            width="24"
            height="4"
            rx="2"
            fill="color-mix(in srgb, var(--c-tertiary) 75%, transparent)"
          />
          <rect x="34" y="26" width="4" height="104" rx="2" fill="var(--sk-light)" opacity="0.25" />
        </>
      )}
      {style === 'pig' && (
        <>
          <ellipse cx="60" cy="80" rx="44" ry="34" fill="none" stroke={glassEdge} strokeWidth="2" />
          <path
            d="M30 52 L26 34 L42 46 Z"
            fill="color-mix(in srgb, var(--c-alert) 30%, var(--c-card-pure))"
          />
          <path
            d="M90 52 L94 34 L78 46 Z"
            fill="color-mix(in srgb, var(--c-alert) 30%, var(--c-card-pure))"
          />
          <ellipse
            cx="104"
            cy="82"
            rx="9"
            ry="11"
            fill="color-mix(in srgb, var(--c-alert) 35%, var(--c-card-pure))"
          />
          <circle cx="102" cy="79" r="1.8" fill="var(--c-tertiary)" />
          <circle cx="102" cy="86" r="1.8" fill="var(--c-tertiary)" />
          <circle cx="86" cy="66" r="2.6" fill="var(--c-tertiary)" />
          <rect
            x="48"
            y="45"
            width="22"
            height="4"
            rx="2"
            fill="color-mix(in srgb, var(--c-tertiary) 70%, transparent)"
          />
          <path
            d="M28 62 Q34 54 44 52"
            stroke="var(--sk-light)"
            strokeWidth="4"
            strokeLinecap="round"
            fill="none"
            opacity="0.5"
          />
        </>
      )}

      {full && (
        <motion.g
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 14, delay: 0.6 }}
          style={{ originX: '60px', originY: '14px' }}
        >
          <path d="M46 10 L60 18 L74 10 L74 26 L60 18 L46 26 Z" fill="var(--c-secondary)" />
          <circle
            cx="60"
            cy="18"
            r="5"
            fill="var(--c-secondary)"
            stroke="var(--sk-light)"
            strokeWidth="1.5"
          />
        </motion.g>
      )}
    </svg>
  );
};
