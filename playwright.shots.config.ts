import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';
import base from './playwright.config.ts';

/**
 * `npm run shots`: pictures of every screen, not checks. The servers and the port are those of the specs.
 * `npm run shots -- readme` draws the pictures of the README instead.
 */
process.env.SHOTS_DIR ??= join(tmpdir(), 'cinematch-shots');

export default defineConfig({
  ...base,
  // Playwright empties its output folder at the start, so it stays apart from the pictures.
  outputDir: join(tmpdir(), 'cinematch-shots-run'),
  projects: [{ name: 'shots', testMatch: process.argv.includes('readme') ? '**/readme.capture.ts' : '**/screens.capture.ts' }],
});
