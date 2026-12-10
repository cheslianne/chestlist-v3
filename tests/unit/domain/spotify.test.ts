import { describe, expect, it } from 'vitest';
import {
  buildSpotifyAuthorizeUrl,
  clampFullSongClip,
  getPrimarySpotifyArtist,
  getSpotifyRedirectUri,
  isLocalhostAlias,
  pickBestSpotifyTrack,
  toLoopbackUrl,
  type SpotifyTrackCandidate,
} from '../../../src/domain/spotify';

describe('domain/spotify', () => {
  it('builds exact redirect URIs and converts localhost to 127.0.0.1 loopback', () => {
    expect(getSpotifyRedirectUri('http://127.0.0.1:3000/')).toBe(
      'http://127.0.0.1:3000/spotify-callback'
    );
    expect(isLocalhostAlias('localhost')).toBe(true);
    expect(isLocalhostAlias('127.0.0.1')).toBe(false);
    expect(toLoopbackUrl('http://localhost:3000/')).toBe('http://127.0.0.1:3000/');
  });

  it('constructs a valid PKCE S256 Spotify authorize URL', () => {
    const url = buildSpotifyAuthorizeUrl({
      clientId: 'client-123',
      redirectUri: 'http://127.0.0.1:3000/spotify-callback',
      codeChallenge: 'challenge-abc',
      state: 'state-xyz',
    });
    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://accounts.spotify.com');
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:3000/spotify-callback');
    expect(parsed.searchParams.get('scope')).toContain('streaming');
  });

  it('strips featuring collaborators and selects studio originals over karaoke/covers', () => {
    expect(getPrimarySpotifyArtist('Madonna feat. Justin Timberlake & Timbaland')).toBe('Madonna');

    const candidates: SpotifyTrackCandidate[] = [
      {
        id: 'karaoke-1',
        uri: 'spotify:track:karaoke1',
        name: 'Pasilyo (Karaoke Version)',
        artists: [{ name: 'Karaoke Stars' }],
        album: { name: 'Karaoke Hits' },
        duration_ms: 240_000,
      },
      {
        id: 'studio-1',
        uri: 'spotify:track:studio1',
        name: 'Pasilyo',
        artists: [{ name: 'SunKissed Lola' }],
        album: {
          name: 'Pasilyo',
          images: [{ url: 'https://i.scdn.co/image/300', width: 300 }],
        },
        duration_ms: 270_000,
        external_urls: { spotify: 'https://open.spotify.com/track/studio1' },
      },
    ];

    const best = pickBestSpotifyTrack('Pasilyo', 'SunKissed Lola', candidates);
    expect(best?.uri).toBe('spotify:track:studio1');
    expect(best?.durationMs).toBe(270_000);
    expect(best?.artworkUrl).toBe('https://i.scdn.co/image/300');
  });

  it('clamps full-song clip windows across a multi-minute song cleanly', () => {
    expect(clampFullSongClip(134, 15, 225)).toEqual({
      startSec: 134,
      endSec: 149,
      effectiveLengthSec: 15,
    });
    expect(clampFullSongClip(220, 15, 225)).toEqual({
      startSec: 210,
      endSec: 225,
      effectiveLengthSec: 15,
    });
  });
});
