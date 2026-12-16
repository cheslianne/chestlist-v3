/**
 * Diary written/edited times (ADR-046). Times come from the entry's own `createdAt` and
 * `updatedAt` (epoch ms) and are shown in Manila time. Saves within a couple of minutes of
 * writing (mood reading, the first autosave) don't count as an edit. Zero I/O.
 */

/** A change counts as an edit only after this gap. */
export const DIARY_EDIT_GAP_MS = 2 * 60 * 1000;

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/** "Dec 16, 2026, 9:40 PM" in Manila time. */
export function formatDiaryTime(epochMs: number): string {
  return formatter.format(new Date(epochMs));
}

/** "Written Dec 16, 2026, 9:40 PM · Edited Dec 17, 2026, 7:05 AM" (Edited only when changed later). */
export function diaryTimesLabel(
  createdAt: number | undefined,
  updatedAt: number | undefined
): string | null {
  if (!createdAt || !Number.isFinite(createdAt)) return null;
  const written = `Written ${formatDiaryTime(createdAt)}`;
  if (updatedAt && Number.isFinite(updatedAt) && updatedAt - createdAt >= DIARY_EDIT_GAP_MS) {
    return `${written} · Edited ${formatDiaryTime(updatedAt)}`;
  }
  return written;
}
