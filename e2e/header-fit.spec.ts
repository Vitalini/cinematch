import { expect, test, type Page } from '@playwright/test';

/** Tablet, the narrow desktop just past the tab bar, and wide desktops. */
const WIDTHS = [768, 900, 1024, 1100, 1280, 1440, 1680];
/** Widths where the first-run banner must reach the right edge of the content. */
const BANNER_WIDTHS = new Set([1024, 1280, 1440]);

/** The header row as rendered: link labels on more than one line, overflow, and the search placeholder. */
const measureHeader = (page: Page) =>
  page.evaluate(() => {
    const links = [...document.querySelectorAll<HTMLElement>('.site-nav > ul > li > a')].filter((a) => a.offsetParent);
    const wrapped = links.filter((a) => a.querySelector('span')!.getClientRects().length > 1 || a.scrollWidth > a.clientWidth).map((a) => a.textContent);
    const masthead = document.querySelector<HTMLElement>('.masthead')!;
    const input = document.querySelector<HTMLInputElement>('.header-search-input');
    let placeholderRoom: number | null = null;
    if (input?.offsetParent) {
      // The placeholder's own width, set in the input's font, against the room inside the field.
      const style = getComputedStyle(input);
      const probe = document.createElement('span');
      probe.style.cssText = `position:absolute;white-space:pre;font:${style.font};letter-spacing:${style.letterSpacing}`;
      probe.textContent = input.placeholder;
      document.body.append(probe);
      const room = input.getBoundingClientRect().width - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      placeholderRoom = room - probe.getBoundingClientRect().width;
      probe.remove();
    }
    return {
      links: links.length,
      wrapped,
      headerOverflow: masthead.scrollWidth - masthead.clientWidth,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      placeholderRoom,
    };
  });

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 }, isMobile: false, hasTouch: false });

    test('the header fits on one row and the first-run banner spans the content', async ({ page }) => {
      await page.goto('/');
      const banner = page.getByTestId('first-run');
      await expect(banner).toBeVisible();
      // The settled header: the admin status has answered (it may add a link) and the search
      // field has chosen its placeholder for the width it was left with.
      await page.waitForLoadState('networkidle');
      await expect(page.locator('.header-search-input[data-placeholder]')).toHaveCount(1);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

      const header = await measureHeader(page);
      expect(header.links, 'visible nav links').toBeGreaterThanOrEqual(5);
      expect(header.wrapped, 'nav labels on more than one line').toEqual([]);
      expect(header.headerOverflow, 'header overflow').toBeLessThanOrEqual(0);
      expect(header.pageOverflow, 'page horizontal scroll').toBeLessThanOrEqual(0);
      expect(header.placeholderRoom, 'search placeholder fits its field').not.toBeNull();
      expect(header.placeholderRoom!, 'search placeholder fits its field').toBeGreaterThanOrEqual(0);

      if (BANNER_WIDTHS.has(width)) {
        const edges = await banner.evaluate((el) => {
          const shell = el.closest<HTMLElement>('.shell')!;
          const right = shell.getBoundingClientRect().right - parseFloat(getComputedStyle(shell).paddingRight);
          return { banner: el.getBoundingClientRect().right, content: right };
        });
        expect(Math.abs(edges.banner - edges.content), 'banner right edge against the content edge').toBeLessThanOrEqual(1);
      }
    });
  });
}
