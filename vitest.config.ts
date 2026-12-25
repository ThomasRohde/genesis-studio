import { defineConfig } from 'vitest/config';

// A limit is there for a test that hangs. Many start programs, and on a busy computer that takes a while.
export default defineConfig({ test: { testTimeout: 60_000, root: import.meta.dirname, include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'tools/test/**/*.test.ts'] } });
