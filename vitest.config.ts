import { defineConfig } from 'vitest/config';
import path from 'node:path';

const rootDir = import.meta.dirname;

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'apps/web/src'),
      '@chestlist/domain': path.resolve(rootDir, 'packages/domain/src'),
      '@chestlist/api/rpc': path.resolve(rootDir, 'apps/api/src/rpc.ts'),
      '@chestlist/api': path.resolve(rootDir, 'apps/api/src'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    coverage: {
      provider: 'v8',
      include: ['packages/domain/src/**/*.ts', 'apps/api/src/**/*.ts'],
    },
  },
});
