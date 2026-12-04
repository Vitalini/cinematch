import { describe, it } from 'vitest';
import { MOODS } from '../moods.ts';
import { recommend } from '../recommend.ts';
import type { CandidateSource, RecommendInput, SeedModifier } from '../types.ts';
import { normalize } from '../vector.ts';
import { byTitle, fixtureSource, fixtureTaggedCandidates, fixtureTaggedSource, fixtureVector, input } from './fixture-source.ts';
import { expectSnapshotRows } from './snapshot-rows.ts';

/**
 * Without a year of birth the engine answers exactly as before the age layer existed. The
 * snapshot was written once on the engine before that change and is never edited; rows the kids
 * rule acts on are checked by property (`expectSnapshotRows`). The tagged fixture has its own
 * snapshot, written once when the tag file was first applied.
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

async function rowsOn(source: CandidateSource) {
  const rows = [];
  for (const [name, req] of requests) rows.push({ name, input: req, result: await recommend(req, { source }) });
  return rows;
}

describe('no year of birth', () => {
  it('gives the same picks, scores, components and reasons as the engine before the age layer', async () => {
    expectSnapshotRows(new URL('./fixtures/no-viewer-snapshot.json', import.meta.url), await rowsOn(fixtureSource()));
  });

  it('gives the same answers on the tagged fixture as when its tags were first applied', async () => {
    expectSnapshotRows(new URL('./fixtures/no-viewer-snapshot-tagged.json', import.meta.url), await rowsOn(fixtureTaggedSource()), fixtureTaggedCandidates);
  });
});
