import { expect, test } from '@playwright/test';
import { jobFinished, mutation } from './admin-helpers.ts';

test('a sleep job shows progress and log after reload, blocks a second job and can be cancelled', async ({ page, baseURL }) => {
  // Sleep is intentionally API-only; the UI lists real maintenance jobs only.
  const started = await mutation(page.request, baseURL!, '/jobs', { kind: 'sleep', params: { seconds: 20 } });
  expect(started.status()).toBe(202);
  const { job } = await started.json();
  try {
    await page.goto('/admin/jobs');
    const panel = page.getByRole('region', { name: 'Sleep (test)', exact: true });
    await expect(panel.getByRole('progressbar')).toHaveAttribute('aria-valuenow', /[1-9]\d*/);
    await expect(panel.locator('.admin-log')).toContainText('slept');
    const log = await panel.locator('.admin-log').textContent();
    await expect.poll(() => panel.locator('.admin-log').textContent()).not.toBe(log);
    for (const button of await page.getByRole('button', { name: 'Start job', exact: true }).all()) await expect(button).toBeDisabled();
    const second = await mutation(page.request, baseURL!, '/jobs', { kind: 'sleep' });
    expect(second.status()).toBe(409);
    expect(await second.json()).toMatchObject({ error: { code: 'job_running' } });
    await page.reload();
    await expect(panel.locator('.admin-log')).toContainText(log!.trim());
    expect((await (await page.request.get('/api/admin/jobs/current')).json()).job.id).toBe(job.id);
    await panel.getByRole('button', { name: 'Cancel job' }).click();
    await expect(panel.getByText('Cancelled', { exact: true })).toBeVisible();
    await jobFinished(page.request, job.id, 'cancelled');
    await expect(page.getByRole('button', { name: 'Start job', exact: true }).first()).toBeEnabled();
  } finally {
    const current = (await (await page.request.get('/api/admin/jobs/current')).json()).job;
    if (current?.id === job.id && current.status === 'running') {
      await mutation(page.request, baseURL!, `/jobs/${job.id}/cancel`);
      await jobFinished(page.request, job.id, 'cancelled');
    }
  }
});

test('the lightweight prune job starts from its card and finishes with a summary', async ({ page }) => {
  await page.goto('/admin/jobs');
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Prune season items', exact: true }) }).filter({ has: page.getByRole('button', { name: 'Start job', exact: true }) });
  await card.getByRole('button', { name: 'Start job', exact: true }).click();
  const result = page.getByRole('region', { name: 'Prune season items', exact: true });
  await expect(result.getByText('Done', { exact: true })).toBeVisible();
  await expect(result.locator('.admin-job-result')).toContainText('0');
  await expect(result.locator('.admin-log')).not.toHaveText('No log lines yet.');
});
