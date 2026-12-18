import React from 'react';
import { motion } from 'motion/react';
import { EMOTIONS } from '@chestlist/domain/checkins';
import { springPop } from '../../lib/motion';

type Mouth = 'grin' | 'smile' | 'flat' | 'frown' | 'wobble' | 'o';
const FACE: Record<string, { mouth: Mouth; brows?: 'up' | 'down' | 'tilt'; sleepy?: boolean }> = {
  excited: { mouth: 'grin', brows: 'up' },
  happy: { mouth: 'smile' },
  productive: { mouth: 'smile', brows: 'down' },
  normal: { mouth: 'flat' },
  sad: { mouth: 'frown', brows: 'tilt' },
  stressed: { mouth: 'wobble', brows: 'tilt' },
  nervous: { mouth: 'o', brows: 'tilt' },
  annoyed: { mouth: 'flat', brows: 'down' },
  bored: { mouth: 'flat', sleepy: true },
  tired: { mouth: 'o', sleepy: true },
  unwell: { mouth: 'wobble' },
};

const MOUTH: Record<Mouth, string> = {
  grin: 'M11 20 Q16 27 21 20 Z',
  smile: 'M11.5 20 Q16 24.5 20.5 20',
  flat: 'M12 21.5 L20 21.5',
  frown: 'M11.5 23 Q16 18.5 20.5 23',
  wobble: 'M11 22 Q13 20 15 22 T19 22 T21 21',
  o: 'M16 20 m-2 0 a2 2.3 0 1 0 4 0 a2 2.3 0 1 0 -4 0',
};

/** Original clay mood face (ADR-057), tinted with the emotion's own color. */
export const MoodFace: React.FC<{ moodKey: string; size?: number; label?: string }> = ({
  moodKey,
  size = 28,
  label,
}) => {
  const em = EMOTIONS.find((e) => e.key === moodKey);
  const f = FACE[moodKey] ?? FACE.normal;
  const ink = 'var(--c-tertiary)';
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
        <radialGradient id={id} cx="35%" cy="30%" r="75%">
          <stop offset="0%" style={{ stopColor: 'var(--sk-light)', stopOpacity: 0.55 }} />
          <stop offset="45%" stopColor={em?.color ?? 'var(--c-muted)'} stopOpacity="1" />
          <stop offset="100%" stopColor={em?.color ?? 'var(--c-muted)'} stopOpacity="1" />
        </radialGradient>
      </defs>
      <circle cx="16" cy="17" r="13.5" fill="var(--c-shadow)" opacity="0.35" />
      <circle cx="16" cy="16" r="13.5" fill={`url(#${id})`} />
      {f.sleepy ? (
        <>
          <path d="M9.5 14 Q11.5 15.5 13.5 14" stroke={ink} strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <path d="M18.5 14 Q20.5 15.5 22.5 14" stroke={ink} strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="11.5" cy="14" r="1.7" fill={ink} />
          <circle cx="20.5" cy="14" r="1.7" fill={ink} />
        </>
      )}
      {f.brows === 'up' && (
        <path d="M9.5 10 Q11.5 8.5 13.5 10 M18.5 10 Q20.5 8.5 22.5 10" stroke={ink} strokeWidth="1.3" fill="none" strokeLinecap="round" />
      )}
      {f.brows === 'down' && (
        <path d="M9.5 9.5 L13.5 11 M22.5 9.5 L18.5 11" stroke={ink} strokeWidth="1.3" fill="none" strokeLinecap="round" />
      )}
      {f.brows === 'tilt' && (
        <path d="M9.5 11 L13.5 9.5 M22.5 11 L18.5 9.5" stroke={ink} strokeWidth="1.3" fill="none" strokeLinecap="round" />
      )}
      <path
        d={MOUTH[f.mouth]}
        stroke={ink}
        strokeWidth="1.7"
        fill={f.mouth === 'grin' || f.mouth === 'o' ? ink : 'none'}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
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
                  <MoodFace moodKey={k} size={26} />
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
                <MoodFace moodKey={k} size={22} />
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
