/**
 * What logging out removes from this browser (ADR-067): the offline copy of money and settings,
 * unsent check-ins, song picks and the Spotify login. Everything here is also in the account.
 * Looks, such as dark mode and the bookshelf layout, stay.
 */
const PRIVATE_KEYS =
  /^chestlist_(fb_|ai_reads_|checkin_offline_|instant_songs_|spotify_(session|pkce|handoff|taste)_)/;

export function clearDeviceData(storage: Storage = window.localStorage): void {
  try {
    for (const key of Object.keys(storage)) {
      if (PRIVATE_KEYS.test(key)) storage.removeItem(key);
    }
  } catch {
    // storage unavailable: nothing was saved either
  }
}
