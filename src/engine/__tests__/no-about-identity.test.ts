import { describe, expect, it } from 'vitest';
import { MOODS } from '../moods.ts';
import { recommend } from '../recommend.ts';
import type { RecommendInput, RecommendProfile, RecommendResult, SeedModifier, Viewer } from '../types.ts';
import { normalize } from '../vector.ts';
import { byTitle, fixtureSource, fixtureVector, input } from './fixture-source.ts';

/**
 * Without "About you" answers the engine answers exactly as before they existed, for viewers with
 * a year of birth too. The snapshot was written once on the engine before that change and is never edited.
 */
const loved = ['Arrival', 'Paddington 2', 'Memento'].map(byTitle);
const taste = normalize(loved.reduce((sum, id) => sum.map((x, i) => x + fixtureVector(id)[i]!), new Float32Array(fixtureVector(loved[0]!).length)));
const seeds: Array<[string, SeedModifier]> = [['Die Hard', 'lighter'], ['The Green Mile', 'shorter'], ['Rear Window', 'newer'], ['Before Sunrise', 'faster']];

function requests(viewer: Viewer): Array<[string, RecommendInput]> {
  const profiles: Record<string, Partial<RecommendProfile>> = { noTaste: { viewer }, threeLoved: { taste, ratedCount: 3, likedIds: new Set(loved), viewer } };
  return [
    ...MOODS.flatMap((m) =>
      Object.entries(profiles).flatMap(([p, profile]) =>
        (['solo', 'kids'] as const).map((company): [string, RecommendInput] => [`${m.id} ${p} ${company}`, input({ moodId: m.id, company }, profile)]),
      ),
    ),
    ...seeds.map(([title, modifier]): [string, RecommendInput] => [`like ${title}, ${modifier}`, input({ seed: { filmId: byTitle(title), modifiers: [modifier] } }, { viewer })]),
    ['genres', input({ genres: ['comedy', 'romance'] }, { viewer })],
    ['query vector', input({ queryVector: fixtureVector(byTitle('Coco')) }, { viewer })],
    ['axis target', input({ axisTarget: { tone: 0.9, pace: 0.2 } }, { viewer })],
    ['lesser known', input({ moodId: 'tense', lesserKnown: true }, { viewer })],
    ['runtime', input({ moodId: 'funny', maxRuntimeMin: 100 }, { viewer })],
    ['documentaries', input({ moodId: 'moving', includeDocumentaries: true }, { viewer })],
  ];
}

/** The whole result except the engine version and the weights, which may change. */
const comparable = ({ engineVersion: _version, weights: _weights, ...rest }: RecommendResult) => rest;

describe('no "About you" answers', () => {
  it('gives the same picks, scores, components and reasons as the engine before the answers existed', async () => {
    const source = fixtureSource();
    const results: Record<string, unknown> = {};
    for (const birthYear of [1990, 2016]) {
      for (const [name, req] of requests({ birthYear, refYear: 2026 })) {
        results[`born ${birthYear}: ${name}`] = comparable(await recommend(req, { source }));
      }
    }
    await expect(`${JSON.stringify(results, null, 1)}\n`).toMatchFileSnapshot('./fixtures/no-about-snapshot.json');
  });
});
