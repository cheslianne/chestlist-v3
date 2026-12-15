import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const apiDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(apiDir, '../..');
const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));

// Keep third-party npm packages external while bundling @chestlist/* workspace TypeScript inline
// so `node apps/api/dist/server.mjs` runs cleanly on Node 22 with zero runtime .ts loaders.
const externalPackages = [
  ...Object.keys(rootPkg.dependencies ?? {}),
  ...Object.keys(rootPkg.devDependencies ?? {}),
].filter((pkg) => !pkg.startsWith('@chestlist/'));

await build({
  entryPoints: [path.join(apiDir, 'src/server.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: path.join(apiDir, 'dist/server.mjs'),
  external: externalPackages,
  alias: {
    '@chestlist/domain': path.join(repoRoot, 'packages/domain/src'),
  },
  sourcemap: true,
  logLevel: 'info',
});
