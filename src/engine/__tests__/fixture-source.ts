import { CENTROID_FIT, CENTROID_MIN_FILMS, deriveSignals } from '../../data/derive.ts';
import { continuousFits } from '../../data/axes/mood-fits.ts';
import { promptSet, tagFilms } from '../../data/axes/zero-shot.ts';
import type { FilmTag } from '../../data/axes/schema.ts';
import { minAgeFor } from '../../data/film-facts.ts';
import { decodeVector, readFixture, readFixtureEmbeddings, type FixtureFilm } from '../../db/load-fixture.ts';
import { createMemorySource } from '../memory-source.ts';
import { MOODS, normalisePoint } from '../moods.ts';
import type { Candidate, CandidateSource, MoodId, RecommendInput } from '../types.ts';
import { meanUnit } from '../vector.ts';

export const fixtureFilms: FixtureFilm[] = readFixture();
const embeddings = readFixtureEmbeddings()!;
export const fixtureVector = (id: string) => decodeVector(embeddings.films[id]!.vector);

/** Zero-shot tags of the fixture, from the committed film and prompt vectors (no model). */
export const fixtureTags: FilmTag[] = tagFilms(
  fixtureFilms.map((f) => ({ id: f.id, vector: fixtureVector(f.id), buckets: f.genre_buckets, mpaRating: f.mpa_rating })),
  promptSet(new Map(Object.entries(embeddings.prompts).map(([t, v]) => [t, decodeVector(v)]))),
);

/** The fixture has no awards or critic scores, so quality comes from sitelinks alone. */
const signals = deriveSignals(fixtureFilms.map((f) => ({ id: f.id, sitelinks: f.sitelinks, awardWins: 0, awardNoms: 0, criticScores: [] })));

/** The fixture catalog as engine candidates, first with the stored top-3 fits. */
const taggedCandidates: Candidate[] = fixtureFilms.map((f, i) => {
  const tag = fixtureTags[i]!;
  return {
    id: f.id,
    embedding: fixtureVector(f.id),
    runtimeMin: f.runtime_min,
    year: f.year,
    minAge: minAgeFor(f.mpa_rating),
    seriesQid: f.series_qid,
    franchiseQid: null,
    primaryGenre: f.primary_genre,
    genres: f.genre_buckets,
    documentary: f.genre_buckets.includes('documentary'),
    qualityPct: signals[i]!.qualityPct,
    popPct: signals[i]!.popPct,
    awardWins: 0,
    criticScore: null,
    mood: { axes: normalisePoint(tag.axes), fits: Object.fromEntries(tag.moods.map((m) => [m.id, m.fit])), familyOk: tag.family_ok, family: null, ageMin: null, known: null },
  };
});

/** Mood centroids computed as the derive step does: films with fit >= 0.8, else the best 20. */
export const fixtureCentroids: Partial<Record<MoodId, Float32Array>> = Object.fromEntries(
  MOODS.map((m) => {
    const ranked = taggedCandidates
      .flatMap((c) => (c.mood?.fits[m.id] != null ? [{ c, fit: c.mood.fits[m.id]! }] : []))
      .sort((a, b) => b.fit - a.fit || (a.c.id < b.c.id ? -1 : 1))
      .filter((x, rank) => x.fit >= CENTROID_FIT || rank < CENTROID_MIN_FILMS);
    return [m.id, ranked.length ? meanUnit(ranked.map((x) => x.c.embedding)) : undefined];
  }).filter(([, v]) => v),
);

/** Continuous mood fits, as the derive step writes them after the centroids. */
const fits = continuousFits(
  taggedCandidates.map((c, i) => ({ vector: c.embedding, buckets: fixtureFilms[i]!.genre_buckets })),
  fixtureCentroids,
);

/** The fixture catalog as engine candidates. */
export const fixtureCandidates: Candidate[] = taggedCandidates.map((c, i) => ({ ...c, mood: { ...c.mood!, fits: fits[i]! } }));

export function fixtureSource(films: readonly Candidate[] = fixtureCandidates): CandidateSource {
  return createMemorySource(films, fixtureCentroids);
}

export const byTitle = (title: string) => fixtureFilms.find((f) => f.title === title)!.id;

/** A request with defaults: solo, no profile. */
export function input(request: Partial<RecommendInput['request']> = {}, profile: Partial<RecommendInput['profile']> = {}): RecommendInput {
  return {
    request: { company: 'solo', ...request },
    profile: { taste: null, ratedCount: 0, excludeIds: new Set(), notThisIds: new Set(), likedIds: new Set(), ...profile },
    catalogVersion: 'fixture-1',
  };
}
