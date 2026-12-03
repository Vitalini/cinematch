import type { Axes, MoodId } from './types.ts';

/** Mood axes on an integer scale of 1-5. */
export const AXES = ['tone', 'pace', 'intensity', 'complexity'] as const;
export type Axis = (typeof AXES)[number];
export type AxisPoint = Record<Axis, number>;

/** Axes present in a target, in the fixed axis order. */
export const targetAxes = (t: Partial<Axes>) => AXES.filter((k) => t[k] != null);

/** Maps an axis value of 1-5 to [0, 1]. */
export const normaliseAxis = (v: number) => (v - 1) / 4;

/** Maps a point on the 1-5 axes to [0, 1] per axis. */
export const normalisePoint = (p: AxisPoint): AxisPoint => ({ tone: normaliseAxis(p.tone), pace: normaliseAxis(p.pace), intensity: normaliseAxis(p.intensity), complexity: normaliseAxis(p.complexity) });

export interface Mood {
  id: MoodId;
  label: string;
  /** Target point on the 1-5 axes. */
  target: AxisPoint;
  /** Three phrasings of the mood, written for the zero-shot tagger. */
  prompts: readonly [string, string, string];
}

const at = (tone: number, pace: number, intensity: number, complexity: number): AxisPoint => ({ tone, pace, intensity, complexity });

export const MOODS: readonly Mood[] = [
  {
    id: 'cozy',
    label: 'Cozy',
    target: at(1, 2, 1, 1),
    prompts: ['a warm, cozy, gentle film to curl up with', 'a comforting, sweet and wholesome film', 'a soft, heartwarming film with small kind moments'],
  },
  {
    id: 'funny',
    label: 'Make me laugh',
    target: at(1, 4, 1, 1),
    prompts: ['a hilarious comedy full of jokes and gags', 'a silly, laugh-out-loud funny film', 'a witty, absurd comedy that makes you laugh'],
  },
  {
    id: 'feel_good',
    label: 'Feel good',
    target: at(1, 3, 2, 2),
    prompts: ['an uplifting, feel-good film with a happy ending', 'an inspiring, joyful film that leaves you smiling', 'an optimistic film about friendship and hope'],
  },
  {
    id: 'romantic',
    label: 'Romantic',
    target: at(2, 2, 3, 2),
    prompts: ['a romantic film about two people falling in love', 'a love story full of longing and tenderness', 'a romance about a couple and their relationship'],
  },
  {
    id: 'adrenaline',
    label: 'Adrenaline',
    target: at(3, 5, 4, 2),
    prompts: ['an explosive action film with fights, chases and stunts', 'a fast, adrenaline-fuelled action thriller', 'a high-octane film with gunfights and car chases'],
  },
  {
    id: 'tense',
    label: 'Edge of the seat',
    target: at(4, 3, 4, 3),
    prompts: ['a tense, suspenseful thriller that keeps you on the edge of your seat', 'a gripping film full of suspense and danger', 'a nerve-racking thriller with a ticking clock'],
  },
  {
    id: 'scary',
    label: 'Scary',
    target: at(5, 3, 5, 2),
    prompts: ['a terrifying horror film with ghosts and monsters', 'a frightening, creepy film full of dread and jump scares', 'a supernatural horror film about a haunting'],
  },
  {
    id: 'mind_bending',
    label: 'Make me think',
    target: at(3, 3, 3, 5),
    prompts: ['a mind-bending, puzzling film with a twisting plot', 'a cerebral film about time, memory and identity', 'a thought-provoking, intricate film that rewards attention'],
  },
  {
    id: 'moving',
    label: 'Have a good cry',
    target: at(3, 2, 5, 3),
    prompts: ['a deeply moving, tearjerking drama about loss and grief', 'a heartbreaking film that makes you cry', 'an emotional story about death, love and sacrifice'],
  },
  {
    id: 'dark_gritty',
    label: 'Dark and gritty',
    target: at(5, 3, 4, 3),
    prompts: ['a dark, gritty crime film about violence and corruption', 'a bleak, brutal film set in a criminal underworld', 'a grim, morally murky film about killers and drugs'],
  },
  {
    id: 'epic',
    label: 'Epic adventure',
    target: at(2, 4, 3, 3),
    prompts: ['an epic adventure on a grand quest across vast lands', 'a sweeping saga with heroes, battles and journeys', 'a spectacular adventure film about an expedition'],
  },
  {
    id: 'calm_beautiful',
    label: 'Calm and beautiful',
    target: at(2, 1, 2, 3),
    prompts: ['a calm, quiet, contemplative film about everyday life', 'a slow, beautiful and meditative film', 'a gentle, poetic film with long quiet scenes'],
  },
];

/** The mood ids in display order, typed for enum schemas. */
export const MOOD_IDS = MOODS.map((m) => m.id) as [MoodId, ...MoodId[]];

/** Genre buckets that stand for each mood: part of a film's mood fit, and the genre-only baseline's whole signal. */
export const MOOD_GENRES: Record<MoodId, readonly string[]> = {
  cozy: ['comedy', 'romance', 'family', 'animation'],
  funny: ['comedy'],
  feel_good: ['comedy', 'family', 'music', 'sport'],
  romantic: ['romance'],
  adrenaline: ['action', 'thriller'],
  tense: ['thriller', 'crime', 'mystery'],
  scary: ['horror'],
  mind_bending: ['science_fiction', 'mystery'],
  moving: ['drama', 'romance', 'war'],
  dark_gritty: ['crime', 'thriller'],
  epic: ['adventure', 'fantasy', 'action'],
  calm_beautiful: ['drama', 'romance'],
};
