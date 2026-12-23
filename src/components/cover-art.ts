import type { AxisPoint } from '../engine/moods.ts';
import type { FilmView } from '../server/films.ts';

/**
 * Generated cover art: every film gets a deterministic cover from its own data. The primary
 * genre picks the hue family, tone sets the lightness (light films get pale covers with ink
 * type, dark films deep covers with cream type), intensity sets the saturation, and the film id
 * seeds the gradient angle, the hue drift and the motif. A title with no mood data gets a muted
 * cover in its genre's hue. Covers look the same in both themes,
 * as a printed poster would.
 */

/** Hue in degrees per primary genre. */
const GENRE_HUE: Record<string, number> = {
  action: 8,
  adventure: 152,
  animation: 28,
  biography: 205,
  comedy: 42,
  crime: 262,
  documentary: 190,
  drama: 18,
  family: 36,
  fantasy: 282,
  history: 32,
  horror: 352,
  music: 328,
  mystery: 232,
  romance: 342,
  science_fiction: 182,
  sport: 214,
  thriller: 220,
  war: 88,
  western: 24,
};
const FALLBACK_HUE = 30;

const MOTIFS = ['rings', 'rays', 'bands', 'dots', 'orb', 'lines'] as const;
type Motif = (typeof MOTIFS)[number];

export interface Cover {
  hue: number;
  /** The second gradient stop's hue. */
  hue2: number;
  saturation: number;
  /** Lightness of the two gradient stops, in percent. */
  light: number;
  light2: number;
  angle: number;
  motif: Motif;
  /** `ink` covers are pale and carry dark type; `cream` covers are deep and carry light type. */
  type: 'ink' | 'cream';
  /** 0-1: where the motif sits. */
  seedX: number;
  seedY: number;
}

/** FNV-1a: a small, stable 32-bit hash of the film id. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Relative luminance (WCAG) of an HSL colour. */
export function luminance(h: number, s: number, l: number): number {
  const sat = s / 100;
  const lig = l / 100;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return lig - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(f(0)) + 0.7152 * lin(f(8)) + 0.0722 * lin(f(4));
}

/**
 * The darkest a pale cover may get and the lightest a deep cover may get, as luminance. Both
 * keep 4.5:1 or more against the cover type colours in tokens.css (`--cover-ink`, luminance
 * about 0.010, and `--cover-cream`, about 0.84), so small text on a cover passes WCAG AA too.
 */
const PALE_MIN_LUM = 0.3;
const DEEP_MAX_LUM = 0.14;

/** Lowers (deep) or raises (pale) the lightness until the colour keeps its contrast with the type. */
function fit(h: number, s: number, l: number, type: Cover['type']): number {
  let light = l;
  if (type === 'cream') while (light > 4 && luminance(h, s, light) > DEEP_MAX_LUM) light -= 1;
  else while (light < 96 && luminance(h, s, light) < PALE_MIN_LUM) light += 1;
  return light;
}

/** Saturation of a cover with no tone and intensity: below every tagged cover. */
const UNTAGGED_SATURATION = 16;

/** Lightness by tone, 1 (light) to 5 (dark). */
const TONE_LIGHT = [0, 82, 74, 34, 27, 20];

export function coverOf(film: Pick<FilmView, 'id' | 'primaryGenre'> & { look?: Pick<AxisPoint, 'tone' | 'intensity'> }): Cover {
  const seed = hash(film.id);
  const base = GENRE_HUE[film.primaryGenre ?? ''] ?? FALLBACK_HUE;
  const tone = film.look?.tone ?? 4;
  const intensity = film.look?.intensity ?? 3;
  const type: Cover['type'] = tone <= 2 ? 'ink' : 'cream';
  const hue = (base + ((seed % 21) - 10) + 360) % 360;
  const hue2 = (hue + 14 + ((seed >>> 5) % 24)) % 360;
  // A title with no mood data (an untagged film, every series) gets a muted cover rather than a guessed mood.
  const saturation = film.look ? Math.round((type === 'ink' ? 20 : 24) + (intensity - 1) * 8) : UNTAGGED_SATURATION;
  const target = TONE_LIGHT[Math.min(5, Math.max(1, Math.round(tone)))]!;
  const drift = type === 'ink' ? -6 : 7;
  return {
    hue,
    hue2,
    saturation,
    light: fit(hue, saturation, target, type),
    light2: fit(hue2, saturation, target + drift, type),
    angle: 120 + ((seed >>> 9) % 120),
    motif: MOTIFS[(seed >>> 3) % MOTIFS.length]!,
    type,
    seedX: ((seed >>> 13) % 100) / 100,
    seedY: ((seed >>> 19) % 100) / 100,
  };
}

/** A title-length class: shorter titles are set larger on the cover. */
export function titleSize(title: string): 'xl' | 'l' | 'm' | 's' | 'xs' {
  const n = title.length;
  if (n <= 9) return 'xl';
  if (n <= 16) return 'l';
  if (n <= 26) return 'm';
  if (n <= 40) return 's';
  return 'xs';
}
