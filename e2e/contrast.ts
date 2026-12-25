import { expect, type Page } from '@playwright/test';

/**
 * The visible words over the picture in `scene` whose colour is under 4.5:1 against any pixel
 * behind them, read from a screenshot of the page without its text.
 */
export async function faint(page: Page, scene = '.card-scene'): Promise<string[]> {
  // A page wider than the phone makes `innerWidth` and `innerHeight` larger than the screenshot.
  const words = await page.evaluate(({ scene: selector, screen }) => {
    const scene = [...document.querySelectorAll(selector)].find((el) => el.checkVisibility())!.getBoundingClientRect();
    const found: Array<{ text: string; header: boolean; colour: string; x: number; y: number; right: number; bottom: number }> = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const text = walk.currentNode.textContent!.trim();
      const el = walk.currentNode.parentElement!;
      if (!text || el.closest('.skip-link, script, style') || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      // Text for a screen reader only stands in a box of one pixel.
      let box: HTMLElement | null = el;
      while (box && !(box.offsetWidth <= 1 && getComputedStyle(box).overflow === 'hidden')) box = box.parentElement;
      if (box) continue;
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      for (const b of range.getClientRects()) {
        const line = { x: Math.max(b.left, 0), y: Math.max(b.top, 0), right: Math.min(b.right, screen.width), bottom: Math.min(b.bottom, scene.bottom, screen.height) };
        if (line.right - line.x >= 1 && line.bottom - line.y >= 1) found.push({ text: text.slice(0, 30), header: !!el.closest('.site-header'), colour: getComputedStyle(el).color, ...line });
      }
    }
    return found;
  }, { scene, screen: page.viewportSize()! });
  // The words of the header do not count: they lie over the picture on every screen.
  expect(words.filter((w) => !w.header).length).toBeGreaterThan(2);
  const hidden = await page.addStyleTag({ content: '*, ::before, ::after { color: transparent !important; text-shadow: none !important; transition: none !important; }' });
  const shot = (await page.screenshot({ scale: 'css' })).toString('base64');
  // The words come back at once, so a second reading does not meet a colour on its way.
  await hidden.evaluate((el) => {
    (el as Element).remove();
    document.getAnimations().forEach((a) => a instanceof CSSTransition && a.finish());
  });
  return page.evaluate(
    async ({ words, shot }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      const light = (c: ArrayLike<number>, at: number) => {
        const [r, gr, b] = [c[at]!, c[at + 1]!, c[at + 2]!].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * gr! + 0.0722 * b!;
      };
      return words.flatMap(({ text, colour, x, y, right, bottom }) => {
        const [left, top] = [Math.floor(x), Math.floor(y)];
        const [width, height] = [Math.ceil(right) - left, Math.ceil(bottom) - top];
        const pixels = () => g.getImageData(left, top, width, height).data;
        g.drawImage(image, 0, 0);
        const under = pixels();
        g.fillStyle = colour;
        g.fillRect(left, top, width, height);
        const ink = pixels();
        let worst = Infinity;
        for (let at = 0; at < under.length; at += 4) {
          const [a, b] = [light(ink, at), light(under, at)];
          worst = Math.min(worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
        }
        return worst < 4.5 ? [`${worst.toFixed(2)} "${text}" at ${left},${top}`] : [];
      });
    },
    { words, shot },
  );
}
