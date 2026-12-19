import React from 'react';
import { motion } from 'motion/react';
import { EMOTIONS } from '@chestlist/domain/checkins';
import { springPop } from '../../lib/motion';
import { MoodSticker } from '../../components/ui';

/** Her bunny sticker for a mood (ADR-060). */
export const MoodFace: React.FC<{ moodKey: string; size?: number; label?: string }> = ({ moodKey, size = 28, label }) => (
  <MoodSticker moodKey={moodKey} size={size} label={label} />
);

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
