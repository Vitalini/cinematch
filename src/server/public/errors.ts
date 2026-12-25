import { z } from 'zod';

/** Every error code of the public API: its status and when it comes. `retryAfter`: the answer has the `Retry-After` header. */
export const ERRORS = {
  invalid_json: { status: 400, when: 'The body is not valid JSON.' },
  invalid_request: { status: 400, when: 'A field or a parameter does not fit; `issues` names it. An unknown name counts too.' },
  forbidden: { status: 403, when: 'The `PUBLIC_API` setting of the server does not allow this caller.' },
  unknown_film: { status: 404, when: 'No such film, or not for this age band. The answer does not say which.' },
  request_timeout: { status: 408, when: 'The body did not arrive within 5 seconds.' },
  body_too_large: { status: 413, when: 'The body is larger than 16 KB.' },
  unsupported_media_type: { status: 415, when: 'The body is not sent as `application/json`.' },
  rate_limited: { status: 429, when: 'Too many calls of this caller in the last minute.', retryAfter: true },
  server_error: { status: 500, when: 'The server failed. The message is always the same.' },
  busy: { status: 503, when: 'Too much work at once, or too many calls of all callers together.', retryAfter: true },
  maintenance: { status: 503, when: 'The database is being restored.', retryAfter: true },
  model_unavailable: { status: 503, when: 'Typed text needs the language model, and it did not load. A mood works without it.' },
} as const satisfies Record<string, { status: number; when: string; retryAfter?: true }>;

export type PublicErrorCode = keyof typeof ERRORS;

/** The body of every error answer. */
export const errorResponse = z.looseObject({
  error: z
    .looseObject({
      code: z.enum(Object.keys(ERRORS) as PublicErrorCode[]).describe('For the program.'),
      message: z.string().describe('For a person. The words may change.'),
      issues: z
        .array(z.looseObject({ path: z.string().describe('The field, such as `taste.loved.0`.'), message: z.string().describe('What does not fit.') }))
        .optional()
        .describe('Only with `invalid_request`.'),
    })
    .describe('What went wrong.'),
});
