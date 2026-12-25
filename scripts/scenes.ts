/**
 * Draws the fixed pictures: the theatre with the lit sign for Tonight, the bridge for the new
 * releases, and the grain tile that lies over a large film scene. The films' own scenes are drawn in
 * the browser (src/art/scene.ts). Writes public/scenes/{theatre,bridge}-*.webp and public/scenes/grain.png.
 *   npm run scenes
 * The same code writes the same picture: every random detail has a fixed seed.
 */
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const WIDTH = 1200;
const HEIGHT = 620;
/** A phone shows only the middle of the picture, so its file holds only that part: no phone loads the rest. */
const PHONE_WIDTH = 880;
const NIGHT = '#100f20';

type Random = () => number;
function randomFrom(seed: number): Random {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}

const times = (count: number, draw: (i: number) => string) => Array.from({ length: count }, (_, i) => draw(i)).join('');
const rect = (x: number, y: number, w: number, h: number, colour: string, alpha = 1) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${colour}" opacity="${alpha}"/>`;
const oval = (x: number, y: number, rx: number, ry: number, colour: string, alpha = 1) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${colour}" opacity="${alpha}"/>`;
const circle = (x: number, y: number, r: number, colour: string, alpha?: number) => oval(x, y, r, r, colour, alpha);
const shape = (path: string, colour: string, alpha = 1) => `<path d="${path}" fill="${colour}" opacity="${alpha}"/>`;
const line = (path: string, colour: string, width = 1, alpha = 1) => `<path d="${path}" fill="none" opacity="${alpha}" stroke="${colour}" stroke-width="${width}"/>`;
const group = (transform: string, content: string) => `<g transform="${transform}">${content}</g>`;

/** Each stop is [colour, opacity, place]; without a place the stops stand at equal distances. */
type Stop = [colour: string, alpha?: number, at?: number];
function gradient(id: string, stops: Stop[], radial = false) {
  const tag = radial ? 'radialGradient' : 'linearGradient';
  const content = stops.map(([colour, alpha = 1, at], i) => `<stop offset="${at ?? i / (stops.length - 1)}" stop-color="${colour}" stop-opacity="${alpha}"/>`).join('');
  return `<${tag} id="${id}"${radial ? '' : ' x2="0" y2="1"'}>${content}</${tag}>`;
}

const GRADIENTS = [
  gradient('lamp', [['#fffce0'], ['#ffb16b', 0.64, 0.08], ['#ff5a32', 0.18, 0.36], ['#ff2720', 0]], true),
  gradient('haze', [['#ff603b', 0.78], ['#ff3258', 0]], true),
  gradient('sky', [['#12132e'], ['#413062', 1, 0.21], ['#a24570', 1, 0.36], ['#f47860', 1, 0.51], ['#ffba68', 1, 0.6], ['#65234d']]),
  gradient('sun', [['#fffbd4'], ['#ffdfa0'], ['#ff8e64']]),
  gradient('ground', [['#341c33'], ['#161224'], ['#0c0d17']]),
  gradient('river', [['#e8816c'], ['#7c3a63', 1, 0.3], ['#1a1530']]),
  gradient('wall', [['#32152b'], ['#8c2739'], ['#3e1422'], ['#1c1122']]),
  gradient('window', [['#ffd890'], ['#ff9844'], ['#913139']]),
  gradient('marquee', [['#fff5ab'], ['#ffcc75'], ['#ff9b46']]),
].join('');
const LAMP = 'url(#lamp)';
const HAZE = 'url(#haze)';

/** The sign is drawn as one line by hand. It is no font. */
const SIGN =
  'M47 19C69 -14 15 -1 5 38C-8 92 60 33 61 32Q44 64 70 43Q91 18 78 47Q104 11 97 38T117 33C139 11 103 23 112 40Q117 51 142 22L133 41Q167 5 151 37Q184 7 169 34Q168 41 191 21C192 1 164 43 186 33L199 13Q184 40 210 24M66 18l2 -3';

function mountains(random: Random, y: number, height: number, colour: string, phase: number) {
  let path = 'M-3 700';
  for (let x = -3; x <= WIDTH + 5; x += 4) {
    const rise = 0.4 * Math.sin(x * 0.012 + phase) + 0.24 * Math.sin(x * 0.028 + phase) + 0.13 * Math.sin(x * 0.043 + 2) + 0.05 * Math.cos(x * 0.121) + 0.06 * random();
    path += `L${x} ${Math.round(y + height * rise)}`;
  }
  return shape(`${path}V700Z`, colour);
}

