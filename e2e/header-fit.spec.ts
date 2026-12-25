import { t } from '../src/i18n/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { CONSUMER_ROUTES, fillProfile, openRoute } from './consumer-routes.ts';

/** Phones, tablets, the narrowest laptop bar and wide desktops. */
const WIDTHS = [320, 360, 390, 768, 900, 1000, 1100, 1280, 1440, 1680];
const LAPTOP = 1000;

const WORDS = [t.nav.tonight, t.nav.taste, t.nav.list, t.nav.search, t.nav.you];

/** The tab each address belongs to; an address with no page belongs to none. */
const TAB: Record<string, string | null> = {
  '/': t.nav.tonight,
  '/search?q=the': t.nav.search,
  '/?like=Q20382729': t.nav.tonight,
  '/onboarding': t.nav.taste,
  '/onboarding?about=edit': t.nav.you,
  '/list': t.nav.list,
  '/list?view=history': t.nav.list,
  '/you': t.nav.you,
  '/you/hidden': t.nav.you,
  '/you/data': t.nav.you,
  '/stats': t.nav.you,
  '/new-releases': t.nav.tonight,
  '/new-releases?view=soon': t.nav.tonight,
  '/about': t.nav.you,
  '/no-such-page': null,
};

/** The navigation as rendered: its words, the current one, and what does not fit. */
const measureNav = (page: Page) =>
  page.evaluate(() => {
    const links = [...document.querySelectorAll<HTMLElement>('header a[href]:not(.wordmark)')].filter((a) => a.offsetParent || getComputedStyle(a.closest('nav')!).position === 'fixed');
    const boxes = links.map((a) => a.getBoundingClientRect());
    const masthead = document.querySelector<HTMLElement>('.masthead')!;
    const dock = document.querySelector('.site-nav')!.getBoundingClientRect();
    return {
      words: links.map((a) => a.querySelector('span')!.textContent),
      current: links.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.textContent),
      misfits: links.filter((a) => a.querySelector('span')!.getClientRects().length > 1 || a.scrollWidth > a.clientWidth).map((a) => a.textContent),
      onScreen: boxes.every((b) => b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight),
      icons: links.filter((a) => a.querySelector('svg')!.getBoundingClientRect().width > 0).length,
      dock: { height: dock.height, gap: innerHeight - dock.bottom },
      headHeight: masthead.offsetHeight,
      fontSize: Math.min(...links.map((a) => parseFloat(getComputedStyle(a).fontSize))),
      otherControls: [...document.querySelectorAll('header :is(button, input)')].map((el) => el.getAttribute('data-testid')),
      overflow: Math.max(masthead.scrollWidth - masthead.clientWidth, document.documentElement.scrollWidth - innerWidth),
    };
  });

for (const width of WIDTHS) {
  test(`five worded links on every screen at ${width} px`, async ({ browser, baseURL }) => {
    test.slow();
    const context = await browser.newContext({ baseURL, viewport: { width, height: 844 } });
    const page = await context.newPage();
    await fillProfile(page);
    for (const route of CONSUMER_ROUTES) {
      await openRoute(page, route);
      const tab = TAB[route[0]];
      const at = `${route[0]} at ${width} px`;
      expect(tab, `${at}: no tab is written down for this address`).not.toBeUndefined();
      const nav = await measureNav(page);
      expect.soft(nav.words, at).toEqual(WORDS);
      expect.soft(nav.current, `${at}: current`).toEqual(tab ? [tab] : []);
      expect.soft(nav.misfits, `${at}: words that do not fit`).toEqual([]);
      expect.soft(nav.onScreen, `${at}: every link on screen`).toBe(true);
      expect.soft(nav.fontSize, `${at}: text size`).toBeGreaterThanOrEqual(width < LAPTOP ? 12 : 15);
      expect.soft(nav.otherControls, `${at}: other controls`).toEqual(['theme-button']);
      expect.soft(nav.overflow, `${at}: sideways scroll`).toBeLessThanOrEqual(0);
      // A dock with icons 10 px above the bottom of a phone, one row at the top on a laptop.
      expect.soft(nav.icons, `${at}: icons`).toBe(width < LAPTOP ? 5 : 0);
      if (width < LAPTOP) {
        expect.soft(nav.dock.gap, `${at}: gap under the dock`).toBeCloseTo(10, 0);
        expect.soft(nav.dock.height, `${at}: height of the dock`).toBeLessThanOrEqual(70);
      }
      expect.soft(nav.headHeight, `${at}: height of the header`).toBeLessThanOrEqual(width < LAPTOP ? 66 : 90);
    }
    await context.close();
  });
}

for (const width of WIDTHS.filter((w) => w >= 768)) {
  test(`the first-run invitation stays on one line at ${width} px`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
    const page = await context.newPage();
    await page.goto('/');
    const banner = page.getByTestId('first-run');
    await expect(banner).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect((await banner.boundingBox())!.height).toBeLessThanOrEqual(48);
    await context.close();
  });
}
