import type { Page } from '@playwright/test';

/** Waits until the font is there, and one more frame. */
export const settled = (page: Page) => page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));

/**
 * The sum of the page's layout shifts so far that moved something inside these elements. Only a buffered
 * observer gives them: `performance.getEntriesByType` has no layout shifts and would always sum to 0.
 */
export const shiftInside = (page: Page, selector: string) =>
  page.evaluate(async (selector) => {
    type Shift = PerformanceEntry & { value: number; sources?: Array<{ node?: Node | null }> };
    const entries: Shift[] = [];
    const observer = new PerformanceObserver((list) => entries.push(...(list.getEntries() as Shift[])));
    observer.observe({ type: 'layout-shift', buffered: true });
    await new Promise((r) => setTimeout(r, 100));
    observer.disconnect();
    const parts = [...document.querySelectorAll(selector)];
    return entries.filter((e) => e.sources?.some((s) => s.node && parts.some((p) => p.contains(s.node!)))).reduce((sum, e) => sum + e.value, 0);
  }, selector);
