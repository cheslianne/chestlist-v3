import React, { useMemo, useSyncExternalStore } from 'react';
import { motion } from 'motion/react';
import { ClayIcon } from '../../components/ui';
import { gridHourRange, layoutTimeGrid, manilaMinuteOfDay } from '@chestlist/domain/dayTimeline';
import { formatMinuteOfDay } from '@chestlist/domain/planner';
import type { ExternalCalendarEvent, TimeBlock } from '@chestlist/domain/types';
import { iconForActivity } from '../overview/DayTimeline';
import { springSoft, stagger } from '../../lib/motion';
import { cn } from '../../lib/cn';

const PX_PER_MIN = 1.1;

const subscribeClock = (cb: () => void) => {
  const id = window.setInterval(cb, 30_000);
  return () => window.clearInterval(id);
};
const noop = () => () => {};

interface Item {
  id: string;
  title: string;
  startMinute: number;
  endMinute: number;
  color: string;
  done: boolean;
  google: boolean;
  block?: TimeBlock;
}

/**
 * Planner day grid (ADR-055): an hour rail, blocks placed by time, overlapping blocks side by
 * side, Google events dashed, and a "now" line that moves. Tap a block to edit it.
 */
export const TimeGrid: React.FC<{
  blocks: TimeBlock[];
  googleEvents: ExternalCalendarEvent[];
  isToday: boolean;
  onEditBlock: (block: TimeBlock) => void;
}> = ({ blocks, googleEvents, isToday, onEditBlock }) => {
  const now = useSyncExternalStore(
    isToday ? subscribeClock : noop,
    () => (isToday ? manilaMinuteOfDay() : null),
    () => null
  );

  const items: Item[] = useMemo(
    () => [
      ...blocks.map((b) => ({
        id: b.id,
        title: b.title,
        startMinute: b.startMinute,
        endMinute: b.endMinute,
        color: b.color || 'var(--c-primary)',
        done: b.isCompleted,
        google: false,
        block: b,
      })),
      ...googleEvents
        .filter((e) => e.startMinute != null && e.endMinute != null && !e.allDay)
        .map((e) => ({
          id: `g-${e.id}`,
          title: e.title,
          startMinute: e.startMinute as number,
          endMinute: e.endMinute as number,
          color: 'var(--c-secondary)',
          done: false,
          google: true,
        })),
    ],
    [blocks, googleEvents]
  );

  const placement = useMemo(() => new Map(layoutTimeGrid(items).map((p) => [p.id, p])), [items]);
  const { startHour, endHour } = gridHourRange(items);
  const top = (m: number) => (m - startHour * 60) * PX_PER_MIN;
  const height = (endHour - startHour) * 60 * PX_PER_MIN;
  const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);

  return (
    <div className="relative rounded-[18px] sk-well p-3" aria-label="Day grid">
      <div className="relative" style={{ height }}>
        {hours.map((h) => (
          <div
            key={h}
            className="absolute inset-x-0 flex items-start gap-2"
            style={{ top: top(h * 60) }}
            aria-hidden="true"
          >
            <span className="w-12 -translate-y-1/2 text-right text-[11px] font-bold text-[var(--c-muted)] tabular">
              {formatMinuteOfDay(h * 60).replace(':00', '')}
            </span>
            <span className="mt-0 h-px flex-1 bg-[var(--c-border)]" />
          </div>
        ))}

        <ol className="absolute inset-y-0 left-14 right-1">
          {items
            .slice()
            .sort((a, b) => a.startMinute - b.startMinute)
            .map((it, i) => {
              const p = placement.get(it.id) ?? { lane: 0, lanes: 1 };
              const h = Math.max(26, (it.endMinute - it.startMinute) * PX_PER_MIN - 3);
              const short = h < 46;
              const label = `${it.title}, ${formatMinuteOfDay(it.startMinute)} to ${formatMinuteOfDay(it.endMinute)}${
                it.google ? ', from Google Calendar' : ''
              }${it.done ? ', done' : ''}`;
              const body = (
                <>
                  <span className="flex min-w-0 items-center gap-1.5">
                    {!short && <ClayIcon name={iconForActivity(it.title)} size={18} />}
                    <span
                      className={cn(
                        'truncate text-[13px] font-extrabold',
                        it.done && 'line-through opacity-70'
                      )}
                    >
                      {it.title}
                    </span>
                  </span>
                  {!short && (
                    <span className="block truncate text-[11px] font-semibold opacity-80 tabular">
                      {formatMinuteOfDay(it.startMinute)} – {formatMinuteOfDay(it.endMinute)}
                    </span>
                  )}
                </>
              );
              const style: React.CSSProperties = {
                top: top(it.startMinute) + 1.5,
                height: h,
                left: `calc(${(p.lane / p.lanes) * 100}% + ${p.lane ? 3 : 0}px)`,
                width: `calc(${100 / p.lanes}% - ${p.lanes > 1 ? 3 : 0}px)`,
                backgroundColor: `color-mix(in srgb, ${it.color} 22%, var(--c-card-pure))`,
                color: 'var(--c-tertiary)',
                borderLeft: `4px ${it.google ? 'dashed' : 'solid'} ${it.color}`,
              };
              return (
                <motion.li
                  key={it.id}
                  className="absolute"
                  style={{
                    top: style.top,
                    left: style.left,
                    width: style.width,
                    height: style.height,
                  }}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ ...springSoft, delay: stagger(i, 0.05) }}
                >
                  {it.block ? (
                    <button
                      type="button"
                      onClick={() => onEditBlock(it.block as TimeBlock)}
                      aria-label={`Edit ${label}`}
                      className="sk-press flex h-full w-full flex-col justify-start overflow-hidden rounded-[10px] px-2.5 py-1.5 text-left shadow-[var(--sk-card-shadow)] cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
                      style={{
                        backgroundColor: style.backgroundColor,
                        color: style.color,
                        borderLeft: style.borderLeft,
                      }}
                    >
                      {body}
                    </button>
                  ) : (
                    <div
                      aria-label={label}
                      className="flex h-full w-full flex-col overflow-hidden rounded-[10px] border border-dashed border-[var(--c-secondary)]/60 px-2.5 py-1.5"
                      style={{
                        backgroundColor: style.backgroundColor,
                        color: style.color,
                        borderLeft: style.borderLeft,
                      }}
                    >
                      {body}
                    </div>
                  )}
                </motion.li>
              );
            })}
        </ol>

        {now !== null && now >= startHour * 60 && now <= endHour * 60 && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute left-12 right-0 flex items-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, top: top(now) }}
            transition={{ duration: 0.6 }}
          >
            <span className="h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-[var(--c-alert)]" />
            <span className="h-0.5 flex-1 bg-[var(--c-alert)]" />
          </motion.div>
        )}
      </div>
      {items.length === 0 && (
        <p className="absolute inset-x-0 top-1/3 text-center text-[13px] font-semibold text-[var(--c-muted)]">
          No blocks yet. Add one above.
        </p>
      )}
    </div>
  );
};
