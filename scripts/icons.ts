/**
 * Draws the app icons from the header mark: the vermilion reel on the paper ground of the light
 * theme. Writes public/icons/icon.svg and the PNG sizes the manifest and the layout name.
 *   npx tsx scripts/icons.ts
 * The colours repeat `--bg` and `--accent` (light) from src/styles/tokens.css.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const PAPER = '#f4eee4';
const VERMILION = '#a8321b';

/** The reel of SiteHeader's ReelMark (a 32-unit box), scaled about the centre. */
export function iconSvg(scale: number): string {
  const holes: Array<[number, number, number]> = [
    [16, 8.5, 3.6],
    [23.1, 13.7, 3.6],
    [20.4, 22.1, 3.6],
    [11.6, 22.1, 3.6],
    [8.9, 13.7, 3.6],
    [16, 16, 1.6],
  ];
  const t = (16 * (1 - scale)).toFixed(3);
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">',
    `  <rect width="32" height="32" fill="${PAPER}"/>`,
    `  <g transform="translate(${t} ${t}) scale(${scale})">`,
    `    <circle cx="16" cy="16" r="15" fill="${VERMILION}"/>`,
    ...holes.map(([cx, cy, r]) => `    <circle cx="${cx}" cy="${cy}" r="${r}" fill="${PAPER}"/>`),
    '  </g>',
    '</svg>',
    '',
  ].join('\n');
}

/** The reel fills most of a plain icon; a maskable one keeps it inside the 80% safe circle. */
const PLAIN = 0.8;
const MASKABLE = 0.6;

async function main() {
  const dir = fileURLToPath(new URL('../public/icons/', import.meta.url));
  const plain = iconSvg(PLAIN);
  writeFileSync(`${dir}icon.svg`, plain);
  const png = (svg: string, size: number, file: string) => sharp(Buffer.from(svg), { density: (72 * size) / 32 }).resize(size, size).png({ compressionLevel: 9 }).toFile(`${dir}${file}`);
  await png(plain, 192, 'icon-192.png');
  await png(plain, 512, 'icon-512.png');
  await png(plain, 180, 'apple-touch-icon.png');
  await png(iconSvg(MASKABLE), 512, 'icon-maskable-512.png');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