function palm(random: Random, x: number, y: number, size: number, tilt: number, colour: string) {
  const leaf = () =>
    times(23, (j) => {
      const t = j / 24, a = t * t * 38, b = -130 * t + 47 * t * t, h = 4 + Math.sin(t * 3) * 18 + random() * 7;
      return shape(`M${a} ${b}l${h} ${-11 + random() * 11} -${h + 1} 14Z M${a} ${b}l-${h * 0.6} ${-6 + random() * 9} ${h * 0.6 + 2} 10Z`, colour);
    });
  const leaves = times(10, (i) => {
    const length = 64 + random() * 48;
    return group(`translate(0 -190) rotate(${-118 + i * 26}) scale(${length / 90} 1)`, shape('M0 0Q2 -65 38 -83Q8 -67 0 0', colour) + leaf());
  });
  return group(`translate(${x} ${y}) rotate(${tilt}) scale(${size})`, shape('M-9 0Q2 -98 -2 -192H3Q8 -90 7 0Z', colour) + leaves);
}

const stars = (random: Random) =>
  times(132, (i) => {
    const x = random() * WIDTH, y = random() * 242, size = 0.3 + random() ** 6 * 1.9;
    return circle(x, y, size, '#fffbea', 0.25 + random() * 0.75) + (i % 47 ? '' : oval(x, y, 1, 7, '#fff', 0.6) + oval(x, y, 7, 1, '#fff', 0.6));
  });
const clouds = (random: Random) =>
  times(32, () => {
    const x = random() * 1160, y = 130 + random() * 185;
    return oval(x, y, 20 + random() * 128, 0.3 + random() * 1.8, '#ffb28d', random() * 0.32);
  });

function drawSky(random: Random) {
  const birds = times(6, (i) => shape(`M${633 + i * 15} ${208 - Math.sin(i) * 10 - i * 4}q5 -2 8 3q3 -6 9 -6q-6 2 -9 9Z`, '#50203a'));
  return [
    rect(0, 0, WIDTH, HEIGHT, 'url(#sky)'), stars(random),
    oval(632, 312, 393, 303, HAZE), circle(625, 317, 91, 'url(#sun)'), clouds(random),
    line('M462 169l95 -49', '#ffe1db', 1.1, 0.75), circle(462, 169, 1.8, '#ffe9dd'), birds,
    mountains(random, 352, 44, '#ae4963', 1.3), mountains(random, 376, 59, '#623358', 0.6), mountains(random, 403, 70, '#362748', 3.3),
  ].join('');
}

function drawTown(random: Random) {
  const houses = times(102, (i) => {
    const x = i * 12, y = 386 + random() * 48;
    const windows = () => times(5, (j) => rect(x + random() * 15, y + random() * 41, 1 + random() * 3, 1 + random() * 2, j % 3 ? '#ffb48b' : '#d85351', 0.34 + random() * 0.55));
    return rect(x, y, 13 + random() * 19, 88, '#271e3a') + windows();
  });
  const wetGround = times(260, (i) => {
    const x = 570 + random() * 557, y = 466 + random() ** 2 * 149;
    return oval(x, y, random() * 39, random() * 1.7, i % 3 ? '#f24646' : '#ffac68', (0.04 + random() * 0.23) * (1 - (y - 465) / 160));
  });
  return `${houses}${shape('M0 447L1200 440V650H0Z', 'url(#ground)')}${wetGround}${shape('M369 620L696 462L727 462L545 620', '#fc7753', 0.19)}`;
}

