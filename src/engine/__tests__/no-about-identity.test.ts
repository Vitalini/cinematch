import { describe, it } from 'vitest';
import { MOODS } from '../moods.ts';
import { recommend } from '../recommend.ts';
import type { CandidateSource, RecommendInput, RecommendProfile, SeedModifier, Viewer } from '../types.ts';
import { normalize } from '../vector.ts';
import { byTitle, fixtureSource, fixtureTaggedCandidates, fixtureTaggedSource, fixtureVector, input } from './fixture-source.ts';
import { expectSnapshotRows } from './snapshot-rows.ts';

/**
 * Without "About you" answers the engine answers exactly as before they existed, for viewers with
 * a year of birth too. The snapshot was written once on the engine before that change and is never
 * edited; rows the kids rule acts on are checked by property (`expectSnapshotRows`). The tagged
 * fixture has its own snapshot, written once when the tag file was first applied.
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

async function rowsOn(source: CandidateSource) {
  const rows = [];
  for (const birthYear of [1990, 2016]) {
    for (const [name, req] of requests({ birthYear, refYear: 2026 })) {
      rows.push({ name: `born ${birthYear}: ${name}`, input: req, result: await recommend(req, { source }) });
    }
  }
  return rows;
}

describe('no "About you" answers', () => {
  it('gives the same picks, scores, components and reasons as the engine before the answers existed', async () => {
    expectSnapshotRows(new URL('./fixtures/no-about-snapshot.json', import.meta.url), await rowsOn(fixtureSource()));
  });

  it('gives the same answers on the tagged fixture as when its tags were first applied', async () => {
    expectSnapshotRows(new URL('./fixtures/no-about-snapshot-tagged.json', import.meta.url), await rowsOn(fixtureTaggedSource()), fixtureTaggedCandidates);
  });
});
