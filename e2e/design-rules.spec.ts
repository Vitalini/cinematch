import { expect, test, type Page } from '@playwright/test';
import { CONSUMER_ROUTES, fillProfile, openRoute } from './consumer-routes.ts';

/** Every visible text under 14 px, and every use of the serif under 22 px. */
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
      if (size < 22 && /^\W*Newsreader/.test(fontFamily)) faults.add(`${where} in the serif`);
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

/**
 * Every visible control under 44x44 px. A radio or a checkbox counts with its label, which takes
 * the tap; a link inside a sentence is text.
 */
const targetFaults = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const faults = new Set<string>();
    for (const el of document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary, [role="tab"], [role="button"]')) {
      if (!el.checkVisibility({ visibilityProperty: true }) || el.closest('.visually-hidden, .skip-link')) continue;
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') continue;
      const boxes = [el, el.closest('label')].flatMap((c) => (c ? [c.getBoundingClientRect()] : []));
      if (boxes.some((b) => b.width >= 43.9 && b.height >= 43.9)) continue;
      faults.add(`<${el.tagName.toLowerCase()} class="${el.className}"> "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(boxes[0]!.width)}x${Math.round(boxes[0]!.height)}`);
    }
    return [...faults];
  });

for (const [device, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1440, height: 900 }]] as const) {
  test(`every control on a consumer screen is at least 44 px on a ${device}, with its disclosures open`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    await page.goto('/onboarding');
    await expect(page.getByTestId('about-step')).toBeVisible();
    expect.soft(await targetFaults(page), 'the first questions').toEqual([]);
    await fillProfile(page);
    for (const route of CONSUMER_ROUTES) {
      await openRoute(page, route);
      expect.soft(await targetFaults(page), route[0]).toEqual([]);
      // One of each kind: the rows of a list open the same way.
      const closed = await page.evaluate(() => {
        const kinds = new Map<string, Element>();
        for (const el of document.querySelectorAll('[aria-expanded="false"], details:not([open]) > summary')) if (el.checkVisibility()) kinds.set(`${el.className}:${el.getAttribute('data-testid')}`, el);
        return [...kinds.values()].map((el, i) => (el.setAttribute('data-disclosure', String(i)), i));
      });
      for (const i of closed) {
        const toggle = page.locator(`[data-disclosure="${i}"]`);
        if (!(await toggle.isVisible())) continue;
        await toggle.click();
        expect.soft(await targetFaults(page), `${route[0]}, disclosure ${i}`).toEqual([]);
      }
    }
    await page.goto('/');
    await page.getByLabel('Or in your own words').fill('like Arrival but newer, under two hours');
    await page.getByRole('button', { name: 'Find', exact: true }).click();
    await expect(page.getByTestId('understood-runtime')).toBeVisible({ timeout: 30_000 });
    expect.soft(await targetFaults(page), 'the chips of a sentence').toEqual([]);
  });
}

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
