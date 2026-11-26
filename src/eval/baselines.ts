import { buildFilters, compareQids, passesFilters } from '../engine/filters.ts';
import { MOOD_GENRES } from '../engine/moods.ts';
import type { Candidate, RecommendInput } from '../engine/types.ts';
import { textGenres } from '../server/parse-text.ts';

/** A film as the baselines see it: the engine candidate plus its genre buckets. */
export interface BaselineFilm {
  candidate: Candidate;
  buckets: readonly string[];
}

const eligible = (films: readonly BaselineFilm[], input: RecommendInput, seed: Candidate | null) => {
  const filters = buildFilters(input, seed);
  return films.filter((f) => passesFilters(f.candidate, filters));
};

/** Films that pass the engine's filters, most popular first. */
export function mostPopular(films: readonly BaselineFilm[], input: RecommendInput, seed: Candidate | null, k: number): string[] {
  return eligible(films, input, seed)
    .sort((a, b) => (b.candidate.popPct ?? 0) - (a.candidate.popPct ?? 0) || compareQids(a.candidate.id, b.candidate.id))
    .slice(0, k)
    .map((f) => f.candidate.id);
}

/**
 * Films that pass the engine's filters, by the number of genre buckets shared with the
 * request's buckets, then by quality.
 */
export function genreOnly(films: readonly BaselineFilm[], input: RecommendInput, seed: Candidate | null, buckets: readonly string[], k: number): string[] {
  const want = new Set(buckets);
  const overlap = (f: BaselineFilm) => f.buckets.filter((b) => want.has(b)).length;
  return eligible(films, input, seed)
    .map((f) => ({ f, o: overlap(f) }))
    .sort((a, b) => b.o - a.o || (b.f.candidate.qualityPct ?? 0) - (a.f.candidate.qualityPct ?? 0) || compareQids(a.f.candidate.id, b.f.candidate.id))
    .slice(0, k)
    .map((x) => x.f.candidate.id);
}

/** The request's genre buckets: the seed's, else the mood's plus any named in the text. */
export function requestGenres(input: RecommendInput, text: string, seedBuckets: readonly string[] | null): string[] {
  if (seedBuckets) return [...seedBuckets];
  const mood = input.request.moodId ? MOOD_GENRES[input.request.moodId] : [];
  return [...new Set([...mood, ...textGenres(text)])];
}
