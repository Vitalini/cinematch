import { compareQids, passesFilters, tagged } from './filters.ts';
import { isFresh } from './fresh.ts';
import { catalogScale } from './scale.ts';
import { round6, targetMatch } from './score.ts';
import type { Candidate, CandidateQuery, CandidateSource, MoodId } from './types.ts';
import { dot } from './vector.ts';

/** The best `limit` films by `value`, descending; ties by QID. Values are compared at 1e-6. */
export function topBy(films: readonly Candidate[], value: (c: Candidate) => number, limit: number): Candidate[] {
  return films
    .map((c) => ({ c, v: round6(value(c)) }))
    .sort((a, b) => b.v - a.v || compareQids(a.c.id, b.c.id))
    .slice(0, limit)
    .map((x) => x.c);
}

/** The two retrieval halves over an in-memory list, deduplicated and ordered by QID. */
export function selectCandidates(films: readonly Candidate[], q: CandidateQuery): Candidate[] {
  const eligible = films.filter((c) => passesFilters(c, q.filters));
  const { vector, target } = q;
  const nearest = vector ? topBy(eligible, (c) => dot(c.embedding, vector), q.limit) : topBy(eligible, (c) => c.qualityPct ?? -1, q.limit);
  const byMood = target ? topBy(eligible, (c) => (c.mood ? targetMatch(c.mood, target, q.moodId) : -1), q.limit) : [];
  const union = new Map<string, Candidate>();
  for (const c of [...nearest, ...byMood]) union.set(c.id, c);
  return [...union.values()].sort((a, b) => compareQids(a.id, b.id));
}

/** A candidate source over films held in memory: an exact scan in TypeScript. */
export function createMemorySource(films: readonly Candidate[], centroids: Partial<Record<MoodId, Float32Array>>): CandidateSource {
  const byId = new Map(films.map((f) => [f.id, f]));
  return {
    async candidates(q) {
      return selectCandidates(films, q);
    },
    async freshCandidates(filters, today) {
      return films.filter((c) => isFresh(c.releaseDate, today) && passesFilters(c, filters));
    },
    async freshCohort(today) {
      return films.filter((c) => isFresh(c.releaseDate, today) && tagged(c)).map(({ id, views30d, quality }) => ({ id, views30d, quality }));
    },
    async films(ids) {
      return ids.flatMap((id) => byId.get(id) ?? []);
    },
    async moodCentroid(moodId) {
      return centroids[moodId] ?? null;
    },
    async similarityScales(refs) {
      return refs.map((r) => catalogScale(films, r.vector, r.film));
    },
  };
}
