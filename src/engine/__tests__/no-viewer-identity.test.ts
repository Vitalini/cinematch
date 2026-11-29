import { describe, expect, it } from 'vitest';
import { MOODS } from '../moods.ts';
import { recommend } from '../recommend.ts';
import type { RecommendInput, RecommendResult, SeedModifier } from '../types.ts';
import { normalize } from '../vector.ts';
import { byTitle, fixtureSource, fixtureVector, input } from './fixture-source.ts';

/**
 * Without a year of birth the engine answers exactly as before the age layer existed. The
 * snapshot was written once on the engine before that change and is never edited.
 */
const loved = ['Arrival', 'Paddington 2', 'Memento'].map(byTitle);
const taste = normalize(loved.reduce((sum, id) => sum.map((x, i) => x + fixtureVector(id)[i]!), new Float32Array(fixtureVector(loved[0]!).length)));
const profiles = { noTaste: {}, threeLoved: { taste, ratedCount: 3, likedIds: new Set(loved) } };
const seeds: Array<[string, SeedModifier]> = [['Die Hard', 'lighter'], ['The Green Mile', 'shorter'], ['Rear Window', 'newer'], ['Before Sunrise', 'faster']];

const requests: Array<[string, RecommendInput]> = [
  ...MOODS.flatMap((m) =>
    Object.entries(profiles).flatMap(([p, profile]) =>
      (['solo', 'kids'] as const).map((company): [string, RecommendInput] => [`${m.id} ${p} ${company}`, input({ moodId: m.id, company }, profile)]),
    ),
  ),
  ...seeds.map(([title, modifier]): [string, RecommendInput] => [`like ${title}, ${modifier}`, input({ seed: { filmId: byTitle(title), modifiers: [modifier] } })]),
  ['genres', input({ genres: ['comedy', 'romance'] })],
  ['query vector', input({ queryVector: fixtureVector(byTitle('Coco')) })],
  ['axis target', input({ axisTarget: { tone: 0.9, pace: 0.2 } })],
  ['lesser known', input({ moodId: 'tense', lesserKnown: true })],
  ['runtime', input({ moodId: 'funny', maxRuntimeMin: 100 })],
  ['documentaries', input({ moodId: 'moving', includeDocumentaries: true })],
];

/** The whole result except the engine version and the weights, which may change. */
const comparable = ({ engineVersion: _version, weights: _weights, ...rest }: RecommendResult) => rest;

describe('no year of birth', () => {
  it('gives the same picks, scores, components and reasons as the engine before the age layer', async () => {
    const source = fixtureSource();
    const results: Record<string, unknown> = {};
    for (const [name, req] of requests) {
      results[name] = comparable(await recommend(req, { source }));
    }
    await expect(`${JSON.stringify(results, null, 1)}\n`).toMatchFileSnapshot('./fixtures/no-viewer-snapshot.json');
  });
});
