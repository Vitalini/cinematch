import { expect, type Page } from '@playwright/test';

/** Starts the profile of this browser, for a test that is not about the first save. Without one the server refuses a write. */
export async function startProfile({ request }: Pick<Page, 'request'>) {
  expect((await request.post('/api/v1/session', { data: {} })).ok()).toBe(true);
}
