/**
 * Browser-side reader for the Huawei Health "Request your data" ZIP (password-protected, WinZip AES).
 * Everything is decrypted and summarized ON THIS DEVICE; only the compact daily summary
 * (~70 KB for a full year) is uploaded to Chestlist (data minimization, RA 10173).
 */

import type { Entry, FileEntry } from '@zip.js/zip.js';

import {
  createHuaweiExportAccumulator,
  shouldParseHealthDetailFile,
  type HuaweiExportSummary,
} from '@chestlist/domain/huaweiExport';

/** Export folders that hold data Chestlist uses; everything else in the ZIP is ignored. */
const WANTED_FOLDERS = [
  'Health detail data',
  'Motion path detail data',
  'Sport per minute merged data',
] as const;

export class HuaweiExportPasswordError extends Error {
  readonly reason: 'missing' | 'wrong';

  constructor(reason: 'missing' | 'wrong') {
    super(
      reason === 'missing'
        ? 'This Huawei export is password-protected. Enter the password you set when you requested your data.'
        : 'That password did not open the Huawei export. Check capital letters and symbols, then try again.'
    );
    this.name = 'HuaweiExportPasswordError';
    this.reason = reason;
  }
}

export interface HuaweiExportProgress {
  done: number;
  total: number;
}

export function isZipFile(file: File): boolean {
  return /\.zip$/i.test(file.name) || file.type === 'application/zip';
}

function isWantedEntry(path: string): boolean {
  if (!/\.json$/i.test(path)) return false;
  return WANTED_FOLDERS.some((folder) => path.includes(folder));
}

function isPasswordError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /password/i.test(msg);
}

export async function readHuaweiExportFiles(
  files: File[],
  options: { password?: string; onProgress?: (p: HuaweiExportProgress) => void } = {}
): Promise<HuaweiExportSummary> {
  const accumulator = createHuaweiExportAccumulator();

  const ingestText = (text: string) => {
    // Skips large Health detail files Chestlist doesn't use (e.g. 50 MB of raw heart rate).
    if (!shouldParseHealthDetailFile(text)) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return; // Huawei ships some empty placeholder files; skip anything that is not JSON.
    }
    accumulator.addRecords(parsed);
  };

  const zipFiles = files.filter(isZipFile);
  const jsonFiles = files.filter((f) => !isZipFile(f));

  if (zipFiles.length > 0) {
    const { ZipReader, BlobReader, TextWriter } = await import('@zip.js/zip.js');
    for (const zipFile of zipFiles) {
      const reader = new ZipReader(new BlobReader(zipFile), {
        password: options.password || undefined,
      });
      try {
        const entries = (await reader.getEntries()).filter(
          (e: Entry): e is FileEntry => !e.directory && isWantedEntry(e.filename)
        );
        if (entries.some((e) => e.encrypted) && !options.password) {
          throw new HuaweiExportPasswordError('missing');
        }
        for (let i = 0; i < entries.length; i += 1) {
          options.onProgress?.({ done: i, total: entries.length });
          const entry = entries[i];
          let text: string;
          try {
            text = await entry.getData(new TextWriter());
          } catch (err) {
            if (isPasswordError(err)) throw new HuaweiExportPasswordError('wrong');
            throw err;
          }
          ingestText(text);
        }
        options.onProgress?.({ done: entries.length, total: entries.length });
      } finally {
        await reader.close();
      }
    }
  }

  for (let i = 0; i < jsonFiles.length; i += 1) {
    options.onProgress?.({ done: i, total: jsonFiles.length });
    const file = jsonFiles[i];
    ingestText(await file.text());
  }

  return accumulator.finish();
}
