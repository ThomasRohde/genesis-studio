import { defineConfig } from 'vitest/config';

// A limit is there for a test that hangs. Many start programs, and on a computer where several runs share the processor that takes minutes.
export default defineConfig({ test: { testTimeout: 180_000, hookTimeout: 300_000, root: import.meta.dirname, include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'tools/test/**/*.test.ts'] } });
