import React from 'react';
import { motion } from 'motion/react';

export interface ChestyIllustrationProps {
  stage: 1 | 2 | 3 | 4 | 5;
  equippedHat?: string | null;
  equippedAccessory?: string | null;
  equippedAura?: string | null;
  happy?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ChestyIllustrationProps['size']>, string> = {
  sm: 'w-16 h-16',
  md: 'w-24 h-24',
  lg: 'w-36 h-36',
};

const STAGE_PALETTE: Record<
  1 | 2 | 3 | 4 | 5,
  {
    body: string;
    bodyShade: string;
    lid: string;
    lidHighlight: string;
    trim: string;
    clasp: string;
  }
> = {
  1: {
    body: '#C98A6B',
    bodyShade: '#B47455',
    lid: '#D79D7F',
    lidHighlight: '#E6B79E',
    trim: '#8A5640',
    clasp: '#E8C47A',
  },
  2: {
    body: '#B86E52',
    bodyShade: '#9F5A40',
    lid: '#CA8164',
    lidHighlight: '#DDA086',
    trim: '#6D4332',
    clasp: '#E5B85B',
  },
  3: {
    body: '#AE5F45',
    bodyShade: '#934C35',
    lid: '#C47358',
    lidHighlight: '#D9937B',
    trim: '#5D3628',
    clasp: '#ECC05F',
  },
  4: {
    body: '#A2513B',
    bodyShade: '#883F2B',
    lid: '#BC664E',
    lidHighlight: '#D58A74',
    trim: '#522C21',
    clasp: '#F4CB68',
  },
  5: {
    body: '#9C4A33',
    bodyShade: '#7F3824',
    lid: '#B86147',
    lidHighlight: '#DE987F',
    trim: '#4A251B',
    clasp: '#F8D477',
  },
};

/**
 * Cozy original SVG companion ("Chesty") for Phase F (R-32..R-34).
 * Renders all 5 Evolution Stages and every Closet item across Hat, Accessory, and Aura slots.
 * Strictly independent from Planner's daily Checklist Companion (R-27..R-28).
 */
export const ChestyIllustration: React.FC<ChestyIllustrationProps> = ({
  stage,
  equippedHat = null,
  equippedAccessory = null,
  equippedAura = null,
  happy = false,
  size = 'md',
  className = '',
}) => {
  const p = STAGE_PALETTE[stage] ?? STAGE_PALETTE[1];
  const renderKey = `${stage}-${equippedHat ?? 'none'}-${equippedAccessory ?? 'none'}-${equippedAura ?? 'none'}`;

  return (
    <motion.svg
      key={renderKey}
      initial={{ scale: 0.94, opacity: 0.88 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24 }}
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className={`${SIZE_CLASSES[size]} shrink-0 ${className}`}
    >
      {/* Aura Layer (behind Chesty) */}
      {equippedAura === 'aura-warm' && (
        <g>
          <circle cx="60" cy="64" r="46" fill="var(--c-primary-soft)" opacity="0.92" />
          <circle cx="60" cy="64" r="36" fill="var(--c-primary)" opacity="0.16" />
          <circle cx="24" cy="40" r="3.2" fill="var(--c-primary)" opacity="0.45" />
          <circle cx="96" cy="42" r="2.8" fill="var(--c-primary)" opacity="0.4" />
          <circle cx="94" cy="84" r="2.4" fill="var(--c-primary)" opacity="0.35" />
        </g>
      )}

      {equippedAura === 'aura-stars' && (
        <g>
          <circle cx="60" cy="64" r="45" fill="var(--c-secondary-soft)" opacity="0.6" />
          <path
            d="M23 30 L25 36 L31 38 L25 40 L23 46 L21 40 L15 38 L21 36 Z"
            fill="#E5B85B"
          />
          <path
            d="M96 26 L97.5 31 L102.5 32.5 L97.5 34 L96 39 L94.5 34 L89.5 32.5 L94.5 31 Z"
            fill="#E5B85B"
          />
          <path
            d="M19 74 L20.5 78 L24.5 79.5 L20.5 81 L19 85 L17.5 81 L13.5 79.5 L17.5 78 Z"
            fill="var(--c-primary)"
            opacity="0.7"
          />
          <circle cx="100" cy="70" r="2.5" fill="#E5B85B" />
          <circle cx="34" cy="22" r="2" fill="var(--c-secondary)" opacity="0.7" />
        </g>
      )}

      {/* Stage 5 subtle warm hearth halo even without aura */}
      {stage === 5 && !equippedAura && (
        <circle cx="60" cy="66" r="42" fill="var(--c-primary-soft)" opacity="0.55" />
      )}

      {/* Soft ground shadow */}
      <ellipse cx="60" cy="99" rx="34" ry="7" fill="var(--c-soft)" />

      {/* Little wooden feet */}
      <rect x="33" y="88" width="11" height="9" rx="4.5" fill={p.trim} />
      <rect x="76" y="88" width="11" height="9" rx="4.5" fill={p.trim} />

      {/* Chest Main Lower Body */}
      <rect x="26" y="57" width="68" height="36" rx="12" fill={p.body} />
      <path d="M26 81 H94 V83 C94 88.5 89.5 93 84 93 H36 C30.5 93 26 88.5 26 83 V81 Z" fill={p.bodyShade} />

      {/* Chest Vertical Wood Straps */}
      <rect x="36" y="57" width="6" height="36" fill={p.trim} opacity="0.34" />
      <rect x="78" y="57" width="6" height="36" fill={p.trim} opacity="0.34" />

      {/* Chest Rounded Lid */}
      <path
        d="M24 54 C24 41 34 34 60 34 C86 34 96 41 96 54 V58 C96 60.2 94.2 62 92 62 H28 C25.8 62 24 60.2 24 58 V54 Z"
        fill={p.lid}
      />
      {/* Warm lid highlight */}
      <path
        d="M36 41 C44 37.5 76 37.5 84 41"
        stroke={p.lidHighlight}
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.7"
      />
      {/* Lid Straps */}
      <path d="M36 37.5 V62 H42 V36.5 Z" fill={p.trim} opacity="0.36" />
      <path d="M78 36.5 V62 H84 V37.5 Z" fill={p.trim} opacity="0.36" />

      {/* Lid Divider Band */}
      <rect x="24" y="56" width="72" height="5.5" rx="2.75" fill={p.trim} />

      {/* Stage 2+ Corner Rivets */}
      {stage >= 2 && (
        <g fill={p.clasp}>
          <circle cx="39" cy="58.7" r="1.7" />
          <circle cx="81" cy="58.7" r="1.7" />
          <circle cx="39" cy="86" r="1.5" opacity="0.85" />
          <circle cx="81" cy="86" r="1.5" opacity="0.85" />
        </g>
      )}

      {/* Center Clasp / Lock Emblem */}
      <rect x="54" y="52.5" width="12" height="12" rx="4" fill={p.clasp} stroke={p.trim} strokeWidth="1.8" />
      {stage >= 5 ? (
        /* Stage 5 Golden Hearth Heart Emblem */
        <path
          d="M60 61.5 C57.2 59.4 56.5 57.5 57.8 56.4 C58.7 55.6 59.7 56.1 60 56.9 C60.3 56.1 61.3 55.6 62.2 56.4 C63.5 57.5 62.8 59.4 60 61.5 Z"
          fill="#B85D43"
        />
      ) : (
        <circle cx="60" cy="58.5" r="2" fill={p.trim} />
      )}

      {/* Stage 3+ Cozy Side Lantern Charm */}
      {stage >= 3 && (
        <g>
          <path d="M94 64 Q102 64 102 70" stroke={p.trim} strokeWidth="2" strokeLinecap="round" />
          <rect x="97.5" y="70" width="9" height="11" rx="3.5" fill="#F8D882" stroke={p.trim} strokeWidth="1.6" />
          <circle cx="102" cy="75.5" r="2.2" fill="#FFFDF5" />
        </g>
      )}

      {/* Stage 4+ Starlight Lid Emblems */}
      {stage >= 4 && (
        <g fill="#F8D882">
          <path d="M60 40 L61.3 43.3 L64.5 44.5 L61.3 45.7 L60 49 L58.7 45.7 L55.5 44.5 L58.7 43.3 Z" />
          <circle cx="49" cy="46" r="1.6" opacity="0.9" />
          <circle cx="71" cy="46" r="1.6" opacity="0.9" />
        </g>
      )}

      {/* Friendly Face (Eyes, Rosy Cheeks, Gentle Smile) */}
      <g>
        {happy ? (
          <>
            <path d="M44 74 Q47.5 70 51 74" stroke="#36221A" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M69 74 Q72.5 70 76 74" stroke="#36221A" strokeWidth="2.6" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="47.5" cy="73.5" r="3.3" fill="#36221A" />
            <circle cx="48.6" cy="72.3" r="1.1" fill="#FFFFFF" />
            <circle cx="72.5" cy="73.5" r="3.3" fill="#36221A" />
            <circle cx="73.6" cy="72.3" r="1.1" fill="#FFFFFF" />
          </>
        )}
        {/* Rosy Cheeks */}
        <ellipse cx="40.5" cy="78.5" rx="4.2" ry="2.4" fill="#E88B7B" opacity="0.65" />
        <ellipse cx="79.5" cy="78.5" rx="4.2" ry="2.4" fill="#E88B7B" opacity="0.65" />
        {/* Warm Smile */}
        <path
          d={happy ? 'M55 77.5 Q60 83 65 77.5' : 'M56.5 78.2 Q60 81.5 63.5 78.2'}
          stroke="#36221A"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </g>

      {/* Accessory: Study Glasses */}
      {equippedAccessory === 'acc-glasses' && (
        <g stroke="#3B251B" strokeWidth="2.1" fill="#FFFDF8" fillOpacity="0.22">
          <circle cx="47.5" cy="73.5" r="6.8" />
          <circle cx="72.5" cy="73.5" r="6.8" />
          <path d="M54.3 73.5 H65.7" strokeLinecap="round" />
          <path d="M40.7 72.5 L34 70.5" strokeLinecap="round" />
          <path d="M79.3 72.5 L86 70.5" strokeLinecap="round" />
        </g>
      )}

      {/* Accessory: Cozy Sage Scarf */}
      {equippedAccessory === 'acc-scarf' && (
        <g>
          <rect x="25" y="61" width="70" height="7.5" rx="3.75" fill="#6D8C54" stroke="#455B34" strokeWidth="1.5" />
          <path d="M35 61.5 V68 M47 61.5 V68 M73 61.5 V68 M85 61.5 V68" stroke="#8FB073" strokeWidth="1.5" />
          <rect x="75" y="66" width="10" height="17" rx="3.5" fill="#6D8C54" stroke="#455B34" strokeWidth="1.5" />
          <path d="M77 83 V86 M80 83 V86 M83 83 V86" stroke="#455B34" strokeWidth="1.5" strokeLinecap="round" />
        </g>
      )}

      {/* Accessory: Tiny Desk Iced Coffee */}
      {equippedAccessory === 'acc-coffee' && (
        <g>
          <path d="M22 72 L24 66" stroke="#6D8C54" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M13 76 L15.2 94 H25.8 L28 76 Z" fill="#F2E2D2" stroke="#6D4332" strokeWidth="1.6" />
          <path d="M14.2 82 L15.2 94 H25.8 L26.8 82 Z" fill="#B67E58" />
          <rect x="11.5" y="73.5" width="18" height="3.2" rx="1.6" fill="#FFFFFF" stroke="#6D4332" strokeWidth="1.4" />
          <rect x="17.5" y="83" width="3.2" height="3.2" rx="0.6" fill="#FFFDF8" opacity="0.7" />
          <rect x="21.5" y="85.5" width="2.8" height="2.8" rx="0.6" fill="#FFFDF8" opacity="0.65" />
        </g>
      )}

      {/* Hat Layer (on top of Chesty's lid) */}
      {equippedHat === 'hat-beret' && (
        <g>
          <path d="M60 22 Q62 17 65 18" stroke="#6D2F20" strokeWidth="2.4" strokeLinecap="round" />
          <path
            d="M34 36 C33 25 46 20 62 21 C76 22 87 28 84 36 C78 39 42 39 34 36 Z"
            fill="#B85D43"
            stroke="#7A3624"
            strokeWidth="1.8"
          />
          <path d="M44 26 Q58 23 73 27" stroke="#DF9882" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
        </g>
      )}

      {equippedHat === 'hat-sprout' && (
        <g>
          <path d="M60 35 V21" stroke="#4D6B37" strokeWidth="3.2" strokeLinecap="round" />
          <path
            d="M60 26 C48 25 43 17 47 12 C55 12 60 18 60 26 Z"
            fill="#6D8C54"
            stroke="#455B34"
            strokeWidth="1.5"
          />
          <path
            d="M60 23 C72 22 77 14 73 9 C65 9 60 15 60 23 Z"
            fill="#84A667"
            stroke="#455B34"
            strokeWidth="1.5"
          />
        </g>
      )}

      {equippedHat === 'hat-sakura' && (
        <g>
          <path
            d="M59 32 C48 22 37 25 39 33 C41 38 51 37 59 33 Z"
            fill="#E598AE"
            stroke="#A55169"
            strokeWidth="1.6"
          />
          <path
            d="M61 32 C72 22 83 25 81 33 C79 38 69 37 61 33 Z"
            fill="#E598AE"
            stroke="#A55169"
            strokeWidth="1.6"
          />
          <circle cx="60" cy="32.5" r="4.5" fill="#F2B8C9" stroke="#A55169" strokeWidth="1.6" />
        </g>
      )}

      {equippedHat === 'hat-crown' && (
        <g>
          <path
            d="M41 36 L44 20 L53 28 L60 17 L67 28 L76 20 L79 36 Z"
            fill="#F1C359"
            stroke="#8B6318"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="44" cy="19" r="2.2" fill="#FFF2C2" stroke="#8B6318" strokeWidth="1.2" />
          <circle cx="60" cy="16" r="2.6" fill="#FFF2C2" stroke="#8B6318" strokeWidth="1.2" />
          <circle cx="76" cy="19" r="2.2" fill="#FFF2C2" stroke="#8B6318" strokeWidth="1.2" />
          <circle cx="60" cy="30" r="2.2" fill="#B85D43" />
        </g>
      )}
    </motion.svg>
  );
};
