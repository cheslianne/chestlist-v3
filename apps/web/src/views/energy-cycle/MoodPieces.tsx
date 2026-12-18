import React from 'react';
import { motion } from 'motion/react';
import { EMOTIONS } from '@chestlist/domain/checkins';
import { springPop } from '../../lib/motion';

type Mouth = 'grin' | 'smile' | 'cat' | 'flat' | 'frown' | 'wobble' | 'o' | 'pout';
type Eyes = 'dot' | 'happy' | 'sleepy' | 'teary' | 'star';
const FACE: Record<string, { mouth: Mouth; eyes: Eyes; extra?: 'sweat' | 'zzz' | 'sparkle' | 'puff' }> = {
  excited: { mouth: 'grin', eyes: 'star', extra: 'sparkle' },
  happy: { mouth: 'smile', eyes: 'happy' },
  productive: { mouth: 'cat', eyes: 'dot', extra: 'sparkle' },
  normal: { mouth: 'flat', eyes: 'dot' },
  sad: { mouth: 'frown', eyes: 'teary' },
  stressed: { mouth: 'wobble', eyes: 'dot', extra: 'sweat' },
  nervous: { mouth: 'o', eyes: 'dot', extra: 'sweat' },
  annoyed: { mouth: 'pout', eyes: 'dot', extra: 'puff' },
  bored: { mouth: 'flat', eyes: 'sleepy' },
  tired: { mouth: 'o', eyes: 'sleepy', extra: 'zzz' },
  unwell: { mouth: 'wobble', eyes: 'sleepy' },
};

const MOUTH: Record<Mouth, string> = {
  grin: 'M13 19.5 Q16 24.5 19 19.5 Z',
  smile: 'M13.5 19.8 Q16 22.6 18.5 19.8',
  cat: 'M13 20 Q14.5 21.8 16 20 Q17.5 21.8 19 20',
  flat: 'M14 20.8 L18 20.8',
  frown: 'M13.8 21.8 Q16 19.4 18.2 21.8',
  wobble: 'M13 21 Q14 20 15 21 T17 21 T19 20.6',
  o: 'M16 20.8 m-1.3 0 a1.3 1.5 0 1 0 2.6 0 a1.3 1.5 0 1 0 -2.6 0',
  pout: 'M14.5 21.4 Q16 20.2 17.5 21.4',
};

const Eye: React.FC<{ x: number; kind: Eyes; ink: string }> = ({ x, kind, ink }) => {
  if (kind === 'happy')
    return <path d={`M${x - 1.8} 15 Q${x} 12.8 ${x + 1.8} 15`} stroke={ink} strokeWidth="1.5" fill="none" strokeLinecap="round" />;
  if (kind === 'sleepy')
    return <path d={`M${x - 1.8} 14.2 Q${x} 15.9 ${x + 1.8} 14.2`} stroke={ink} strokeWidth="1.5" fill="none" strokeLinecap="round" />;
  if (kind === 'star')
    return (
      <path
        d={`M${x} 11.6 L${x + 0.7} 13.4 L${x + 2.2} 13.6 L${x + 1} 14.6 L${x + 1.4} 16.3 L${x} 15.3 L${x - 1.4} 16.3 L${x - 1} 14.6 L${x - 2.2} 13.6 L${x - 0.7} 13.4 Z`}
        fill={ink}
      />
    );
  return (
    <g>
      <ellipse cx={x} cy={14.4} rx={1.7} ry={2} fill={ink} />
      <circle cx={x + 0.6} cy={13.6} r={0.6} style={{ fill: 'var(--sk-light)' }} />
      {kind === 'teary' && <path d={`M${x + 1.2} 16.4 q0.9 1.6 0 2.4 q-0.9 -0.8 0 -2.4 z`} fill="var(--c-water)" />}
    </g>
  );
};

