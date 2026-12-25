import { mix } from './colour.ts';
import { COLD, HOT } from './palettes.ts';
import type { Scene } from './scene.ts';

type Stop = [offset: number, colour: string, opacity?: number];
type Mark = [x: number, y: number, length?: number];

export const round = Math.round;
export const { cos, sin, PI } = Math;
export const repeat = (count: number, draw: (i: number) => string) => Array.from({ length: count }, (_, i) => draw(i)).join('');

/** Path data of a point, a box and many short dashes. All numbers are whole, so a path stays short. */
const pt = (x: number, y: number) => `${round(x)} ${round(y)}`;
const box = (x: number, y: number, width: number, height: number) => `M${pt(x, y)}h${round(width)}v${round(height)}h-${round(width)}Z`;
const dots = (count: number, place: (i: number) => Mark) =>
  repeat(count, (i) => {
    const [x, y, length = 2] = place(i);
    return `M${pt(x, y)}h${length}`;
  });

const hundredths = (value: number) => round(value * 100) / 100;
const opacity = (value?: number) => (value === undefined || value === 1 ? '' : ` opacity="${hundredths(value)}"`);

/**
 * The drawing tools of one picture. Every call adds to the picture, so the order of calls is the
 * order of the layers. The `...Fine` tools draw only in the full picture; `thumb` leaves them out.
 * `random` is seeded by the film: the same film gives the same picture, character for character.
 */
