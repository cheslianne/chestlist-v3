import { describe, expect, it } from 'vitest';
import { findChorusStartSec } from '../../../src/domain/lyrics';

const line = (timeSec: number | null, text: string) => ({ timeSec, text });

describe('findChorusStartSec', () => {
  it('returns the start of the most repeated block of lines', () => {
    const lines = [
      line(10, 'First verse opening line'),
      line(15, 'Second verse line here'),
      line(40, 'Ikaw ang tahanan ko'),
      line(44, 'Sa bawat araw na lumilipas'),
      line(60, 'Another verse that is new'),
      line(80, 'Ikaw ang tahanan ko'),
      line(84, 'Sa bawat araw na lumilipas'),
      line(120, 'Ikaw ang tahanan ko!'),
      line(124, 'Sa bawat araw na lumilipas'),
    ];
    expect(findChorusStartSec(lines)).toBe(40);
  });

  it('ignores short vocal fillers like "ooh" and "yeah"', () => {
    const lines = [
      line(5, 'ooh'),
      line(6, 'ooh'),
      line(7, 'ooh'),
      line(30, 'You are the reason I stay'),
      line(70, 'You are the reason I stay'),
    ];
    expect(findChorusStartSec(lines)).toBe(30);
  });

  it('returns null for unsynced or non-repeating lyrics', () => {
    expect(
      findChorusStartSec([line(null, 'a long line of text'), line(null, 'a long line of text')])
    ).toBeNull();
    expect(
      findChorusStartSec([
        line(1, 'one line'),
        line(2, 'two lines'),
        line(3, 'three lines'),
        line(4, 'four lines'),
      ])
    ).toBeNull();
  });
});
