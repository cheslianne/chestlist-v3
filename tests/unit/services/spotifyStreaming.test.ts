import { afterEach, describe, expect, it, vi } from 'vitest';
import { canStreamSpotifyHere } from '../../../apps/web/src/services/spotify';

afterEach(() => vi.unstubAllGlobals());

describe("canStreamSpotifyHere (Spotify's web player is silent on phones)", () => {
  it('uses the 30-second preview on Android phones', () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Infinix X6739) Chrome/131 Mobile Safari/537.36',
    });
    expect(canStreamSpotifyHere()).toBe(false);
  });
  it('trusts the browser when it says it is mobile', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0', userAgentData: { mobile: true } });
    expect(canStreamSpotifyHere()).toBe(false);
  });
  it('streams full songs on a computer', () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131 Safari/537.36',
      userAgentData: { mobile: false },
    });
    expect(canStreamSpotifyHere()).toBe(true);
  });
});
