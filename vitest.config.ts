import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    globals: false,
  },
  resolve: {
    alias: {
      '@core': resolve(root, 'miniprogram/core'),
      '@engines': resolve(root, 'miniprogram/engines'),
      '@config': resolve(root, 'miniprogram/config'),
    },
  },
});