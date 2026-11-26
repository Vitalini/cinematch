import { expect, test } from '@playwright/test';
import { confirmTyped, jobFinished, mutation } from './admin-helpers.ts';

// These synthetic ids clone recorded unit-test facts; the original fixture titles stay untouched.
for (const item of [
  { kind: 'film', qid: 'Q900000601', title: 'Die Hard Fixture', input: 'Die Hard Fixture' },
  { kind: 'series', qid: 'Q900000602', title: 'Breaking Bad Fixture', input: 'Q900000602' },
]) {
  test(`add a ${item.kind} from recorded HTTP fixtures by ${item.kind === 'film' ? 'name' : 'Q-id and Wikipedia URL'}`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const path = `/titles/${item.kind}/${item.qid}`;
    // Also makes retries independent if a previous attempt stopped after adding.
    const remove = async () => {
      const response = await mutation(page.request, baseURL!, path, {}, 'DELETE');
      expect([200, 404]).toContain(response.status());
    };
    await remove();
    let jobId: string | undefined;
    try {
      await page.goto('/admin/add');
      const input = page.getByRole('searchbox', { name: 'Name, Q-id or Wikipedia link' });
      await input.fill(item.input);
      if (item.kind === 'film') await page.getByRole('button', { name: /Die Hard Fixture.*Q900000601/ }).click();
      const preview = page.getByRole('region', { name: item.title, exact: true });
      await expect(preview).toBeVisible();
      await expect(preview.getByText(item.kind === 'film' ? 'Film' : 'Series', { exact: true })).toBeVisible();
      if (item.kind === 'series') {
        const lookup = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/admin/titles/lookup' && new URL(r.url()).searchParams.has('url'));
        await input.fill('https://en.wikipedia.org/wiki/Breaking_Bad_Fixture');
        expect((await lookup).ok()).toBe(true);
        await expect(preview.getByText('62', { exact: true })).toBeVisible();
      }
      const started = page.waitForResponse((r) => r.url().endsWith('/api/admin/titles') && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Add to the catalog' }).click();
      const response = await started;
      expect(response.status()).toBe(202);
      expect(response.request().postDataJSON()).toEqual({ qid: item.qid, input: item.kind === 'film' ? 'search' : 'wikipedia_url' });
      await expect(page.getByText('Add a title is running', { exact: true }).or(page.getByRole('heading', { name: `${item.title} is in the catalog`, exact: true }))).toBeVisible();
      jobId = (await response.json()).job.id as string;
      await jobFinished(page.request, jobId);
      await expect(page.getByRole('heading', { name: `${item.title} is in the catalog`, exact: true })).toBeVisible();
      await page.goto(`/search?q=${encodeURIComponent(item.title)}`);
      await expect(page.getByRole('heading', { name: item.title, exact: true })).toBeVisible();
      await page.goto(`/admin/titles?q=${encodeURIComponent(item.title)}&open=${item.kind}:${item.qid}`);
      await page.getByRole('complementary', { name: item.title, exact: true }).getByRole('button', { name: 'Delete title', exact: true }).click();
      await confirmTyped(page, 'Delete title', item.title);
      await expect(page.getByRole('button', { name: `Edit ${item.title}`, exact: true })).toHaveCount(0);
      expect((await page.request.get(`/api/admin${path}`)).status()).toBe(404);
    } finally {
      if (jobId) {
        const { job } = await (await page.request.get('/api/admin/jobs/current')).json();
        if (job?.id === jobId && job.status === 'running') {
          await mutation(page.request, baseURL!, `/jobs/${jobId}/cancel`);
          await jobFinished(page.request, jobId, 'cancelled');
        }
      }
      await remove();
    }
  });
}
