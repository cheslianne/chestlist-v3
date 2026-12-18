import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SupabaseNotesStore } from '../../../apps/api/src/services/notesStore';
import { decryptText, isEncryptedPayload } from '../../../apps/api/src/services/crypto';
import type { ServerConfig } from '../../../apps/api/src/config';

type Row = Record<string, unknown>;

/** Tiny stand-in for the Supabase table API used by encryptLegacyDiaryRows. */
function fakeAdmin(rows: Row[]) {
  return {
    from: () => ({
      select: async () => ({ data: rows.map((r) => ({ ...r })), error: null }),
      update: (patch: Row) => ({
        eq: (_c1: string, id: unknown) => ({
          eq: async (_c2: string, userId: unknown) => {
            const row = rows.find((r) => r.id === id && r.user_id === userId);
            if (row) Object.assign(row, patch);
            return { error: null };
          },
        }),
      }),
    }),
  };
}

const key = crypto.randomBytes(32).toString('hex');

function makeStore(rows: Row[]) {
  const store = new SupabaseNotesStore({
    supabaseUrl: 'https://example.supabase.co',
    supabaseServiceRoleKey: 'test',
    diaryEncryptionKey: key,
  } as ServerConfig);
  (store as unknown as { admin: unknown }).admin = fakeAdmin(rows);
  return store;
}

describe('older diary rows get encrypted (SECURITY.md P0)', () => {
  it('moves plain bodies into ciphertext and seals title, place and AI fields', async () => {
    const rows: Row[] = [
      {
        id: 'a', user_id: 'u1', content: 'old private words', body_ciphertext: null,
        title: 'Old title', location: 'Dorm', ai_summary: 'A tired day', ai_themes: ['school', 'rest'],
      },
      { id: 'b', user_id: 'u1', content: '', body_ciphertext: null, title: null, location: null, ai_summary: null, ai_themes: null },
    ];
    const store = makeStore(rows);
    expect(await store.encryptLegacyDiaryRows()).toBe(1);

    const a = rows[0];
    expect(a.content).toBe('');
    expect(isEncryptedPayload(a.body_ciphertext as string)).toBe(true);
    expect(decryptText(a.body_ciphertext as string, key)).toBe('old private words');
    for (const col of ['title', 'location', 'ai_summary']) {
      expect(isEncryptedPayload(a[col] as string)).toBe(true);
    }
    expect((a.ai_themes as string[]).every((t) => isEncryptedPayload(t))).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/old private words|Old title|Dorm|A tired day|school/);

    // Second run changes nothing.
    expect(await store.encryptLegacyDiaryRows()).toBe(0);
  });
});
