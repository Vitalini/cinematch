import { buildFilters, compareQids, passesFilters } from '../engine/filters.ts';
import type { Candidate, MoodId, RecommendInput } from '../engine/types.ts';

/** Genre buckets that stand for each mood in the genre-only baseline. */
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

/** Words in free text that name a genre bucket. */
const TEXT_GENRES: Array<[RegExp, string]> = [
  [/\bhorror\b/i, 'horror'],
  [/\bwar\b|\bsoldiers?\b/i, 'war'],
  [/\bsports?\b/i, 'sport'],
  [/\bmusic(al)?\b/i, 'music'],
  [/\bdocumentar(y|ies)\b/i, 'documentary'],
  [/\bheist\b|\bcrime\b|\bgangsters?\b/i, 'crime'],
  [/\bcourtroom\b|\btrial\b|\bdrama\b/i, 'drama'],
  [/\bspace\b|\bsci-?fi\b|\bscience fiction\b/i, 'science_fiction'],
  [/\bfunny\b|\bcomed(y|ies)\b/i, 'comedy'],
  [/\broman(ce|tic)\b/i, 'romance'],
  [/\bthrillers?\b/i, 'thriller'],
  [/\badventure\b|\broad trip\b/i, 'adventure'],
  [/\bmyster(y|ies)\b/i, 'mystery'],
  [/\bwesterns?\b/i, 'western'],
  [/\bfantasy\b/i, 'fantasy'],
];

export const textGenres = (text: string) => TEXT_GENRES.filter(([re]) => re.test(text)).map(([, b]) => b);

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
