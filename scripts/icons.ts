/**
 * Draws the app icons from the header mark: the open ring with the play shape on the page ground
 * of the dark theme. Writes public/icons/icon.svg and the PNG sizes the manifest and the layout name.
 *   npx tsx scripts/icons.ts
 * The colours repeat `--bg` and `--accent` (dark) from src/styles/tokens.css.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const PAGE = '#0e0e15';
const ACCENT = '#ff9e79';

/** The two shapes of SiteHeader's Mark (a 40-unit box), scaled about the centre. */
export function iconSvg(scale: number): string {
  const t = 20 * (1 - scale);
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">',
    `  <rect width="40" height="40" fill="${PAGE}"/>`,
    `  <g transform="translate(${t.toFixed(3)} ${t.toFixed(3)}) scale(${scale})" fill="${ACCENT}">`,
    '    <path d="M31 6A17 17 0 1 0 31 34L24 26A7 7 0 1 1 24 14Z"/>',
    '    <path d="M20 12L35 20L20 28Z"/>',
    '  </g>',
    '</svg>',
    '',
  ].join('\n');
}

/** The mark fills most of a plain icon; a maskable one keeps it inside the 80% safe circle. */
const PLAIN = 0.8;
const MASKABLE = 0.6;

async function main() {
  const dir = fileURLToPath(new URL('../public/icons/', import.meta.url));
  const plain = iconSvg(PLAIN);
  writeFileSync(`${dir}icon.svg`, plain);
  const png = (svg: string, size: number, file: string) => sharp(Buffer.from(svg), { density: (72 * size) / 40 }).resize(size, size).png({ compressionLevel: 9 }).toFile(`${dir}${file}`);
  await png(plain, 192, 'icon-192.png');
  await png(plain, 512, 'icon-512.png');
  await png(plain, 180, 'apple-touch-icon.png');
  await png(iconSvg(MASKABLE), 512, 'icon-maskable-512.png');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
