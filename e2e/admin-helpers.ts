import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';

/** Public test value, never a deployment credential. Shared with the token server config. */
export const ADMIN_TEST_TOKEN = 'cinematch-e2e-only-admin-token';

/** The refresh day of the recorded answers in e2e/fixtures/admin-http.json. */
export const FRESH_DAY = '2024-06-01';

/** Admin mutations require a same-origin header even in APIRequestContext. */
export function mutation(request: APIRequestContext, baseURL: string, path: string, data: unknown = {}, method = 'POST') {
  return request.fetch(`/api/admin${path}`, { method, headers: { Origin: baseURL, 'Content-Type': 'application/json' }, data });
}

export async function confirmTyped(page: Page, action: string, text: string) {
  const dialog = page.getByRole('dialog');
  const button = dialog.getByRole('button', { name: action, exact: true });
  await expect(button).toBeDisabled();
  await dialog.getByRole('textbox', { name: `Type “${text}” to confirm` }).fill('not the confirmation');
  await expect(button).toBeDisabled();
  await dialog.getByRole('textbox').fill(text);
  await expect(button).toBeEnabled();
  await button.click();
  await expect(dialog).toBeHidden();
}

export async function jobFinished(request: APIRequestContext, id: string, status = 'done') {
  await expect.poll(async () => {
    const response = await request.get('/api/admin/jobs/current');
    const { job } = await response.json();
    return job?.id === id ? job.status : null;
  }, { timeout: 45_000 }).toBe(status);
}

export const profileRow = (page: Page, label: string): Locator => page.getByRole('table', { name: 'Profiles', exact: true }).getByRole('row').filter({ has: page.getByRole('rowheader').filter({ hasText: label }) });

/** Create a named, disposable profile without relying on profiles left by other specs. */
export async function createProfile(request: APIRequestContext, baseURL: string, label: string) {
  const res = await mutation(request, baseURL, '/profiles', {
    format: 'cinematch-profile-marks', version: 1, exportedAt: '2026-11-26T00:00:00Z', label,
    reactions: [{ filmId: 'Q20382729', kind: 'seen', rating: 8, createdAt: '2026-11-26T00:00:00Z' }], series: [],
  });
  expect(res.status()).toBe(201);
  return (await res.json()).profileId as string;
}
