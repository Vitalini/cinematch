import { CENTROID_FIT, CENTROID_MIN_FILMS, deriveSignals } from '../../data/derive.ts';
import { continuousFits } from '../../data/axes/mood-fits.ts';
import { promptSet, tagFilms } from '../../data/axes/zero-shot.ts';
import type { FilmTag } from '../../data/axes/schema.ts';
import { moodRow, parseTagFile, readTagFile } from '../../data/axes/tagfile.ts';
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
const signals = deriveSignals(fixtureFilms.map((f) => ({ id: f.id, year: f.year, sitelinks: f.sitelinks, awardWins: 0, awardNoms: 0, criticScores: [] })));

type Mood = NonNullable<Candidate['mood']>;

/** The fixture tag-file rows: one per fixture film, from the committed tag file. */
const fixtureTagRows = (() => {
  const ids = new Set(fixtureFilms.map((f) => f.id));
  const rows = new Map(parseTagFile(readTagFile() ?? '').flatMap((r) => (ids.has(r.id) ? [[r.id, r] as const] : [])));
  const missing = fixtureFilms.filter((f) => !rows.has(f.id)).map((f) => f.id);
  if (missing.length) throw new Error(`catalog/film-tags.jsonl has no row for fixture films ${missing.join(', ')}`);
  return rows;
})();

/**
 * The fixture catalog as engine candidates from one stored mood row per film, with the centroids
 * and continuous fits the derive step computes from them: a mood's centroid is the mean of the
 * films with a stored fit of at least 0.8, else of its best 20.
 */
function catalogFrom(moods: readonly Mood[]): { candidates: Candidate[]; centroids: Partial<Record<MoodId, Float32Array>> } {
  const stored: Candidate[] = fixtureFilms.map((f, i) => ({
    id: f.id,
    embedding: fixtureVector(f.id),
    runtimeMin: f.runtime_min,
    year: f.year,
    releaseDate: f.release_date,
    lane: null,
    tagged: moods[i]!.family != null,
    minAge: minAgeFor(f.mpa_rating),
    seriesQid: f.series_qid,
    franchiseQid: null,
    primaryGenre: f.primary_genre,
    genres: f.genre_buckets,
    documentary: f.genre_buckets.includes('documentary'),
    qualityPct: signals[i]!.qualityPct,
    popPct: signals[i]!.popPct,
    views30d: null,
    quality: null,
    awardWins: 0,
    criticScore: null,
    mood: moods[i]!,
  }));
  const centroids: Partial<Record<MoodId, Float32Array>> = Object.fromEntries(
    MOODS.map((m) => {
      const ranked = stored
        .flatMap((c) => (c.mood?.fits[m.id] != null ? [{ c, fit: c.mood.fits[m.id]! }] : []))
        .sort((a, b) => b.fit - a.fit || (a.c.id < b.c.id ? -1 : 1))
        .filter((x, rank) => x.fit >= CENTROID_FIT || rank < CENTROID_MIN_FILMS);
      return [m.id, ranked.length ? meanUnit(ranked.map((x) => x.c.embedding)) : undefined];
    }).filter(([, v]) => v),
  );
  const fits = continuousFits(
    stored.map((c, i) => ({ vector: c.embedding, buckets: fixtureFilms[i]!.genre_buckets })),
    centroids,
  );
  return { candidates: stored.map((c, i) => ({ ...c, mood: { ...c.mood!, fits: fits[i]! } })), centroids };
}

const zeroShot = catalogFrom(
  fixtureTags.map((tag) => ({ axes: normalisePoint(tag.axes), fits: Object.fromEntries(tag.moods.map((m) => [m.id, m.fit])), familyOk: tag.family_ok, family: null, ageMin: null, known: null })),
);

const tagged = catalogFrom(
  fixtureFilms.map((f) => {
    const row = moodRow(fixtureTagRows.get(f.id)!);
    const axes = normalisePoint({ tone: row.tone, pace: row.pace, intensity: row.intensity, complexity: row.complexity });
    return { axes, fits: Object.fromEntries(row.moods.map((m) => [m.id, m.fit])), familyOk: row.familyOk, family: row.family, ageMin: row.tagMinAge, known: row.known };
  }),
);

/** The fixture catalog as engine candidates, with zero-shot tags. */
export const fixtureCandidates: Candidate[] = zeroShot.candidates;
/** Mood centroids of the zero-shot fixture. */
export const fixtureCentroids = zeroShot.centroids;

/** The fixture catalog as engine candidates, with the rows of the tag file. */
export const fixtureTaggedCandidates: Candidate[] = tagged.candidates;
/** Mood centroids of the tagged fixture. */
export const fixtureTaggedCentroids = tagged.centroids;

export function fixtureSource(films: readonly Candidate[] = fixtureCandidates): CandidateSource {
  return createMemorySource(films, fixtureCentroids);
}

/** The tagged fixture catalog as a source. */
export function fixtureTaggedSource(films: readonly Candidate[] = fixtureTaggedCandidates): CandidateSource {
  return createMemorySource(films, fixtureTaggedCentroids);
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
