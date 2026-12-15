import path from 'node:path';
import type { LightSurface } from './lightSurfaces';

export const REPORT_ROOT = path.resolve('test-results/theme-a11y');
export const RESULTS_DIR = path.join(REPORT_ROOT, 'results');
export const SCREENSHOT_DIR = path.join(REPORT_ROOT, 'screenshots');

export interface MatrixViolation {
  id: string;
  impact: string;
  help: string;
  helpUrl: string;
  targets: string[];
  nodeCount: number;
}

export interface MatrixResult {
  viewport: string;
  theme: string;
  mode: string;
  path: string;
  space: string;
  screenshot: string;
  violations: MatrixViolation[];
  lightSurfaces: LightSurface[];
}
