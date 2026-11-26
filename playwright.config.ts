import { defineConfig } from '@playwright/test';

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
  webServer: {
    // A production server on the fixture catalog (data/pglite-e2e) and the build in .next-e2e, both made by scripts/e2e.sh.
    command: `node_modules/.bin/next start -H 127.0.0.1 -p ${port}`,
    url: `${baseURL}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    // Optional keys from the shell are blanked, so the specs always run the no-key app.
    env: {
      DATABASE_URL: 'pglite:data/pglite-e2e',
      NEXT_DIST_DIR: '.next-e2e',
      COOKIE_SECRET: 'e2e-cookie-secret-not-used-anywhere-else',
      NODE_ENV: 'production',
      ANTHROPIC_API_KEY: '',
      LLM_ENABLED: '',
      TMDB_API_TOKEN: '',
    },
  },
});
