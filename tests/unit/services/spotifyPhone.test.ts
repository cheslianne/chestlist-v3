import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OPEN_SPOTIFY_APP_MESSAGE,
  pauseSpotifyPlayback,
  pickSpotifyAppDevice,
  playSpotifyClip,
} from '../../../apps/web/src/services/spotify';

const phoneUA = 'Mozilla/5.0 (Linux; Android 14; Infinix X6739) Chrome/131 Mobile Safari/537.36';

describe('pickSpotifyAppDevice', () => {
  it('prefers the active Spotify app, then a smartphone, and skips restricted devices', () => {
    expect(
      pickSpotifyAppDevice([
        { id: 'tv', is_active: false, is_restricted: true, type: 'TV' },
        { id: 'pc', is_active: false, is_restricted: false, type: 'Computer' },
        { id: 'phone', is_active: false, is_restricted: false, type: 'Smartphone' },
      ])
    ).toBe('phone');
    expect(
      pickSpotifyAppDevice([
        { id: 'phone', is_active: false, is_restricted: false, type: 'Smartphone' },
        { id: 'pc', is_active: true, is_restricted: false, type: 'Computer' },
      ])
    ).toBe('pc');
    expect(pickSpotifyAppDevice([])).toBeNull();
  });
});

describe('playing a picked part on a phone (Spotify Connect)', () => {
  const store = new Map<string, string>();
  let calls: Array<{ method: string; path: string; body?: unknown }> = [];

  beforeEach(() => {
    vi.useFakeTimers();
    store.clear();
    calls = [];
    const localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    vi.stubGlobal('window', {
      localStorage,
      setInterval: globalThis.setInterval,
      setTimeout: globalThis.setTimeout,
      clearInterval: globalThis.clearInterval,
      dispatchEvent: () => true,
    });
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('navigator', { userAgent: phoneUA });
    store.set(
      'chestlist_spotify_session_v1',
      JSON.stringify({
        accessToken: 'tok',
        refreshToken: 'r',
        expiresAt: Date.now() + 3_600_000,
        clientId: 'c',
        displayName: 'Ches',
        isPremium: true,
      })
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Fake Spotify Web API. `positions` are what /me/player reports, one per call (last repeats). */
  const stubSpotify = (devices: unknown[], positions: number[] = []) => {
    let reads = 0;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      const path = url.replace('https://api.spotify.com/v1', '');
      calls.push({
        method: init.method ?? 'GET',
        path,
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (path === '/me/player/devices') {
        return new Response(JSON.stringify({ devices }), { status: 200 });
      }
      if (path === '/me/player' && (init.method ?? 'GET') === 'GET') {
        const ms = positions[Math.min(reads, positions.length - 1)] ?? 0;
        reads += 1;
        return new Response(
          JSON.stringify({ is_playing: true, progress_ms: ms, item: { uri: 'spotify:track:abc' } }),
          { status: 200 }
        );
      }
      return new Response(null, { status: 204 });
    });
  };
  /** Runs a play call while fake time moves on. */
  const run = async (p: Promise<unknown>, ms: number) => {
    const settled = p.catch((e) => e);
    await vi.advanceTimersByTimeAsync(ms);
    return settled;
  };
  const phone = (over: Record<string, unknown> = {}) => ({
    id: 'phone-1',
    is_active: true,
    is_restricted: false,
    type: 'Smartphone',
    supports_volume: true,
    volume_percent: 70,
    ...over,
  });
  const clip = (over: Record<string, unknown> = {}) => ({
    ownerId: 'o',
    uri: 'spotify:track:abc',
    startSec: 62,
    endSec: 64,
    loop: false,
    onProgress: () => undefined,
    ...over,
  });
  const idx = (pred: (c: (typeof calls)[number]) => boolean) => calls.findIndex(pred);

  it('starts muted at the picked second, unmutes once there, and pauses at the end', async () => {
    stubSpotify([phone()], [62_300, 63_000, 64_000]);
    let ended = false;
    await run(playSpotifyClip(clip({ onEnded: () => (ended = true) })), 5000);

    const mute = idx((c) => c.path.startsWith('/me/player/volume?volume_percent=0'));
    const play = idx((c) => c.path.startsWith('/me/player/play'));
    const unmute = idx((c) => c.path.startsWith('/me/player/volume?volume_percent=70'));
    expect(mute).toBeGreaterThanOrEqual(0);
    expect(mute).toBeLessThan(play);
    expect(play).toBeLessThan(unmute);
    expect(calls[play].path).toContain('device_id=phone-1');
    expect(calls[play].body).toEqual({ uris: ['spotify:track:abc'], position_ms: 62000 });
    expect(ended).toBe(true);
    expect(calls.some((c) => c.path === '/me/player/pause')).toBe(true);
  });

  it('makes an idle Spotify app the active player before starting, so the start second is kept', async () => {
    stubSpotify([phone({ is_active: false })], [62_100]);
    await run(playSpotifyClip(clip()), 3000);
    const transfer = idx((c) => c.path === '/me/player' && c.method === 'PUT');
    const play = idx((c) => c.path.startsWith('/me/player/play'));
    expect(transfer).toBeGreaterThanOrEqual(0);
    expect(calls[transfer].body).toEqual({ device_ids: ['phone-1'], play: false });
    expect(transfer).toBeLessThan(play);
    await pauseSpotifyPlayback('o');
  });

  it('jumps to the part while still muted when Spotify starts at 0:00', async () => {
    stubSpotify([phone()], [1_000, 1_400, 90_200]);
    await run(playSpotifyClip(clip({ startSec: 90, endSec: 120 })), 3000);
    const seek = idx((c) => c.path.startsWith('/me/player/seek?position_ms=90000'));
    const unmute = idx((c) => c.path.startsWith('/me/player/volume?volume_percent=70'));
    expect(seek).toBeGreaterThanOrEqual(0);
    expect(seek).toBeLessThan(unmute);
    await pauseSpotifyPlayback('o');
  });

  it('always puts the volume back, even if Spotify never reaches the part', async () => {
    stubSpotify([phone()], [0]);
    await run(playSpotifyClip(clip({ startSec: 90, endSec: 120 })), 6000);
    expect(calls.some((c) => c.path.startsWith('/me/player/volume?volume_percent=70'))).toBe(true);
    await pauseSpotifyPlayback('o');
  });

  it('does not touch the volume when Spotify does not allow it', async () => {
    stubSpotify([phone({ supports_volume: false })], [62_000]);
    await run(playSpotifyClip(clip()), 3000);
    expect(calls.some((c) => c.path.startsWith('/me/player/volume'))).toBe(false);
    await pauseSpotifyPlayback('o');
  });

  it('asks to open the Spotify app when no device is available', async () => {
    stubSpotify([]);
    let message = '';
    const err = await run(playSpotifyClip(clip({ onError: (m: string) => (message = m) })), 100);
    expect(err).toBeInstanceOf(Error);
    expect(message).toBe(OPEN_SPOTIFY_APP_MESSAGE);
  });

  it('pauses the Spotify app when the person taps pause in Chestlist', async () => {
    stubSpotify([phone()], [10_000]);
    await run(playSpotifyClip(clip({ startSec: 10, endSec: 40, loop: true })), 2000);
    await pauseSpotifyPlayback('o');
    expect(calls.at(-1)).toMatchObject({ method: 'PUT', path: '/me/player/pause' });
  });
});
