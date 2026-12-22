/**
 * Suggested routine steps (ADR-063), shaped from what Ches asked for on Dec 22:
 * a 4 AM walk instead of breakfast, vitamins right after it, study in the morning,
 * and a book at night with her own page count. She adds them with one tap and edits freely.
 */
export type RoutineKind = 'morning' | 'night';

export const DEFAULT_READING_PAGES = 10;
export const MAX_READING_PAGES = 200;

/** Which kind of routine this is, from its name or icon; null for her own routines. */
export function routineKindOf(r: { name: string; icon: string }): RoutineKind | null {
  const n = r.name.toLowerCase();
  if (n.includes('morning') || r.icon === 'sun') return 'morning';
  if (n.includes('night') || n.includes('evening') || r.icon === 'moon') return 'night';
  return null;
}

export function readingStep(pages: number): string {
  const p = Math.min(MAX_READING_PAGES, Math.max(1, Math.round(pages) || DEFAULT_READING_PAGES));
  return `Read a book: ${p} page${p === 1 ? '' : 's'}`;
}

export function suggestedRoutineSteps(kind: RoutineKind, pages = DEFAULT_READING_PAGES): string[] {
  return kind === 'morning'
    ? [
        'Drink a glass of water',
        'Walk at 4 AM',
        'Take my vitamins',
        'Morning skincare: cleanser, moisturizer, sunscreen',
        'Study',
        'Set my Top 3 for today',
      ]
    : [
        "Log today's expenses",
        'Pack my bag for tomorrow',
        'Night skincare',
        readingStep(pages),
        'Phone away',
        'Night check-in',
      ];
}

/** Suggested steps she doesn't have yet (case and spacing ignored; any "Read a book" counts). */
export function missingSuggestedSteps(
  kind: RoutineKind,
  existing: readonly string[],
  pages = DEFAULT_READING_PAGES
): string[] {
  const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');
  const have = new Set(existing.map(norm));
  const hasReading = existing.some((t) => norm(t).startsWith('read a book'));
  return suggestedRoutineSteps(kind, pages).filter((s) =>
    s.startsWith('Read a book') ? !hasReading : !have.has(norm(s))
  );
}
