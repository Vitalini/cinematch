import { expect, type Page } from '@playwright/test';

/** Starts the profile of this browser, for a test that is not about the first save. Without one the server refuses a write. */
export async function startProfile(page: Page) {
  expect((await page.request.post('/api/v1/session', { data: {} })).ok()).toBe(true);
}