function drawTheatre() {
  const doors = times(6, (i) => {
    const x = 730 + i * 33;
    return [
      rect(x, 373, 27, 92, i % 2 ? '#742d32' : '#41172a'), rect(x + 3, 395, 20, 62, 'url(#window)'), rect(x + 12, 395, 3, 64, '#562130'),
      rect(x + 2, 410, 21, 3, '#561730'), rect(x + 2, 443, 21, 2, '#621c2b'),
    ].join('');
  });
  const roofEdge = 'M682 331L937 273L1200 311';
  const tubes = [['#fa1327', 15, 0.25], ['#ff303c', 7, 1], ['#fff1c7', 2.7, 1]] as const;
  return [
    shape('M710 292L932 232L1200 280V468L932 500L710 464Z', 'url(#wall)'), shape('M932 233L1200 282V465L932 500Z', '#180e20', 0.66), doors,
    times(7, (i) => rect(955 + i * 34, 365, 1.8, 114 - i * 3, '#fe3b43', 0.68)),
    shape('M682 333L937 275L1200 313V382L937 407L682 388Z', '#38142b'), shape('M682 388L937 407L1200 382L952 371Z', '#fe8047', 0.8),
    times(3, (i) => group(`translate(0 ${i * 6})`, line(roofEdge, '#fc2837', 4) + line(roofEdge, '#ffb267', 1.4))),
    shape('M687 351L935 303V376L687 380Z', 'url(#marquee)'), shape('M940 303L1200 335V371L940 376Z', '#d65630'),
    times(4, (i) => line(`M686 ${356 + i * 7}L936 ${315 + i * 17}`, '#b9532a', 0.9, 0.7)),
    times(34, (i) => circle(690 + i * 7.25, 386 + i * 0.45, 1.8, '#ffdb83')), times(13, (i) => circle(702 + i * 20, 386 + i * 1.2, 19, LAMP)),
    line('M738 318V246M826 295V225M899 280V201', '#291727', 5), oval(824, 249, 194, 106, HAZE),
    group('translate(712 239) skewY(-9) scale(1.02)', `<g stroke-linecap="round" stroke-linejoin="round">${tubes.map(([colour, width, alpha]) => line(SIGN, colour, width, alpha)).join('')}</g>`),
    oval(843, 396, 251, 121, HAZE, 0.31), times(6, (i) => circle(735 + i * 36, 397, 32, LAMP)),
  ].join('');
}

function drawForeground(random: Random) {
  return [
    palm(random, 337, 436, 1.52, -13, NIGHT), palm(random, 436, 424, 0.88, -8, '#21162d'),
    palm(random, 1063, 490, 1.93, 6, NIGHT), palm(random, 985, 486, 1.19, 6, NIGHT),
    line('M257 233Q464 347 695 326M213 266Q496 364 689 341', '#190f26', 1.6, 0.85),
    shape('M500 470L506 296H510L513 470ZM486 311h45v5h-45Z', NIGHT),
    // The car.
    shape('M591 476l5 -19 19 -6 21 -17q45 -9 76 4l19 13 30 5 7 20Z', NIGHT), shape('M628 449l16 -12 31 -1 2 12Zm54 -13 24 3 19 10h-43Z', '#c5554b'),
    circle(620, 474, 13, NIGHT), circle(739, 474, 13, NIGHT), rect(598, 458, 13, 5, '#ff3f39'), rect(744, 457, 17, 5, '#ffebad'),
    circle(752, 459, 48, LAMP), shape('M750 461l195 30H764Z', '#ffba74', 0.24),
  ].join('');
}

/** The theatre at dusk; `width` cuts the sides off evenly. */
export function theatreSvg(width = WIDTH): string {
  const random = randomFrom(22);
  const body = drawSky(random) + drawTown(random) + drawTheatre() + drawForeground(random);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(WIDTH - width) / 2} 0 ${width} ${HEIGHT}" width="${width}" height="${HEIGHT}"><defs>${GRADIENTS}</defs>${body}</svg>`;
}

const DECK = 418;
/** The heights of the cable between the two towers, and from each one down to its bank. */
const cableY = (x: number) => {
  if (x < 420) return DECK - 8 - 206 * (x / 420) ** 2;
  if (x > 900) return DECK - 8 - 206 * ((WIDTH - x) / 300) ** 2;
  return DECK - 14 - 200 * ((x - 660) / 240) ** 2;
};

function drawBridge() {
  const path = (from: number, to: number) => `M${from} ${cableY(from)}${times((to - from) / 12, (i) => `L${from + (i + 1) * 12} ${cableY(from + (i + 1) * 12).toFixed(1)}`)}`;
  const tower = (x: number) => shape(`M${x - 11} 500L${x - 8} 204H${x - 3}V500ZM${x + 11} 500L${x + 8} 204H${x + 3}V500Z`, NIGHT) + times(4, (i) => rect(x - 9, 214 + i * 50, 18, 6, NIGHT)) + circle(x, 202, 2.6, '#ff6a4a');
  return [
    times(49, (i) => line(`M${12 + i * 24} ${cableY(12 + i * 24).toFixed(1)}V${DECK}`, NIGHT, 1.1, 0.8)),
    line(path(0, 420), NIGHT, 4), line(path(420, 900), NIGHT, 4), line(path(900, WIDTH), NIGHT, 4),
    rect(0, DECK, WIDTH, 13, NIGHT), rect(396, DECK - 13, 330, 13, '#241a35'), times(27, (i) => rect(402 + i * 12, DECK - 10, 8, 5, '#ffd890')),
    tower(420), tower(900),
  ].join('');
}

