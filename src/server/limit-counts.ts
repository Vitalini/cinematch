import { buildFilters } from '../engine/filters.ts';
import type { CandidateSource, RecommendInput } from '../engine/types.ts';
import type { AppliedWord } from './parse-text.ts';
import { withoutParts, type RequestPart } from './request-parts.ts';

/** A count stops here; the page then says "100 or more". */
export const COUNT_LIMIT = 100;
/** A count that takes longer is left out: the row stands without a number. */
export const COUNT_MS = 1_000;

/** A limit of a request that fits no film, and how many films fit once it alone is taken away. */
export interface BlockingLimit {
  part: RequestPart;
  /** At most `COUNT_LIMIT`; absent when the count took too long or failed. */
  films?: number;
}

/** What `count` resolves to, or undefined when it takes over `COUNT_MS` or fails. */
async function inTime(count: Promise<number>): Promise<number | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), COUNT_MS);
  });
  try {
    return await Promise.race([count.catch(() => undefined), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** For each limit, the films that pass every filter of the request but that limit's. Nothing is ranked. */
export async function countWithout(source: CandidateSource, input: RecommendInput, limits: readonly RequestPart[], applied: readonly AppliedWord[] = []): Promise<BlockingLimit[]> {
  const [seed] = input.request.seed ? await source.films([input.request.seed.filmId]) : [];
  return Promise.all(
    limits.map(async (part): Promise<BlockingLimit> => {
      const filters = buildFilters({ ...input, request: withoutParts(input.request, [part], applied) }, seed);
      const films = await inTime(source.candidates({ vector: null, target: null, moodId: null, filters, limit: COUNT_LIMIT }).then((c) => c.length));
      return films == null ? { part } : { part, films };
    }),
  );
}
