import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';
import base from './playwright.config.ts';

/**
 * `npm run shots`: pictures of every screen, not checks. The servers and the port are those of the specs.
 * `npm run shots -- readme` draws the pictures of the README and the guide instead. They need only the server
 * without a token, with film images off, on the day of its release lists.
 */
const readme = process.argv.includes('readme');
const [local] = [base.webServer!].flat();
process.env.SHOTS_DIR ??= join(tmpdir(), 'cinematch-shots');

export default defineConfig({
  ...base,
  // Playwright empties its output folder at the start, so it stays apart from the pictures.
  outputDir: join(tmpdir(), 'cinematch-shots-run'),
  ...(readme && { webServer: { ...local!, env: { ...local!.env, CINEMATCH_TODAY: process.env.CINEMATCH_TODAY!, FILM_IMAGES: 'off', TMDB_DISPLAY: 'off' } } }),
  projects: [{ name: 'shots', testMatch: readme ? '**/readme.capture.ts' : '**/screens.capture.ts' }],
});
