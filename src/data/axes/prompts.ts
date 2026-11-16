import type { Axis } from '../../engine/moods.ts';

/** Three phrasings per axis pole. A pole vector is the normalised mean of their embeddings. */
export const AXIS_PROMPTS: Record<Axis, { low: readonly string[]; high: readonly string[] }> = {
  tone: {
    low: ['a cheerful, lighthearted, upbeat film', 'a sunny, playful and happy film', 'a light, funny and optimistic film'],
    high: ['a bleak, dark, disturbing film', 'a grim, violent and hopeless film', 'a sinister, depressing film about death and cruelty'],
  },
  pace: {
    low: ['a slow, contemplative, quiet film', 'a meditative film with long, still scenes', 'a leisurely, gentle film where little happens'],
    high: ['a fast, kinetic, action-packed film', 'a frantic film full of chases, fights and explosions', 'a breakneck, high-energy thrill ride'],
  },
  intensity: {
    low: ['an easy, relaxing film with low stakes', 'a carefree, breezy film with nothing serious at stake', 'a harmless, gentle film for a lazy evening'],
    high: ['a heavy, harrowing, emotionally draining film', 'an intense, devastating film about trauma and loss', 'a distressing film with life-or-death stakes'],
  },
  complexity: {
    low: ['a simple, straightforward film with an easy plot', 'a predictable, easy-to-follow crowd-pleaser', 'a plain, uncomplicated story for a light watch'],
    high: ['a demanding, puzzle-like film with a complex plot', 'an intricate, layered film with non-linear storytelling', 'a challenging, ambiguous film full of ideas and twists'],
  },
};
