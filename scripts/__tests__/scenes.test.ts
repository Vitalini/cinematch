import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { BRIDGE, bridgeSvg, GRAIN_SIZE, grainPixels, THEATRE, theatreSvg } from '../scenes.ts';

const file = (name: string) => readFileSync(new URL(`../../public/scenes/${name}`, import.meta.url));

describe('the fixed pictures', () => {
  it.each([['theatre', THEATRE], ['bridge', BRIDGE]] as const)('have the %s in every width, at most 40 KB for a phone', async (name, files) => {
    for (const { pixels, shown } of files) {
      const { width, height, format } = await sharp(file(`${name}-${pixels}.webp`)).metadata();
      expect([format, width, height]).toEqual(['webp', pixels, Math.round((pixels * 620) / shown)]);
    }
    expect(file(`${name}-860.webp`).length).toBeLessThanOrEqual(40_000);
  });

  it('are what the script draws now', async () => {
    const small = (input: Buffer) => sharp(input).resize(120, 62).removeAlpha().raw().toBuffer();
    for (const [svg, name] of [[theatreSvg(), 'theatre'], [bridgeSvg(), 'bridge']] as const) {
      const [drawn, stored] = await Promise.all([small(Buffer.from(svg)), small(file(`${name}-1600.webp`))]);
      const difference = drawn.reduce((sum, value, i) => sum + Math.abs(value - stored[i]!), 0) / drawn.length;
      expect(difference, name).toBeLessThan(3);
    }
    expect(await sharp(file('grain.png')).toColourspace('b-w').raw().toBuffer()).toEqual(grainPixels());
  });

  it('have a grain that keeps the brightness', () => {
    const pixels = grainPixels();
    expect(pixels).toHaveLength(GRAIN_SIZE ** 2);
    expect(Math.abs(pixels.reduce((sum, v) => sum + v, 0) / pixels.length - 127.5)).toBeLessThan(3);
  });
});
