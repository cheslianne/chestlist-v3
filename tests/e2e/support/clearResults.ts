import fs from 'node:fs';
import { RESULTS_DIR } from './reportPaths';

/** Playwright globalSetup: each run starts with an empty results folder, so REPORT.md covers only this run. */
export default function clearResults(): void {
  fs.rmSync(RESULTS_DIR, { recursive: true, force: true });
}
