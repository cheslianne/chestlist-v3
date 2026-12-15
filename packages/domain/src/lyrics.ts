/**
 * Pure LRC synced/plain lyrics parser, diary-to-lyric relatability scorer,
 * and preview clip timestamp helpers. Zero I/O, zero browser APIs.
 */

import type { SongLyricLine } from './types.ts';

const LRC_TIME_TAG_RE = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const LRC_META_LINE_RE = /^\[(?:ar|ti|al|by|offset|re|ve|length):/i;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'just', 'like', 'been',
  'were', 'when', 'what', 'your', 'about', 'into', 'they', 'them', 'then', 'than', 'very',
  'really', 'much', 'more', 'some', 'only', 'also', 'even', 'here', 'there', 'today',
  'ang', 'mga', 'lang', 'naman', 'kasi', 'pero', 'para', 'kung', 'yung', 'dito', 'doon',
  'siya', 'ako', 'ikaw', 'tayo', 'kami', 'nila', 'niya', 'natin', 'kaya', 'din', 'rin',
  'talaga', 'sobra', 'medyo', 'parang', 'tapos', 'nung', 'kapag', 'habang', 'dahil',
]);

/**
 * Parses standard LRC synced lyrics (`[mm:ss.xx] Line text`) into ordered SongLyricLine entries.
 */
export function parseLrcLyrics(syncedLyrics: string): SongLyricLine[] {
  if (!syncedLyrics || typeof syncedLyrics !== 'string') return [];

  const parsed: SongLyricLine[] = [];
  for (const rawLine of syncedLyrics.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || LRC_META_LINE_RE.test(trimmed)) continue;

    const times: number[] = [];
    LRC_TIME_TAG_RE.lastIndex = 0;
    let match: RegExpExecArray | null = LRC_TIME_TAG_RE.exec(trimmed);
    while (match !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] || '0';
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
      if (Number.isFinite(mins) && Number.isFinite(secs)) {
        times.push(Math.round((mins * 60 + secs + frac) * 10) / 10);
      }
      match = LRC_TIME_TAG_RE.exec(trimmed);
    }

    const text = trimmed.replace(LRC_TIME_TAG_RE, '').replace(/\s+/g, ' ').trim();
    if (!text || /^[\u266a\u266b♪♫\s.-]+$/.test(text)) continue;

    if (times.length === 0) {
      parsed.push({ timeSec: null, text });
    } else {
      for (const timeSec of times) {
        parsed.push({ timeSec, text });
      }
    }
  }

  parsed.sort((a, b) => (a.timeSec ?? 99999) - (b.timeSec ?? 99999));
  return parsed.slice(0, 260);
}

/**
 * Parses plain (non-timestamped) lyrics into clean lines.
 */
export function parsePlainLyrics(plainLyrics: string): SongLyricLine[] {
  if (!plainLyrics || typeof plainLyrics !== 'string') return [];
  return plainLyrics
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0 && !/^\[(?:verse|chorus|bridge|intro|outro|pre-chorus)[^\]]*\]$/i.test(line))
    .slice(0, 260)
    .map((text) => ({ timeSec: null, text }));
}

