import { expect, test } from '@playwright/test';
import { confirmTyped, createProfile, jobFinished, mutation, profileRow } from './admin-helpers.ts';

test('create and restore a backup, recover the saved profile and delete the kept folder', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const label = 'Backup profile fixture';
  const id = await createProfile(page.request, baseURL!, label);
  let backup: string | undefined;
  try {
    await page.goto('/admin/backups');
    const creating = page.waitForResponse((r) => r.url().endsWith('/api/admin/backups') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Create backup' }).click();
    const created = await creating;
    expect(created.status()).toBe(202);
    const { job } = await created.json();
    await jobFinished(page.request, job.id);
    const { backups } = await (await page.request.get('/api/admin/backups')).json();
    backup = backups[0].name as string;
    // An older backup can hold another year of birth of this browser's profile, so the searches go with a restore.
    await page.evaluate(() => localStorage.setItem('cinematch.recent-searches', '["sicario"]'));
    const row = page.getByRole('table', { name: 'Backups', exact: true }).getByRole('row').filter({ has: page.getByRole('rowheader', { name: backup, exact: true }) });
    await expect(row).toBeVisible();
    await expect(row.locator('[data-label="Size"]')).toHaveText(/\d+(?:\.\d+)? (kB|MB|GB)/);
    expect(backups[0].bytes).toBeGreaterThan(0);
    const downloading = page.waitForEvent('download');
    await row.getByRole('link', { name: 'Download', exact: true }).click();
    expect((await downloading).suggestedFilename()).toBe(`${backup}.tar.gz`);
    expect((await mutation(page.request, baseURL!, `/profiles/${id}`, { label: 'Changed after backup' }, 'PATCH')).ok()).toBe(true);
    const restoring = page.waitForResponse((r) => r.url().endsWith('/restore') && r.request().method() === 'POST');
    await row.getByRole('button', { name: 'Restore backup' }).click();
    await confirmTyped(page, 'Restore backup', backup);
    const restored = await restoring;
    expect(restored.status()).toBe(202);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('cinematch.recent-searches'))).toBeNull();
    const restoreId = (await restored.json()).job.id as string;
    // The fixture copy may finish between paints: do not require a transient notice to be visible.
    // The real memory-backed job endpoint remains available throughout the maintenance gate.
    await jobFinished(page.request, restoreId);
    await expect(page.getByText('Database maintenance is in progress. Waiting and retrying automatically…', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create backup' })).toBeEnabled();
    expect((await page.request.get('/api/admin/overview')).status()).toBe(200);
    await page.goto('/admin/profiles');
    await expect(profileRow(page, label)).toBeVisible();
    await expect(profileRow(page, 'Changed after backup')).toHaveCount(0);
    await page.goto('/search?q=Arrival');
    await expect(page.getByRole('heading', { name: 'Arrival', exact: true })).toBeVisible();
    await page.goto('/admin/backups');
    const { preRestore } = await (await page.request.get('/api/admin/backups')).json();
    const kept = preRestore[0].name as string;
    const keptRow = page.getByRole('table', { name: 'Pre-restore folders', exact: true }).getByRole('row').filter({ has: page.getByRole('rowheader', { name: kept, exact: true }) });
    await keptRow.getByRole('button', { name: 'Delete kept folder' }).click();
    await confirmTyped(page, 'Delete kept folder', kept);
    await expect(keptRow).toHaveCount(0);
    await row.getByRole('button', { name: 'Delete backup' }).click();
    await confirmTyped(page, 'Delete backup', backup);
    await expect(row).toHaveCount(0);
  } finally {
    await mutation(page.request, baseURL!, `/profiles/${id}`, {}, 'DELETE');
    if (backup) await mutation(page.request, baseURL!, `/backups/${backup}`, {}, 'DELETE');
  }
});
