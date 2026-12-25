import { defineConfig } from '@playwright/test';
import { ADMIN_TEST_TOKEN } from './e2e/admin-helpers.ts';

/** Tests that need a fixed request day. They run on the token server, whose day is one on which a fixture film is fresh. */
const DATED = /@dated/;
/** The e2e server's port; scripts/e2e.sh checks that it is free. Port 3000 is left alone. */
const port = Number(process.env.PW_PORT ?? 4317);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: 'line',
  use: {
    baseURL,
    browserName: 'chromium',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
  projects: [
    { name: 'local', testIgnore: ['**/admin-token.spec.ts', '**/film-images.spec.ts'], grepInvert: DATED },
    { name: 'dated', testMatch: '**/picks.spec.ts', grep: DATED, use: { baseURL: `http://127.0.0.1:${port + 1}` } },
    { name: 'images', testMatch: '**/film-images.spec.ts', use: { baseURL: `http://127.0.0.1:${port + 1}` } },
    { name: 'token', testMatch: '**/admin-token.spec.ts', use: { baseURL: `http://127.0.0.1:${port + 1}` } },
  ],
  webServer: [false, true].map((token) => ({
    // Both servers share the build, never the database or backup folders.
    command: `node_modules/.bin/next start -H 127.0.0.1 -p ${port + Number(token)}`,
    url: `http://127.0.0.1:${port + Number(token)}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: `pglite:data/pglite-e2e${token ? '-token' : ''}`,
      BACKUP_DIR: `data/pglite-e2e${token ? '-token' : ''}-backups`,
      NEXT_DIST_DIR: '.next-e2e',
      COOKIE_SECRET: 'e2e-cookie-secret-not-used-anywhere-else',
      NODE_ENV: 'production',
      ANTHROPIC_API_KEY: '',
      LLM_ENABLED: '',
      // Film images are on there. Its requests to other hosts meet the recorded answers, which hold no image.
      TMDB_API_TOKEN: token ? 'e2e-token-of-nobody' : '',
      ADMIN_TOKEN: token ? ADMIN_TEST_TOKEN : '',
      ADMIN_LOCAL: token ? '' : '1',
      CINEMATCH_TODAY: token ? '2024-06-01' : '',
      ADMIN_TEST_JOBS: '1',
      CINEMATCH_HTTP_FIXTURES: 'e2e/fixtures/admin-http.json',
    },
  })),
});