function drawCity(random: Random) {
  const row = (count: number, base: number, height: number, colour: string, lit: number) =>
    times(count, (i) => {
      const w = 22 + random() * 34, h = height * (0.35 + random() * 0.65), x = (i * WIDTH) / count - 8;
      const windows = times(9, () => rect(x + 4 + random() * (w - 10), base - h + 6 + random() * (h - 12), 2.4, 3.2, '#ffc27d', random() * lit));
      return rect(x, base - h, w, h + 4, colour) + windows;
    });
  return row(34, 446, 128, '#7d3a63', 0.45) + row(27, 448, 84, '#3b2349', 0.85);
}

/** The bridge at dusk, with a lit train; no part of it is a cinema. */
export function bridgeSvg(width = WIDTH): string {
  const random = randomFrom(31);
  const birds = times(5, (i) => shape(`M${560 + i * 26} ${212 - Math.sin(i * 2) * 14}q7 -5 11 3q5 -8 13 -7q-9 2 -12 11q-5 -6 -12 -7Z`, '#50203a'));
  const ripples = times(150, () => {
    const y = 462 + random() ** 1.6 * 150, x = 760 + (random() - 0.5) * (120 + (y - 440) * 3);
    return oval(x, y, 6 + random() * 34, 0.6 + random() * 1.3, '#ffc78c', 0.12 + random() * 0.4);
  });
  const body = [
    rect(0, 0, WIDTH, HEIGHT, 'url(#sky)'), stars(random), oval(760, 318, 393, 280, HAZE), circle(760, 318, 84, 'url(#sun)'), clouds(random), birds,
    drawCity(random), rect(0, 448, WIDTH, 180, 'url(#river)'), ripples, drawBridge(),
    shape('M0 372H58V330H132V388H196V430L262 470V620H0Z', NIGHT), shape('M1200 356H1140V400H1086V442L1010 486V620H1200Z', NIGHT),
  ].join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(WIDTH - width) / 2} 0 ${width} ${HEIGHT}" width="${width}" height="${HEIGHT}"><defs>${GRADIENTS}</defs>${body}</svg>`;
}

/** The files of the pictures: the width in pixels, and how much of the picture is in it. */
export const THEATRE = [
  { pixels: 860, shown: PHONE_WIDTH },
  { pixels: 1600, shown: WIDTH },
  { pixels: 2400, shown: WIDTH },
] as const;
/** The bridge is a band on a phone and half a page on a laptop, so it needs no larger file. */
export const BRIDGE = THEATRE.slice(0, 2);

export const GRAIN_SIZE = 96;
/** Grey noise round the middle grey, so an overlay of it changes the texture and not the brightness. */
export function grainPixels(): Buffer {
  const random = randomFrom(96);
  return Buffer.from(Array.from({ length: GRAIN_SIZE ** 2 }, () => Math.round(((random() + random() + random()) / 3) * 15) * 17));
}

async function main() {
  const dir = fileURLToPath(new URL('../public/scenes/', import.meta.url));
  for (const [name, svg, files] of [['theatre', theatreSvg, THEATRE], ['bridge', bridgeSvg, BRIDGE]] as const) {
    for (const { pixels, shown } of files) {
      const file = await sharp(Buffer.from(svg(shown)), { density: (72 * pixels) / shown }).resize(pixels).webp({ quality: 74, effort: 6 }).toFile(`${dir}${name}-${pixels}.webp`);
      console.log(`${name}-${pixels}.webp  ${file.width}x${file.height}  ${file.size} bytes`);
    }
  }
  const grain = await sharp(grainPixels(), { raw: { width: GRAIN_SIZE, height: GRAIN_SIZE, channels: 1 } }).png({ palette: true, colours: 16, compressionLevel: 9 }).toFile(`${dir}grain.png`);
  console.log(`grain.png  ${grain.width}x${grain.height}  ${grain.size} bytes`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
