import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { iconSvg } from '../icons.ts';

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
const lightOf = (token: string) => new RegExp(`--${token}: light-dark\\((#[0-9a-f]{6}),`).exec(read('src/styles/tokens.css').toString())![1];

describe('app icons', () => {
  it('draw the header reel in the light accent on the light page colour', () => {
    const svg = read('public/icons/icon.svg').toString();
    expect(svg).toBe(iconSvg(0.8));
    expect(svg).toContain(`fill="${lightOf('bg')}"`);
    expect(svg).toContain(`fill="${lightOf('accent')}"`);
  });

  it('exist in every size the manifest and the layout name, with the paper corner and the reel', async () => {
    const manifest = JSON.parse(read('public/manifest.webmanifest').toString()) as { icons: Array<{ src: string; sizes: string; type: string }> };
    const files = [...manifest.icons.filter((i) => i.type === 'image/png').map((i) => [i.src, Number(i.sizes.split('x')[0])] as const), ['/icons/apple-touch-icon.png', 180] as const];
    for (const [src, size] of files) {
      const { data, info } = await sharp(read(`public${src}`)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      expect([info.width, info.height], src).toEqual([size, size]);
      const hex = (x: number, y: number) => '#' + [...data.subarray((y * size + x) * 3, (y * size + x) * 3 + 3)].map((v) => v.toString(16).padStart(2, '0')).join('');
      expect(hex(1, 1), src).toBe(lightOf('bg'));
      // A solid point of the reel below its hub: (16, 27) in the 32-unit mark, scaled about the centre.
      const scale = src.includes('maskable') ? 0.6 : 0.8;
      expect(hex(Math.round(size / 2), Math.round(((16 + (27 - 16) * scale) / 32) * size)), src).toBe(lightOf('accent'));
    }
  });
});
