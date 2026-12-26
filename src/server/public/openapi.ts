import { z } from 'zod';
import { capitalised } from '../../i18n/index.ts';
import { errorResponse, ERRORS, type PublicErrorCode } from './errors.ts';
import { facts } from './facts.ts';
import { fresh } from './fresh.ts';
import { recommend } from './recommend.ts';
import { json } from './respond.ts';
import type { Method, Operation } from './route.ts';
import { factsResponse, film, filmFacts, freshResponse, pick, recommendResponse, searchResponse, similarResponse } from './schemas.ts';
import { search } from './search.ts';
import { similar } from './similar.ts';

/** One row of the public API: the operation its route file serves, and what the description says about it. */
interface Row {
  /** Holds the name and the request schema. */
  op: Operation<z.ZodType>;
  method: Method;
  /** Under `/api/public/v1`. */
  path: string;
  summary: string;
  response: z.ZodType;
  errors: PublicErrorCode[];
  /** Requests that find something, also in the small fixture catalogue: the body of a POST, the parameters of a GET. */
  examples: Record<string, Record<string, unknown>>;
}

const GET_ERRORS: PublicErrorCode[] = ['invalid_request', 'forbidden', 'rate_limited', 'server_error', 'busy', 'maintenance'];
const POST_ERRORS: PublicErrorCode[] = [...GET_ERRORS, 'invalid_json', 'request_timeout', 'body_too_large', 'unsupported_media_type'];

let description: ReturnType<typeof openApiDocument> | undefined;
const describeRequest = z.object({}).strict();
/** `GET /api/public/v1/openapi.json`: the description of this API. */
export const openapi: Operation<typeof describeRequest> = {
  name: 'openapi',
  slot: 'lookup',
  request: describeRequest,
  answer: async () => json((description ??= openApiDocument())),
};

/** Every operation of the public API. The description and the contract test read this table. */
export const OPERATIONS: Row[] = [
  {
    op: recommend,
    method: 'POST',
    path: '/recommend',
    summary: 'Picks for a mood or for a wish in plain English',
    response: recommendResponse,
    errors: [...POST_ERRORS, 'model_unavailable'],
    examples: {
      mood: { mood: 'cozy', maxRuntimeMin: 120 },
      wishWithTaste: { text: 'a funny film under two hours', ageBand: 'adult', taste: { loved: ['Q484048'], seen: ['Q25043'] }, k: 3 },
    },
  },
  {
    op: similar,
    method: 'POST',
    path: '/similar',
    summary: 'Picks like one film',
    response: similarResponse,
    errors: [...POST_ERRORS, 'unknown_film'],
    examples: { lighter: { film: 'Arrival', modifiers: ['lighter'] } },
  },
  {
    op: search,
    method: 'GET',
    path: '/films/search',
    summary: 'Films by title. There is no next page',
    response: searchResponse,
    errors: GET_ERRORS,
    examples: { title: { q: 'arrival', limit: 5 } },
  },
  {
    op: facts,
    method: 'GET',
    path: '/films/{id}',
    summary: 'The facts of one film',
    response: factsResponse,
    errors: [...GET_ERRORS, 'unknown_film'],
    examples: { film: { id: 'Q20382729' } },
  },
  {
    op: fresh,
    method: 'POST',
    path: '/fresh',
    summary: 'Picks among the films of the last two years',
    response: freshResponse,
    errors: POST_ERRORS,
    // The fixture films are old, but its release list is from the day of its build.
    examples: { cinema: { cinemaRelease: true } },
  },
  {
    op: openapi,
    method: 'GET',
    path: '/openapi.json',
    summary: 'This description',
    response: z.looseObject({}),
    errors: GET_ERRORS,
    examples: { all: {} },
  },
];

type Json = Record<string, unknown>;

/** The limits zod writes for an integer without limits, and the pattern that repeats `format: date`. */
function quiet({ jsonSchema: s }: { jsonSchema: Json }) {
  if (s.minimum === Number.MIN_SAFE_INTEGER) delete s.minimum;
  if (s.maximum === Number.MAX_SAFE_INTEGER) delete s.maximum;
  if (s.format === 'date') delete s.pattern;
}