/** Original clay mood face (ADR-057): pastel tint of the emotion color, blush cheeks, shiny eyes. */
export const MoodFace: React.FC<{ moodKey: string; size?: number; label?: string }> = ({
  moodKey,
  size = 28,
  label,
}) => {
  const em = EMOTIONS.find((e) => e.key === moodKey);
  const f = FACE[moodKey] ?? FACE.normal;
  const base = em?.color ?? 'var(--c-muted)';
  const ink = 'var(--sk-face-ink)';
  const id = `mf-${moodKey}`;
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        <radialGradient id={id} cx="36%" cy="30%" r="78%">
          <stop offset="0%" style={{ stopColor: 'var(--sk-light)' }} />
          <stop offset="55%" style={{ stopColor: `color-mix(in srgb, ${base} 55%, var(--sk-light))` }} />
          <stop offset="100%" style={{ stopColor: `color-mix(in srgb, ${base} 85%, var(--sk-light))` }} />
        </radialGradient>
      </defs>
      <ellipse cx="16" cy="28.6" rx="9" ry="1.6" fill="var(--c-shadow)" opacity="0.35" />
      <circle cx="16" cy="16" r="12.5" fill={`url(#${id})`} />
      <ellipse cx="12.4" cy="9.6" rx="3" ry="1.6" transform="rotate(-25 12.4 9.6)" style={{ fill: 'var(--sk-light)' }} opacity="0.7" />
      <ellipse cx="10" cy="18.4" rx="2" ry="1.2" fill="var(--phase-menstrual)" opacity="0.35" />
      <ellipse cx="22" cy="18.4" rx="2" ry="1.2" fill="var(--phase-menstrual)" opacity="0.35" />
      <Eye x={12.4} kind={f.eyes} ink={ink} />
      <Eye x={19.6} kind={f.eyes} ink={ink} />
      <path
        d={MOUTH[f.mouth]}
        stroke={ink}
        strokeWidth="1.4"
        fill={f.mouth === 'grin' || f.mouth === 'o' ? ink : 'none'}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {f.extra === 'sweat' && <path d="M25 8 q1.6 2.6 0 4 q-1.6 -1.4 0 -4 z" fill="var(--c-water)" />}
      {f.extra === 'zzz' && (
        <path d="M23.5 5 h3 l-3 3 h3" stroke={ink} strokeWidth="1.1" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {f.extra === 'sparkle' && (
        <path d="M26 4 l0.7 1.8 l1.8 0.7 l-1.8 0.7 l-0.7 1.8 l-0.7 -1.8 l-1.8 -0.7 l1.8 -0.7 z" fill="var(--c-sticky-border)" />
      )}
      {f.extra === 'puff' && (
        <path d="M24 6.5 l1.5 1.5 M27 6 l-0.5 2 M27.5 9 l-2 0" stroke={ink} strokeWidth="1.1" strokeLinecap="round" />
      )}
    </svg>
  );
};

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/**
 * Mood month (ADR-057): the selected month as a calendar, each day showing the first mood
 * from that night's check-in, and a count per mood under it. Moods come from the check-in
 * only; Diary text and Diary moods never reach this view (ADR-021).
 */
export const MoodMonth: React.FC<{ date: string; moodsByDate: Record<string, readonly string[]> }> = ({
  date,
  moodsByDate,
}) => {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const keyOf = (label: string) => EMOTIONS.find((e) => e.label === label)?.key ?? null;
  const counts = new Map<string, number>();
  const cells = Array.from({ length: days }, (_, i) => {
    const d = `${date.slice(0, 8)}${String(i + 1).padStart(2, '0')}`;
    const labels = moodsByDate[d] ?? [];
    labels.forEach((l) => {
      const k = keyOf(l);
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
    });
    return { d, first: labels[0] ?? null, all: labels };
  });
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-7 gap-1 text-center" aria-hidden="true">
        {WEEKDAYS.map((w) => (
          <span key={w} className="text-[12px] font-bold text-[var(--c-muted)]">
            {w}
          </span>
        ))}
      </div>
      <ul className="grid grid-cols-7 gap-1" aria-label="Moods this month">
        {Array.from({ length: lead }, (_, i) => (
          <li key={`b${i}`} aria-hidden="true" />
        ))}
        {cells.map((c, i) => {
          const k = c.first ? keyOf(c.first) : null;
          const future = c.d > date;
          return (
            <li
              key={c.d}
              className="aspect-square rounded-[10px] sk-well flex items-center justify-center relative"
              aria-label={`${c.d}: ${c.all.length ? c.all.join(', ') : future ? 'upcoming' : 'no mood logged'}`}
            >
              {k ? (
                <motion.span
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ ...springPop, delay: 0.015 * i }}
                >
                  <MoodFace moodKey={k} size={32} />
                </motion.span>
              ) : (
                <span className="text-[12px] font-bold text-[var(--c-muted)] opacity-70 tabular">{i + 1}</span>
              )}
            </li>
          );
        })}
      </ul>
      {ranked.length === 0 ? (
        <p className="text-[13px] font-semibold text-[var(--c-muted)]">
          Moods from your night check-in will fill this calendar.
        </p>
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label="Mood counts this month">
          {ranked.map(([k, n]) => {
            const label = EMOTIONS.find((e) => e.key === k)?.label ?? k;
            return (
              <li key={k} className="sk-raised rounded-full pl-1 pr-3 py-1 inline-flex items-center gap-1.5">
                <MoodFace moodKey={k} size={24} />
                <span className="text-[13px] font-extrabold text-[var(--c-tertiary)]">{label}</span>
                <span className="text-[13px] font-bold text-[var(--c-muted)] tabular">{n}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
