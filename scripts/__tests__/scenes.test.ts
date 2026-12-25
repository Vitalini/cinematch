import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { GRAIN_SIZE, grainPixels, THEATRE, theatreSvg } from '../scenes.ts';

const file = (name: string) => readFileSync(new URL(`../../public/scenes/${name}`, import.meta.url));

describe('the fixed pictures', () => {
  it('have the theatre in every width, at most 40 KB for a phone', async () => {
    for (const { pixels, shown } of THEATRE) {
      const { width, height, format } = await sharp(file(`theatre-${pixels}.webp`)).metadata();
      expect([format, width, height]).toEqual(['webp', pixels, Math.round((pixels * 620) / shown)]);
    }
    expect(file('theatre-860.webp').length).toBeLessThanOrEqual(40_000);
  });

  it('are what the script draws now', async () => {
    const small = (input: Buffer) => sharp(input).resize(120, 62).removeAlpha().raw().toBuffer();
    const [drawn, stored] = await Promise.all([small(Buffer.from(theatreSvg())), small(file('theatre-1600.webp'))]);
    const difference = drawn.reduce((sum, value, i) => sum + Math.abs(value - stored[i]!), 0) / drawn.length;
    expect(difference).toBeLessThan(3);
    expect(await sharp(file('grain.png')).toColourspace('b-w').raw().toBuffer()).toEqual(grainPixels());
  });

  it('have a grain that keeps the brightness', () => {
    const pixels = grainPixels();
    expect(pixels).toHaveLength(GRAIN_SIZE ** 2);
    expect(Math.abs(pixels.reduce((sum, v) => sum + v, 0) / pixels.length - 127.5)).toBeLessThan(3);
  });
});
