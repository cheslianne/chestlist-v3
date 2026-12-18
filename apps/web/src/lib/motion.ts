import type { Transition } from 'motion/react';

/**
 * Shared motion presets (ADR-049). All motion/react animations also respect the
 * phone's "reduce motion" setting through <MotionConfig reducedMotion="user"> in main.tsx.
 */
export const springSoft: Transition = { type: 'spring', stiffness: 260, damping: 30 };
export const springPop: Transition = { type: 'spring', stiffness: 520, damping: 26 };
export const easeSoft: Transition = { duration: 0.7, ease: [0.16, 1, 0.3, 1] };

/** Stagger delay for the i-th item of a group (bars, rows, segments). */
export const stagger = (i: number, step = 0.045, base = 0.05): number => base + i * step;

/** Draw-in for SVG strokes (rings, gauges, check marks). */
export const drawIn = (delay = 0): Transition => ({ duration: 0.9, ease: [0.16, 1, 0.3, 1], delay });
