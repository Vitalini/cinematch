import { expect, test } from '@playwright/test';

test('local access appears under More and login redirects to Overview', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'More pages and the theme' }).click();
  await page.getByRole('link', { name: 'Admin', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await page.goto('/admin/login');
  await expect(page).toHaveURL(/\/admin$/);
});

test('a foreign origin cannot mutate and a non-local Host cannot open admin', async ({ request }) => {
  const foreign = await request.post('/api/admin/jobs', { headers: { Origin: 'https://evil.example' }, data: { kind: 'sleep' } });
  expect(foreign.status()).toBe(403);
  expect(await foreign.json()).toMatchObject({ error: { code: 'cross_origin' } });
  for (const path of ['/admin', '/api/admin/overview']) {
    const res = await request.get(path, { headers: { Host: 'evil.example' }, maxRedirects: 0 });
    expect(res.status(), path).toBe(404);
  }
});

test('a page of another site cannot call the admin API, not even with a GET', async ({ page, baseURL }) => {
  // localhost and 127.0.0.1 are different sites, so the browser sends Sec-Fetch-Site: cross-site.
  await page.goto(baseURL!.replace('127.0.0.1', 'localhost'));
  for (const path of ['/api/admin/overview', '/api/admin/status']) {
    const url = `${baseURL}${path}`;
    const answer = page.waitForResponse((r) => r.url() === url);
    await page.evaluate((u) => fetch(u, { mode: 'no-cors' }).catch(() => {}), url);
    expect((await answer).status(), path).toBe(403);
  }
  // A request without the header (a script, the CLI) still works.
  expect((await page.request.get('/api/admin/overview')).status()).toBe(200);
});
