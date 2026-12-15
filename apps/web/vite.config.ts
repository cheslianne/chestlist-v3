import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  const webDir = import.meta.dirname;
  const repoRoot = path.resolve(webDir, '../..');
  return {
    root: webDir,
    envDir: repoRoot,
    publicDir: path.resolve(webDir, 'public'),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(webDir, 'src'),
        '@chestlist/domain': path.resolve(repoRoot, 'packages/domain/src'),
        '@chestlist/api/rpc': path.resolve(repoRoot, 'apps/api/src/rpc.ts'),
      },
    },
    build: {
      outDir: path.resolve(repoRoot, 'dist'),
      emptyOutDir: true,
    },
    server: {
      fs: {
        allow: [repoRoot],
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
