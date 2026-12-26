import { defineConfig } from '@playwright/test';
import { ADMIN_TEST_TOKEN } from './e2e/admin-helpers.ts';

/** Tests that need a fixed request day. They run on the token server, whose day is one on which a fixture film is fresh. */
const DATED = /@dated/;
/** The e2e server's port; scripts/e2e.sh checks that it is free. Port 3000 is left alone. */
const port = Number(process.env.PW_PORT ?? 4317);
const baseURL = `http://127.0.0.1:${port}`;
const tokenURL = `http://127.0.0.1:${port + 1}`;
/** Set for the second and third run of `scripts/e2e.sh`: the switch that is `off` on the server with a token. */
const switchedOff = process.env.E2E_SWITCHED_OFF;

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
  projects: switchedOff ? [{ name: 'off', testMatch: '**/film-images-off.spec.ts' }] : [
    { name: 'local', testIgnore: ['**/admin-token.spec.ts', '**/film-images*.spec.ts', '**/where-to-watch.spec.ts'], grepInvert: DATED },
    { name: 'dated', testMatch: '**/picks.spec.ts', grep: DATED, use: { baseURL: tokenURL } },
    { name: 'images', testMatch: ['**/film-images.spec.ts', '**/where-to-watch.spec.ts'], use: { baseURL: tokenURL } },
    { name: 'token', testMatch: '**/admin-token.spec.ts', use: { baseURL: tokenURL } },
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
      // Film images and services are on there. Its requests to other hosts meet the recorded answers, which hold no image.
      TMDB_API_TOKEN: token ? 'e2e-token-of-nobody' : '',
      ADMIN_TOKEN: token ? ADMIN_TEST_TOKEN : '',
      ADMIN_LOCAL: token ? '' : '1',
      // One day on both servers when their screens are compared.
      CINEMATCH_TODAY: token && !switchedOff ? '2024-06-01' : '',
      ADMIN_TEST_JOBS: '1',
      CINEMATCH_HTTP_FIXTURES: 'e2e/fixtures/admin-http.json',
      ...(token && switchedOff && { [switchedOff]: 'off' }),
    },
  })),
});
