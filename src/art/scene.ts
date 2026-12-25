import { normalisePoint, type AxisPoint } from '../engine/moods.ts';
import type { Axes } from '../engine/types.ts';
import { colourFamily, depthOf, type Depth } from '../components/title-block.ts';
import { mix } from './colour.ts';
import { createPen } from './draw.ts';
import {
  FILM_COLOURS,
  GENRE_WEIGHTS,
  GRADES,
  LIGHT_VEIL,
  LIGHT_VEIL_SHARE,
  NEUTRAL_COLOURS,
  NEUTRAL_GRADE_FACTOR,
  NEUTRAL_SCENE_SHARE,
  NEUTRAL_WEIGHTS,
  SCENE_COLOURS,
  SCENE_FAMILIES,
  SCENE_SHARE,
  type Colours,
  type SceneFamily,
} from './palettes.ts';
import { SUBJECTS } from './subjects.ts';

/** `full` is the picture of a large card and of a row; `thumb` has the few shapes that still read at 60 px. */
export type Drawing = 'full' | 'thumb';
export type SceneTheme = 'dark' | 'light';

/** One of the four compositions of a scene family. */
export type Shot = 0 | 1 | 2 | 3;

/** All that a film's picture needs. No text of the film is part of it. `shot` replaces the composition that the id picks. */
export type SceneInput = { id: string; genre: string | null | undefined; look?: AxisPoint | null; theme?: SceneTheme; shot?: Shot };

type Four = 0 | 1 | 2 | 3;

const SHOT_SCALE = [1, 0.84, 1.08, 0.9] as const;
const SUBJECT_X = [904, 986, 852, 944] as const;
const HORIZON_Y = [-52, -17, 17, 52] as const;
const LIGHT_DX = [-134, -26, 78] as const;
const LIGHT_Y = [182, 248, 302] as const;
/** The weather from which intensity: a veil, streaks, a flare. */
const WEATHER_FROM = [0.3, 0.6, 0.85] as const;
/** A film without a genre or without mood tags gets a quiet evening. */
const NEUTRAL_AXES: Axes = { tone: 0.75, pace: 0.5, intensity: 0.5, complexity: 0.5 };
const DARKNESS: Record<Depth, Four> = { light: 0, mid: 1, deep: 2 };
/** How much ink goes into the air, per depth. */
const AIR_INK: Record<Depth, number> = { light: 0, mid: 0.04, deep: 0.17 };

/** A number from 0 to 1 for a film and one choice: the same film always gets the same number. */
export function unit(id: string, choice: string): number {
  const text = `${id}:${choice}`;
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

function familyFor(id: string, weights: Partial<Record<SceneFamily, number>>): SceneFamily {
  const total = SCENE_FAMILIES.reduce((sum, family) => sum + (weights[family] ?? 0), 0);
  let left = unit(id, 'family') * total;
  return SCENE_FAMILIES.find((family) => (left -= weights[family] ?? 0) < 0) ?? 'window';
}

const between = (from: number, to: number, t: number) => from + (to - from) * t;

/** Everything that decides a film's picture: the scene, its place, its light and its colours. */
export function sceneFor({ id, genre, look, theme = 'dark', shot: chosen }: SceneInput) {
  const known = genre && Object.hasOwn(GENRE_WEIGHTS, genre) ? GENRE_WEIGHTS[genre] : undefined;
  const neutral = !known || !look;
  const axes = neutral ? NEUTRAL_AXES : normalisePoint(look);
  const four = (choice: string) => Math.floor(unit(id, choice) * 4) as Four;

  const family = familyFor(id, neutral ? NEUTRAL_WEIGHTS : known);
  const depth = depthOf(axes.tone);
  const group = neutral ? null : colourFamily(genre);
  const filmColours = group ? FILM_COLOURS[group][depth] : NEUTRAL_COLOURS;
  const sceneShare = neutral ? NEUTRAL_SCENE_SHARE : SCENE_SHARE;
  const grade = four('grade');
  const { colours: gradeColours, share: gradeShare } = GRADES[grade]!;
  const colour = (i: Four) => {
    const own = mix(filmColours[i], SCENE_COLOURS[family][i], sceneShare[i]);
    const graded = mix(own, gradeColours[i], gradeShare * (neutral ? NEUTRAL_GRADE_FACTOR : 1));
    return theme === 'light' ? mix(graded, LIGHT_VEIL, LIGHT_VEIL_SHARE[i]) : graded;
  };
  const ink = colour(3);
  const colours: Colours = [colour(0), mix(colour(1), ink, AIR_INK[depth]), colour(2), ink];

  const shot = chosen ?? four('shot');
  const horizon = four('horizon');
  const light = Math.floor(unit(id, 'light') * 9);
  return {
    id,
    family,
    /** One of four compositions of the family. */
    shot,
    horizon,
    /** One of nine places of the light. */
    light,
    mirror: unit(id, 'mirror') < 0.5 ? 1 : -1,
    /** Starts the small random details of the drawing. */
    seed: unit(id, 'marks') * 4294967296,
    colours,
    darkness: DARKNESS[depth],
    x: SUBJECT_X[shot],
    scale: SHOT_SCALE[shot],
    lightDx: LIGHT_DX[light % 3]!,
    lightY: LIGHT_Y[Math.floor(light / 3)]!,
    // Pace: a quick film has a lower horizon, a tilt and longer beams.
    shiftY: HORIZON_Y[horizon] + Math.round(between(-12, 12, axes.pace)),
    tilt: Math.round(between(0, -12, axes.pace)),
    span: Math.round(between(128, 250, axes.pace)),
    // Intensity: a stronger film has more weather and a smaller, brighter light.
    weather: WEATHER_FROM.filter((from) => from <= axes.intensity).length,
    power: between(0.55, 0.96, axes.intensity),
    radius: Math.round(between(380, 265, axes.intensity)),
    size: between(0.9, 1.15, axes.intensity),
    // Story: a complex film has more planes and more in the air.
    plane: between(0.12, 0.52, axes.complexity),
    marks: Math.round(between(20, 68, axes.complexity)),
    accent: between(0.02, 0.14, axes.complexity),
  };
}

export type Scene = ReturnType<typeof sceneFor>;

/** The picture as one SVG text of 1280 x 720. It has no text, no script, no filter and no outside address. */
export function sceneSvg(scene: Scene, drawing: Drawing): string {
  const pen = createPen(scene, drawing === 'thumb');
  pen.group(`translate(0 ${scene.shiftY})`, () => SUBJECTS[scene.family](pen));
  return pen.finish();
}

/** The colours of the scene from top to bottom, each with its place in percent: what a box shows before its picture. */
export const sceneGradient = ({ colours: [top, air, source, ink] }: Scene): [colour: string, at: number][] => [[top, 0], [air, 38], [mix(source, air, 0.35), 62], [ink, 100]];
