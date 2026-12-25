import type { ColourFamily, Depth } from '../components/title-block.ts';

/** Four colours of a scene, as hex: the top of the sky, the air, the light source and the ink. */
export type Colours = readonly [top: string, air: string, source: string, ink: string];

/** The order matters: a film's family is drawn from the weights in this order. */
export const SCENE_FAMILIES = ['orbit', 'city', 'beacon', 'wood', 'road', 'summit', 'window', 'stage', 'snow', 'deep', 'squall', 'street', 'front', 'prism', 'keep', 'fair'] as const;
export type SceneFamily = (typeof SCENE_FAMILIES)[number];
type Weights = Partial<Record<SceneFamily, number>>;

/** How often each genre gets each family of scenes. */
export const GENRE_WEIGHTS: Partial<Record<string, Weights>> = {
  comedy: { fair: 5, street: 5, window: 4, stage: 3, road: 2, beacon: 3 },
  animation: { keep: 5, fair: 5, wood: 4, deep: 3, snow: 3, orbit: 3 },
  family: { snow: 5, wood: 5, fair: 4, street: 4, deep: 3, keep: 3 },
  adventure: { summit: 5, wood: 5, keep: 3, squall: 3, road: 4, deep: 3 },
  drama: { window: 5, street: 4, beacon: 4, stage: 3, snow: 3, city: 3 },
  romance: { beacon: 5, window: 5, fair: 4, street: 3, snow: 3, stage: 3 },
  biography: { window: 4, stage: 5, prism: 4, city: 3, street: 3 },
  music: { stage: 8, fair: 4, city: 4, window: 3, prism: 3 },
  thriller: { squall: 5, city: 5, road: 4, wood: 3, beacon: 3, summit: 3 },
  crime: { city: 6, road: 4, street: 4, window: 3, beacon: 3 },
  action: { road: 5, city: 5, summit: 4, squall: 4, front: 3, orbit: 2 },
  horror: { wood: 5, street: 4, window: 4, squall: 3, fair: 3, snow: 3 },
  war: { front: 8, squall: 4, summit: 3, city: 3, wood: 3 },
  mystery: { beacon: 5, window: 5, snow: 4, wood: 3, city: 4, prism: 2 },
  science_fiction: { orbit: 8, city: 4, deep: 3, prism: 4, road: 3 },
  fantasy: { keep: 7, wood: 5, deep: 4, summit: 3, orbit: 3, snow: 3 },
  documentary: { prism: 5, deep: 5, summit: 4, city: 3, wood: 4, beacon: 3 },
  history: { front: 4, window: 4, beacon: 4, squall: 4, street: 3, stage: 3 },
  western: { road: 8, summit: 4, front: 3, wood: 4, street: 3 },
  sport: { stage: 5, road: 5, summit: 4, city: 4, prism: 3 },
};

/** For a film with no genre, an unknown genre or no mood tags. */
export const NEUTRAL_WEIGHTS: Weights = { city: 3, beacon: 3, snow: 3, street: 3, window: 3, wood: 3 };

/** The genre and the tone of the film choose one of these. */
export const FILM_COLOURS: Record<ColourFamily, Record<Depth, Colours>> = {
  warm: {
    light: ['#6c2949', '#ff8a46', '#fff28a', '#321734'],
    mid: ['#4d204c', '#f7552e', '#ffca73', '#201330'],
    deep: ['#2c172c', '#a13a27', '#ff9f42', '#180e20'],
  },
  rose: {
    light: ['#4b3069', '#ff8092', '#ffde91', '#271833'],
    mid: ['#39204e', '#dc4a68', '#ffaf72', '#230f27'],
    deep: ['#271538', '#84336a', '#fd8052', '#140d24'],
  },
  blue: {
    light: ['#1a3875', '#32a5cf', '#ffe3b9', '#071636'],
    mid: ['#131745', '#3162ae', '#8be6ff', '#08122b'],
    deep: ['#091130', '#353882', '#72d9ff', '#070c24'],
  },
  violet: {
    light: ['#4d288a', '#dd67bb', '#ffd294', '#201341'],
    mid: ['#171048', '#5446af', '#86cfff', '#0a1130'],
    deep: ['#120c31', '#34368d', '#d989fe', '#0b0b24'],
  },
  green: {
    light: ['#194366', '#3bbba4', '#ffe484', '#0d212d'],
    mid: ['#083148', '#148392', '#87f9bc', '#061829'],
    deep: ['#0b1d30', '#195262', '#74d4c7', '#041422'],
  },
};
export const NEUTRAL_COLOURS: Colours = ['#0c1534', '#254577', '#aacaff', '#0a1126'];

/** The own colours of each family of scenes. */
export const SCENE_COLOURS: Record<SceneFamily, Colours> = {
  orbit: ['#090e28', '#225baa', '#ffac82', '#070b20'],
  city: ['#160e31', '#7040ac', '#ff805c', '#100d26'],
  beacon: ['#31276a', '#fb6361', '#ffe09a', '#1d1432'],
  wood: ['#032d3a', '#09987e', '#fff394', '#031d26'],
  road: ['#611531', '#f45b1c', '#ffd77e', '#200f23'],
  summit: ['#202366', '#5976cd', '#ffac95', '#101431'],
  window: ['#351346', '#c54774', '#ffc481', '#1e112d'],
  stage: ['#1a0f32', '#8c265f', '#ff904b', '#110b1f'],
  snow: ['#081943', '#04729e', '#8dffdb', '#0b1936'],
  deep: ['#043364', '#00889f', '#98ffed', '#021630'],
  squall: ['#150e32', '#535589', '#f5ab88', '#0c1027'],
  street: ['#323b8e', '#cb6b95', '#ffd58e', '#14132e'],
  front: ['#331a26', '#c54620', '#ffd078', '#170f1c'],
  prism: ['#080e2a', '#0f91ae', '#ff8a50', '#080c22'],
  keep: ['#361674', '#ad4fd4', '#ffc677', '#180e38'],
  fair: ['#2b2172', '#fc4f8d', '#ffd958', '#1b1234'],
};
/** The part of a scene's own colour in the mix with the film's colour, per colour. */
export const SCENE_SHARE = [0.78, 0.79, 0.84, 0.84] as const;
export const NEUTRAL_SCENE_SHARE = [0.12, 0.2, 0.17, 0.2] as const;

/** Four colour grades: a second film of the same family does not look like the first. */
export const GRADES: readonly { colours: Colours; share: number }[] = [
  { colours: NEUTRAL_COLOURS, share: 0 },
  { colours: ['#091845', '#208fbd', '#8bf5ff', '#071135'], share: 0.55 },
  { colours: ['#4f1036', '#e44350', '#ffdd67', '#1a0c27'], share: 0.45 },
  { colours: ['#151056', '#6740c9', '#ff7090', '#120a2e'], share: 0.53 },
];
export const NEUTRAL_GRADE_FACTOR = 0.45;

/** The light theme lifts every colour a little toward warm white. */
export const LIGHT_VEIL = '#fff3e4';
export const LIGHT_VEIL_SHARE = [0.14, 0.12, 0.09, 0.055] as const;

export const HOT = '#fff9db';
export const COLD = '#98e8ff';
export const LAMP = '#ffae55';
