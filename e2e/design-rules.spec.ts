import { expect, test, type Page } from '@playwright/test';
import { CONSUMER_ROUTES, fillProfile, openRoute } from './consumer-routes.ts';

/** Every visible text under 14 px, and every use of the serif under 22 px outside generated cover art. */
const textFaults = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const faults = new Set<string>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent!.trim();
      const el = walker.currentNode.parentElement!;
      if (!text || el.closest('.visually-hidden, script, style, noscript, option') || !el.checkVisibility({ visibilityProperty: true })) continue;
      const { fontSize, fontFamily } = getComputedStyle(el);
      const size = parseFloat(fontSize);
      const where = `<${el.tagName.toLowerCase()} class="${el.className}"> "${text.slice(0, 30)}" ${size}px`;
      if (size < 14) faults.add(where);
      if (size < 22 && /^\W*Newsreader/.test(fontFamily) && !el.closest('.cover')) faults.add(`${where} in the serif`);
    }
    return [...faults];
  });

test('no text on a consumer screen is under 14 px, and the serif starts at 22 px', async ({ page }) => {
  await page.goto('/onboarding');
  await expect(page.getByTestId('about-step')).toBeVisible();
  expect.soft(await textFaults(page), 'the first questions').toEqual([]);
  await fillProfile(page);
  for (const route of CONSUMER_ROUTES) {
    await openRoute(page, route);
    expect.soft(await textFaults(page), route[0]).toEqual([]);
  }
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  expect.soft(await textFaults(page), 'picks').toEqual([]);
});

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('nothing on a consumer screen has a transition or an animation', async ({ page }) => {
    await fillProfile(page);
    for (const route of CONSUMER_ROUTES) {
      await openRoute(page, route);
      const moving = await page.evaluate(() =>
        [...document.querySelectorAll('body, body *')].flatMap((el) =>
          [null, '::before', '::after'].flatMap((pseudo) => {
            const s = getComputedStyle(el, pseudo);
            const still = [...s.transitionDuration.split(', '), ...s.animationDuration.split(', ')].every((d) => parseFloat(d) === 0 || Number.isNaN(parseFloat(d)));
            return still ? [] : [`<${el.tagName.toLowerCase()} class="${el.className}">${pseudo ?? ''} ${s.transitionDuration} ${s.animationDuration}`];
          }),
        ),
      );
      expect.soft(moving, route[0]).toEqual([]);
    }
  });
});

test.describe('keyboard focus', () => {
  for (const route of CONSUMER_ROUTES.filter(([path]) => path === '/' || path === '/onboarding')) {
    test(`every stop on ${route[0]} has a 3 px accent ring and no bar covers it`, async ({ page }) => {
      await fillProfile(page);
      await openRoute(page, route);
      const faults: string[] = [];
      let stops = 0;
      // The page has far fewer stops than this; the loop ends when the focus leaves the page.
      for (; stops < 400; stops++) {
        await page.keyboard.press('Tab');
        const stop = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          // A radio drawn as a segment or a tile shows the ring on its label or on the text beside it.
          const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent');
          const probe = document.body.appendChild(document.createElement('i'));
          probe.style.color = accent;
          const colour = getComputedStyle(probe).color;
          probe.remove();
          const shown = [el, el.nextElementSibling, el.closest('label')].find((c) => {
            if (!c) return false;
            const s = getComputedStyle(c);
            return s.outlineStyle === 'solid' && s.outlineWidth === '3px' && s.outlineColor === colour;
          });
          const box = el.getBoundingClientRect();
          const covered = [...document.querySelectorAll<HTMLElement>('.site-header, .site-nav, .sticky-actions')].find((bar) => {
            if (bar.contains(el) || !['fixed', 'sticky'].includes(getComputedStyle(bar).position)) return false;
            const b = bar.getBoundingClientRect();
            return box.bottom > b.top + 1 && box.top < b.bottom - 1;
          });
          const name = `${el.tagName.toLowerCase()}.${el.className} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}"`;
          return { name, ring: !!shown, covered: covered?.className };
        });
        if (!stop) break;
        if (!stop.ring) faults.push(`${stop.name}: no ring`);
        if (stop.covered) faults.push(`${stop.name}: under ${stop.covered}`);
      }
      expect(stops).toBeGreaterThan(10);
      expect(stops).toBeLessThan(400);
      expect(faults).toEqual([]);
    });
  }
});

test('Admin keeps its own type sizes', async ({ page }) => {
  await page.goto('/admin');
  await expect(page.locator('.stat-value').first()).toBeVisible();
  const size = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontSize);
  expect({
    title: await size('.admin-title'),
    tab: await size('.admin-tabs a'),
    label: await size('.admin .stat-tile dt'),
    value: await size('.admin .stat-value'),
    section: await size('.admin .section-title'),
  }).toEqual({ title: '40px', tab: '14px', label: '12px', value: '28px', section: '20px' });
  await page.goto('/admin/titles?q=Arrival');
  await expect(page.locator('.admin .search-input')).toBeVisible();
  expect(await size('.admin .search-input')).toBe('16px');
});
