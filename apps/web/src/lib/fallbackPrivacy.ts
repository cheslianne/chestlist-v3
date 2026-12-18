/**
 * What may be kept in the browser's offline fallback copy (SECURITY.md P0, ADR-006).
 *
 * For a real (server-backed) account the Diary lives only on the server, encrypted, behind
 * the PIN, so diary entries are never written to browser storage. In demo/local mode the
 * browser is the only store, so entries stay, minus the AI fields.
 */
type WithDiary = { diaryEntries?: unknown[]; notes?: unknown[] };

const AI_FIELDS = ['detectedLanguage', 'aiSummary', 'aiEnergy', 'aiThemes', 'analyzedHash'] as const;

function stripAi(entries: unknown[] | undefined): unknown[] {
  return (entries ?? []).map((e) => {
    if (!e || typeof e !== 'object') return e;
    const copy = { ...(e as Record<string, unknown>) };
    for (const k of AI_FIELDS) delete copy[k];
    return copy;
  });
}

export function stripPrivateForFallback<T extends WithDiary>(state: T, serverBacked: boolean): T {
  if (serverBacked) return { ...state, diaryEntries: [], notes: [] };
  const entries = stripAi(state.diaryEntries);
  return { ...state, diaryEntries: entries, notes: entries };
}

/** True when a stored fallback copy still holds diary entries (written by an older version). */
export function fallbackHadPrivate(stored: WithDiary | null | undefined): boolean {
  return Boolean(stored && ((stored.diaryEntries?.length ?? 0) > 0 || (stored.notes?.length ?? 0) > 0));
}
