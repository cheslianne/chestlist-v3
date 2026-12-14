import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OPEN_SPOTIFY_APP_MESSAGE,
  pauseSpotifyPlayback,
  pickSpotifyAppDevice,
  playSpotifyClip,
} from '../../../src/services/spotify';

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

  const stubSpotify = (devices: unknown[]) =>
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      const path = url.replace('https://api.spotify.com/v1', '');
      calls.push({
        method: init.method ?? 'GET',
        path,
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (path === '/me/player/devices')
        return new Response(JSON.stringify({ devices }), { status: 200 });
      return new Response(null, { status: 204 });
    });

  it('plays the full song in the Spotify app from the picked second, then pauses at the end', async () => {
    stubSpotify([{ id: 'phone-1', is_active: true, is_restricted: false, type: 'Smartphone' }]);
    const progress: number[] = [];
    let ended = false;
    await playSpotifyClip({
      ownerId: 'o',
      uri: 'spotify:track:abc',
      startSec: 62,
      endSec: 64,
      loop: false,
      onProgress: (s) => progress.push(s),
      onEnded: () => {
        ended = true;
      },
    });
    const play = calls.find((c) => c.path.startsWith('/me/player/play'))!;
    expect(play.method).toBe('PUT');
    expect(play.path).toContain('device_id=phone-1');
    expect(play.body).toEqual({ uris: ['spotify:track:abc'], position_ms: 62000 });

    await vi.advanceTimersByTimeAsync(3500);
    // The phone app may ignore position_ms, so Chestlist also jumps to the picked part.
    expect(
      calls.some(
        (c) => c.method === 'PUT' && c.path.startsWith('/me/player/seek?position_ms=62000')
      )
    ).toBe(true);
    expect(ended).toBe(true);
    expect(calls.some((c) => c.path === '/me/player/pause' && c.method === 'PUT')).toBe(true);
    expect(Math.max(...progress)).toBeGreaterThanOrEqual(63.7);
  });

  it('jumps again when Spotify reports it is still near 0:00', async () => {
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      const path = url.replace('https://api.spotify.com/v1', '');
      calls.push({ method: init.method ?? 'GET', path });
      if (path === '/me/player/devices') {
        return new Response(
          JSON.stringify({
            devices: [{ id: 'phone-1', is_active: true, is_restricted: false, type: 'Smartphone' }],
          }),
          { status: 200 }
        );
      }
      if (path === '/me/player') {
        return new Response(
          JSON.stringify({
            is_playing: true,
            progress_ms: 2000,
            item: { uri: 'spotify:track:abc' },
          }),
          { status: 200 }
        );
      }
      return new Response(null, { status: 204 });
    });
    await playSpotifyClip({
      ownerId: 'o',
      uri: 'spotify:track:abc',
      startSec: 90,
      endSec: 120,
      loop: false,
      onProgress: () => undefined,
    });
    await vi.advanceTimersByTimeAsync(4000);
    const seeks = calls.filter((c) => c.path.startsWith('/me/player/seek?position_ms=90000'));
    expect(seeks.length).toBeGreaterThanOrEqual(2);
    await pauseSpotifyPlayback('o');
  });

  it('asks to open the Spotify app when no device is available', async () => {
    stubSpotify([]);
    let message = '';
    await expect(
      playSpotifyClip({
        ownerId: 'o',
        uri: 'spotify:track:abc',
        startSec: 0,
        endSec: 30,
        loop: false,
        onProgress: () => undefined,
        onError: (m) => {
          message = m;
        },
      })
    ).rejects.toThrow();
    expect(message).toBe(OPEN_SPOTIFY_APP_MESSAGE);
  });

  it('pauses the Spotify app when the person taps pause in Chestlist', async () => {
    stubSpotify([{ id: 'phone-1', is_active: true, is_restricted: false, type: 'Smartphone' }]);
    await playSpotifyClip({
      ownerId: 'o',
      uri: 'spotify:track:abc',
      startSec: 10,
      endSec: 40,
      loop: true,
      onProgress: () => undefined,
    });
    await pauseSpotifyPlayback('o');
    expect(calls.at(-1)).toMatchObject({ method: 'PUT', path: '/me/player/pause' });
  });
});