/** JSON Schemas by name; one that contains another refers to it. */
function schemasOf(named: Record<string, z.ZodType>, io: 'input' | 'output'): Record<string, Json> {
  const registry = z.registry<{ id: string }>();
  for (const [id, schema] of Object.entries(named)) registry.add(schema, { id });
  const { schemas } = z.toJSONSchema(registry, { io, uri: ref, override: quiet });
  return Object.fromEntries(Object.entries(schemas).map(([id, { $schema: _, $id: __, ...schema }]) => [id, schema]));
}

const ref = (id: string) => `#/components/schemas/${id}`;
const content = (schema: Json, more: Json = {}) => ({ 'application/json': { schema, ...more } });
/** `similar` becomes `SimilarAnswer`. */
const named = (op: Row['op'], kind: 'Request' | 'Answer') => `${capitalised(op.name)}${kind}`;

function errorsOf(codes: PublicErrorCode[]): Json {
  const statuses = new Set(codes.map((code) => ERRORS[code].status));
  return Object.fromEntries(
    [...statuses].map((status) => {
      const same = codes.filter((code) => ERRORS[code].status === status);
      return [
        status,
        {
          description: same.map((code) => `\`${code}\`: ${ERRORS[code].when}`).join(' '),
          ...(same.some((code) => 'retryAfter' in ERRORS[code]) && { headers: { 'Retry-After': { description: 'Seconds to wait.', schema: { type: 'integer' } } } }),
          content: content({ $ref: ref('Error'), properties: { error: { properties: { code: { enum: same } } } } }),
        },
      ];
    }),
  );
}

function parametersOf({ op, path, examples }: Row): Json[] {
  const { properties = {}, required = [] } = z.toJSONSchema(op.request, { io: 'input', override: quiet });
  const [example = {}] = Object.values(examples);
  return Object.entries(properties).map(([name, property]) => {
    const { description, ...schema } = property as Json;
    return {
      name,
      in: path.includes(`{${name}}`) ? 'path' : 'query',
      required: required.includes(name),
      description,
      schema,
      ...(name in example && { example: example[name] }),
    };
  });
}

function operationOf(row: Row): Json {
  const { op, method, summary, errors, examples } = row;
  return {
    operationId: op.name,
    summary,
    ...(method === 'POST'
      ? { requestBody: { required: true, content: content({ $ref: ref(named(op, 'Request')) }, { examples: Object.fromEntries(Object.entries(examples).map(([name, value]) => [name, { value }])) }) } }
      : { parameters: parametersOf(row) }),
    responses: { 200: { description: 'The answer.', content: content({ $ref: ref(named(op, 'Answer')) }) }, ...errorsOf(errors) },
  };
}

const INFO = `Film picks for a mood, a wish or a film. A call needs no key, and the server saves no taste and no request history. For the rate limit it keeps caller addresses and call times in memory. It counts the last 60 seconds; older entries stay until the next permitted call.

Facts are from Wikidata (CC0 1.0). Moods, axes, estimated ages and reasons are from CineMatch (CC0 1.0). Only \`film.excerpt\` is under another licence: CC BY-SA 4.0, with its credit in the answer.

Version 1 only grows. An answer may get new fields and an enum new values, so ignore what you do not know. An unknown field in a request is an error.`;

/** The OpenAPI description, made from the schemas the routes check with. */
export function openApiDocument() {
  const posts = OPERATIONS.filter((row) => row.method === 'POST');
  return {
    openapi: '3.1.1',
    info: { title: 'CineMatch public API', version: '1', description: INFO },
    servers: [{ url: '/api/public/v1' }],
    paths: Object.fromEntries(OPERATIONS.map((row) => [row.path, { [row.method.toLowerCase()]: operationOf(row) }])),
    components: {
      schemas: {
        ...schemasOf(Object.fromEntries(posts.map(({ op }) => [named(op, 'Request'), op.request])), 'input'),
        ...schemasOf({ Film: film, Pick: pick, FilmFacts: filmFacts, ...Object.fromEntries(OPERATIONS.map(({ op, response }) => [named(op, 'Answer'), response])), Error: errorResponse }, 'output'),
      },
    },
  };
}

/** The text of `docs/openapi/public-v1.json`. */
export const openApiText = () => `${JSON.stringify(openApiDocument(), null, 2)}\n`;
