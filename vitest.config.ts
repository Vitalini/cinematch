import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'mcp/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    // Opening an in-memory PGlite takes seconds on a loaded machine; the default 10 s flakes.
    hookTimeout: 60_000,
  },
});
