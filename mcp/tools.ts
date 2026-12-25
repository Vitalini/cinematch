import type { z } from 'zod';
import { factsRequest, factsResponse, freshRequest, freshResponse, recommendRequest, recommendResponse, searchRequest, searchResponse, similarRequest, similarResponse } from '../src/server/public/schemas.ts';
import type { ApiCall } from './api-client.ts';

export interface Tool extends Pick<ApiCall, 'method' | 'path'> {
  name: string;
  title: string;
  /** For the model: when to use the tool, and what to do with its answer. */
  description: string;
  input: z.ZodObject;
  output: z.ZodObject;
}

/** Each tool sends its input to one operation of the public API and gives the answer back. */
export const TOOLS: readonly Tool[] = [
  {
    name: 'recommend',
    title: 'Recommend films',
    description:
      'Pick films for a mood or a typed wish. Use it when the person wants something to watch. Give `mood` or `text`. Add film ids the person loved or disliked in `taste` for better picks; get ids from `search_films`. Send the same `ageBand` on every call. Each pick has a `reason` you can show as it is. Without `ageBand`, picks are limited to films suitable for `16_17`; send `adult` only when the person is an adult.',
    method: 'POST',
    path: '/recommend',
    input: recommendRequest,
    output: recommendResponse,
  },
  {
    name: 'search_films',
    title: 'Search films by title',
    description:
      'Find films by title, also with a spelling mistake. Returns ids that the other tools take. It does not search by mood or topic; use `recommend` for that. Without `ageBand`, films not suitable for `16_17` are left out.',
    method: 'GET',
    path: '/films/search',
    input: searchRequest,
    output: searchResponse,
  },
  {
    name: 'similar_films',
    title: 'Find similar films',
    description:
      'Pick films like one film. `film` is an id or a title. Check `seed` in the answer: it is the film that was used. When it is the wrong one, call again with an id from `alternatives`. `ageBand` works as in `recommend`.',
    method: 'POST',
    path: '/similar',
    input: similarRequest,
    output: similarResponse,
  },
  {
    name: 'film_facts',
    title: 'Facts about a film',
    description:
      'Facts about one film by id: release, runtime, genres, directors, cast, moods, minimum age and a short excerpt. When you show the excerpt, show its credit, link, licence link and changes. `ageBand` works as in `recommend`.',
    method: 'GET',
    path: '/films/{id}',
    input: factsRequest,
    output: factsResponse,
  },
  {
    name: 'fresh_films',
    title: 'Pick new films',
    description:
      'Pick films released in the last two years, optionally for a mood. Use it when the person asks for something new. `cinemaRelease: true` picks only among cinema releases of the last 56 days; never say that a film is in cinemas now, because the answer does not know. An empty list means that no new film in the catalogue passed the age band and the other fields; without `ageBand` a new film without age data is left out. `ageBand` works as in `recommend`.',
    method: 'POST',
    path: '/fresh',
    input: freshRequest,
    output: freshResponse,
  },
];
