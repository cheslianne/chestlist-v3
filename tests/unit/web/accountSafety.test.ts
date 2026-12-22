// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { MIN_PASSWORD_LENGTH, newPasswordProblem } from '@chestlist/domain/password';
import { readAuthLink } from '@/lib/authLinks';
import { clearDeviceData } from '@/lib/clearDeviceData';

describe('logging out clears private copies from the browser (ADR-067)', () => {
  beforeEach(() => localStorage.clear());
  it('removes money, check-ins and Spotify, and keeps how the app looks', () => {
    const gone = ['chestlist_fb_user-1', 'chestlist_fb_user-2', 'chestlist_checkin_offline_v1', 'chestlist_spotify_session_v1', 'chestlist_spotify_taste_v1', 'chestlist_spotify_handoff_v1', 'chestlist_spotify_pkce_v1', 'chestlist_instant_songs_v1', 'chestlist_ai_reads_user-1_2026-12-22'];
    const kept = ['chestlist_color_mode', 'chestlist_library_layout', 'chestlist_spotify_client_id_v1', 'someone-elses-key'];
    for (const k of [...gone, ...kept]) localStorage.setItem(k, 'x');
    clearDeviceData();
    expect(Object.keys(localStorage).sort()).toEqual([...kept].sort());
  });
});

describe('emailed links', () => {
  it('knows a password reset link and an expired one', () => {
    const at = 'https://chestlist.onrender.com/';
    expect(readAuthLink(`${at}#access_token=a&refresh_token=b&type=recovery`)).toBe('recovery');
    expect(readAuthLink(`${at}#error=access_denied&error_code=otp_expired&error_description=x`)).toBe('expired');
    expect(readAuthLink(`${at}#access_token=a&type=signup`)).toBeNull();
    expect(readAuthLink(`${at}library`)).toBeNull();
  });
});

describe('new passwords', () => {
  it('need 12 characters, a letter and a number', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(12);
    expect(newPasswordProblem('')).toBeTruthy();
    expect(newPasswordProblem('short1')).toBeTruthy();
    expect(newPasswordProblem('onlyletterssss')).toBeTruthy();
    expect(newPasswordProblem('123456789012')).toBeTruthy();
    expect(newPasswordProblem('kape at pandesal 7')).toBeNull();
  });
});