export function extractDiaryMeaningTokens(diaryContent: string, themes: readonly string[] = []): string[] {
  const combined = `${diaryContent} ${themes.join(' ')}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ');

  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const word of combined.split(/\s+/)) {
    if (word.length < 3 || STOP_WORDS.has(word)) continue;
    if (seen.has(word)) continue;
    seen.add(word);
    tokens.push(word);
    if (tokens.length >= 60) break;
  }
  return tokens;
}

/**
 * Finds the top indices of lyric lines that resonate most with the diary entry's words & themes.
 */
export function rankRelatableLyricIndices(
  lines: readonly SongLyricLine[],
  diaryContent: string,
  themes: readonly string[] = [],
  topN = 3
): number[] {
  if (lines.length === 0) return [];
  const diaryTokens = extractDiaryMeaningTokens(diaryContent, themes);
  if (diaryTokens.length === 0) return [];

  const scored = lines
    .map((line, index) => {
      const norm = line.text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      let score = 0;
      for (const token of diaryTokens) {
        if (norm.includes(token)) {
          score += token.length >= 5 ? 3 : 2;
        }
      }
      // Prefer substantial lyric lines over single-word vocalizations ("ooh", "yeah")
      if (score > 0 && line.text.length >= 16) score += 1;
      return { index, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));

  return scored.slice(0, topN).map((item) => item.index);
}

/**
 * Formats seconds into `m:ss` (e.g. `1:18`).
 */
export function formatLyricTimestamp(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < 0) return '0:00';
  const whole = Math.floor(sec);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Maps a full-track lyric timestamp proportionally onto a 30-second audio preview window
 * so tapping a lyric line gently positions the preview scrubber for quick listening.
 */
export function mapLyricTimeToPreviewSec(
  lyricTimeSec: number | null | undefined,
  fullDurationSec: number | null | undefined,
  previewDurationSec = 30
): number {
  const safePreview = Math.max(5, Math.floor(previewDurationSec || 30));
  if (lyricTimeSec === null || lyricTimeSec === undefined || !Number.isFinite(lyricTimeSec) || lyricTimeSec <= 0) {
    return 0;
  }
  if (!fullDurationSec || !Number.isFinite(fullDurationSec) || fullDurationSec <= safePreview) {
    return Math.max(0, Math.min(safePreview - 5, Math.floor(lyricTimeSec)));
  }
  const ratio = Math.max(0, Math.min(0.85, lyricTimeSec / fullDurationSec));
  return Math.max(0, Math.min(safePreview - 5, Math.round(ratio * safePreview)));
}

export function clampClipStart(startSec: number, previewDurationSec = 30): number {
  const safeDur = Math.max(10, Math.floor(previewDurationSec || 30));
  const maxStart = Math.max(0, safeDur - 5);
  return Math.max(0, Math.min(maxStart, Math.round(Number.isFinite(startSec) ? startSec : 0)));
}

function normalizeLyricForRepeat(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Finds where the chorus starts, the way Instagram pre-selects a song's hook.
 * The chorus is the block of synced lines that repeats most often; we return the
 * timestamp of the first line of its first full occurrence. Returns null when the
 * lyrics are unsynced or nothing repeats.
 */
export function findChorusStartSec(lines: readonly SongLyricLine[]): number | null {
  const timed = lines.filter(
    (l): l is SongLyricLine & { timeSec: number } =>
      typeof l.timeSec === 'number' && Number.isFinite(l.timeSec)
  );
  if (timed.length < 4) return null;

  const keys = timed.map((l) => normalizeLyricForRepeat(l.text));
  const counts = new Map<string, number>();
  for (const key of keys) {
    if (key.length >= 8) counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  // Score each line by how often it repeats; the chorus block is a run of repeated lines.
  let bestStart = -1;
  let bestScore = 0;
  for (let i = 0; i < timed.length; i++) {
    if ((counts.get(keys[i]) ?? 0) < 2) continue;
    // Only consider the start of a run of repeated lines.
    if (i > 0 && (counts.get(keys[i - 1]) ?? 0) >= 2) continue;
    let score = 0;
    const inRun = new Set<string>();
    // A run ends at a non-repeating line, or when it loops into the next chorus.
    for (let j = i; j < timed.length && (counts.get(keys[j]) ?? 0) >= 2; j++) {
      if (inRun.has(keys[j])) break;
      inRun.add(keys[j]);
      score += counts.get(keys[j]) ?? 0;
    }
    if (score > bestScore) {
      bestScore = score;
      bestStart = i;
    }
  }
  if (bestStart === -1) return null;
  return Math.max(0, Math.floor(timed[bestStart].timeSec));
}