export function createPen(scene: Scene, thumb: boolean) {
  const { colours: [top, air, lit, ink], darkness: depth, x, scale, mirror, lightY, shot, tilt, span, weather, power, radius, plane, marks } = scene;
  const dx = scene.lightDx;
  const lightX = x + dx;
  const night = mix(ink, '#010314', 0.48);
  const far = mix(air, ink, 0.44);
  const mid = mix(air, ink, 0.72);
  const rim = mix(lit, HOT, 0.43);
  const ice = mix(air, COLD, 0.66);
  const haze = mix(air, lit, 0.43);

  let seed = scene.seed;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const between = (from: number, to: number) => round(from + (to - from) * random());

  let body = '';
  let defs = '';
  let gradients = 0;

  /** A gradient fill. `small` is the plain colour that a thumb uses in its place. */
  function gradient(stops: Stop[], radial = false, direction = '', small: string | null = null): string {
    if (thumb && small) return small;
    const name = `g${gradients++}`;
    const tag = radial ? 'radialGradient' : 'linearGradient';
    const line = stops.map(([offset, colour, alpha]) => `<stop offset="${offset}" stop-color="${colour}"${alpha === undefined ? '' : ` stop-opacity="${hundredths(alpha)}"`}/>`);
    defs += `<${tag} id="${name}" ${direction || (radial ? '' : 'x2="0" y2="1"')}>${line.join('')}</${tag}>`;
    return `url(#${name})`;
  }
  const ramp = (from: string, to: string, small: string | null = to, direction = '') => gradient([[0, from], [1, to]], false, direction, small);
  const pool = (core: string, edge = core) => gradient([[0, core, 1], [0.38, edge, 0.52], [1, edge, 0]], true, '', core);

  function group(transform: string, draw: () => void) {
    body += `<g transform="${transform}">`;
    draw();
    body += '</g>';
  }
  const place = (px: number, py: number, size: number, draw: () => void, degrees = 0, flip = 1) =>
    group(`translate(${pt(px, py)}) rotate(${degrees}) scale(${hundredths(size * flip)} ${hundredths(size)})`, draw);

  function fill(path: string, colour: string, alpha?: number) {
    if (path) body += `<path d="${path}" fill="${colour}"${opacity(alpha)}/>`;
  }
  function stroke(path: string, colour: string, width = 1, alpha?: number) {
    if (path) body += `<path d="${path}" fill="none" stroke="${colour}" stroke-width="${width}"${opacity(alpha)}/>`;
  }
  const fillFine: typeof fill = (...args) => void (thumb || fill(...args));
  const strokeFine: typeof stroke = (...args) => void (thumb || stroke(...args));
  function ellipse(cx: number, cy: number, rx: number, ry: number, colour: string, alpha?: number, degrees = 0) {
    const turn = degrees ? ` transform="rotate(${degrees} ${pt(cx, cy)})"` : '';
    body += `<ellipse cx="${round(cx)}" cy="${round(cy)}" rx="${Math.max(1, round(rx))}" ry="${Math.max(1, round(ry))}" fill="${colour}"${opacity(alpha)}${turn}/>`;
  }
  const disc = (cx: number, cy: number, r: number, colour: string, alpha?: number) => ellipse(cx, cy, r, r, colour, alpha);

  const sky = gradient([[0, top], [[0.29, 0.38, 0.49][depth]!, air], [0.65, mix(lit, air, 0.21 + depth * 0.095)], [1, ink]]);
  const halo = gradient([[0, rim], [0.38, lit, 0.68], [1, lit, 0]], true);
  const hot = thumb ? halo : gradient([[0, HOT], [0.07, rim, 0.96], [0.26, lit, 0.48], [1, lit, 0]], true);

  /** A lamp or a star with its glow. */
  function flash(px: number, py: number, size = 1, colour = hot) {
    ellipse(px, py, 84 * size, 67 * size, colour);
    if (thumb) return;
    ellipse(px, py, span * size, 2 * size, colour);
    disc(px, py, 3 * size, HOT);
  }

  function stars(count = marks * 2, bottom = 354) {
    if (thumb) return;
    for (const [i, share, alpha] of [[0, 1, 0.36], [1, 3, 0.53], [2, 8, 0.76]] as const) {
      strokeFine(dots(round(count / share), () => [between(0, 1280), between(-64, bottom), i + 1]), HOT, i + 1, alpha);
    }
    strokeFine(repeat(4, () => {
      const arm = between(3, 8);
      return `M${pt(between(0, 1280), between(0, bottom))}h${2 * arm}m-${arm} -${arm}v${2 * arm}`;
    }), HOT, 1, 0.7);
  }

  function wisps(y = 225, colour = lit, skew = 0) {
    if (thumb) return;
    for (let layer = 0; layer < 3; layer++) {
      fillFine(repeat(6 + weather, () => {
        const left = between(-140, 1250), width = between(65, 310), height = between(1, 8);
        return `M${pt(left, y + between(-110, 86) + skew * (left - 720))}q${pt(width * 0.62, -height * 1.6 + skew * width * 0.5)} ${pt(width, skew * width)}q${pt(-width * 0.3, height - skew * width * 0.3)} ${pt(-width, -skew * width)}`;
      }), colour, 0.07 + 0.052 * layer);
    }
  }

  const birds = (left: number, y: number, colour = ink) =>
    fillFine(repeat(5, (i) => `M${pt(left + i * 29, y - i * 9 + between(-9, 9))}q9 -2 14 4q6 -9 18 -8q-13 4 -17 13q-6 -7 -15 -9`), colour, 0.88);

  /** A line of hills over the full width. */
  function ridge(y: number, height: number, colour: string, alpha = 1) {
    const phase = random() * 6;
    const step = thumb ? 52 : 12;
    fill(`M-10 810${repeat(Math.ceil(1300 / step) + 1, (i) => {
      const left = i * step;
      return `L${pt(left, y + height * (0.48 * sin(0.01 * left + phase) + 0.22 * cos(0.025 * left + phase) + 0.12 * sin(0.046 * left + phase * 0.5) + 0.1 * random()))}`;
    })}V810Z`, colour, alpha);
  }

  function sun(cx = lightX, cy = lightY, r = 116) {
    const core = round(r * scene.size);
    ellipse(cx, cy, radius, radius, halo, power);
    disc(cx, cy, core, ramp(HOT, lit, rim));
    if (!thumb) ellipse(cx, cy + core * 0.75, core * 2.7, core * 0.19, halo, 0.6);
  }

  /** Water from `y` down, with the light on it. */
  function water(y: number, centre = lightX, colour = lit) {
    fill(box(-5, y, 1290, 812 - y), gradient([[0, haze], [0.04, air], [0.34, mid], [1, night]], false, '', mid));
    ellipse(centre, y + 62, 172, 130, halo, 0.49);
    if (thumb) {
      fill(`M${pt(centre - 78, y)}h146l-44 20 50 7 -88 6 33 14 -71 8 41 -14 -48 -9 45 -13Z`, rim, 0.63);
      return;
    }
    for (let layer = 0; layer < 3; layer++) {
      strokeFine(dots(39, () => {
        const down = random() ** 1.8;
        return [centre + between(-100, 100) * (0.65 + down), y + 4 + down * (206 + layer * 37), between(3, 39)];
      }), layer === 2 ? HOT : colour, layer + 1, 0.75 - layer * 0.14);
    }
    strokeFine(dots(86, () => [between(-50, 1280), between(y + 2, 750), between(17, 120)]), ice, 2, 0.22);
    strokeFine(dots(60, () => [between(-50, 1280), between(y + 10, 780), between(33, 159)]), ink, 4, 0.29);
  }

  /** Path data of one pine: `x`, `y` is its foot. */
  function pine(px: number, py: number, height: number, plain = false): string {
    const count = thumb ? 3 : plain ? 4 : 11;
    return [-1, 1].reduce((path, side) => {
      for (let i = 1; i <= count; i++) {
        const down = i / count, reach = height * (0.014 + 0.145 * down) * side * (0.62 + random() * 0.53);
        path += `L${pt(px + reach, py - height + height * down * 0.93)}`;
        if (!thumb && !plain) path += `l${pt(-reach * 0.29, -0.038 * height)} ${pt(reach * 0.12, 0.044 * height)} ${pt(-reach * 0.31, -0.049 * height)}`;
        path += `L${pt(px + reach * 0.28, py - height + height * down * 0.85)}`;
      }
      return `${path}L${pt(px + height * 0.025 * side, py)}H${round(px)}Z`;
    }, `M${pt(px, py - height)}`);
  }
  const grove = (y: number, colour: string, count: number, height: number) =>
    fill(repeat(count, (i) => pine((i * 1290) / (count - 1), y + between(-16, 16), between(height * 0.46, height), true)), colour);

  /** The sky with its stars, light and clouds: most scenes start with it. */
  function backdrop(withSun = true) {
    fill(box(-2, -70, 1285, 880), sky);
    stars(marks * (depth + 1), 273);
    if (withSun) sun();
    else ellipse(lightX, lightY, radius * 1.42, radius, halo, power);
    wisps(244, lit, tilt * 0.006);
    if (!thumb && weather > 0) ellipse(lightX, 357, 770, 95, halo, 0.24 + weather * 0.08);
  }

  /** The weather and the dark edges over the scene; gives the picture as text. */
  function finish(): string {
    if (!thumb) {
      const y = lightY + scene.shiftY;
      if (weather === 3) ellipse(lightX, y, span, 4, hot, 0.83, tilt);
      if (weather > 0) ellipse(lightX, y, 516, 222, halo, scene.accent);
      fill(box(0, 0, 1280, 720), gradient([[0, night, 0], [0.51, night, 0], [0.83, night, 0.36], [1, night, 0.78]], true, 'cx=".62" cy=".414" r=".78"'));
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720"><defs>${defs}</defs>${body}</svg>`;
  }

  return {
    x, dx, tilt, span, power, radius, plane, marks, lightY, depth, thumb, shot, scale, mirror, lightX, weather,
    top, air, lit, ink, night, far, mid, rim, ice, haze,
    random, between, gradient, ramp, pool, pt, box, dots, group, place, finish,
    fill, fillFine, stroke, strokeFine, ellipse, disc,
    sky, halo, hot, flash, stars, wisps, birds, ridge, sun, water, pine, grove, backdrop,
  };
}

export type Pen = ReturnType<typeof createPen>;
