import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'mcp/**/*.test.ts'],
    environment: 'node',
    // Some tests empty the folder of film images: never the one of this install.
    env: { CINEMATCH_CACHE_ROOT: join(tmpdir(), 'cinematch-test-cache') },
    testTimeout: 30_000,
    // Opening an in-memory PGlite takes seconds on a loaded machine; the default 10 s flakes.
    hookTimeout: 60_000,
  },
});
