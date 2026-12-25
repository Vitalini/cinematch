import { z } from 'zod';

const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(emptyToUndefined, schema.optional());
const flag = () => optional(z.enum(['1', '0', 'true', 'false']).transform((v) => v === '1' || v === 'true'));

export const envSchema = z
  .object({
    DATABASE_URL: optional(z.string().regex(/^(pglite:|postgres(ql)?:\/\/|memory:)/, 'expected pglite:<dir>, memory: or postgres://')),
    VECTOR_BACKEND: optional(z.enum(['pgvector', 'memory'])),
    COOKIE_SECRET: optional(z.string().min(32)),
    TMDB_API_TOKEN: optional(z.string()),
    /** `off` hides everything from TMDB while the token stays set (default `on`). */
    TMDB_DISPLAY: optional(z.enum(['on', 'off'])),
    /** `off` hides the film images and stops their downloads, while the rating stays (default `on`). */
    FILM_IMAGES: optional(z.enum(['on', 'off'])),
    ANTHROPIC_API_KEY: optional(z.string()),
    LLM_ENABLED: z.preprocess(
      (v) => (typeof v === 'string' ? emptyToUndefined(v.trim().toLowerCase()) : v),
      z.enum(['true', 'false', '1', '0', 'yes', 'no']).transform((v) => v === 'true' || v === '1' || v === 'yes').optional(),
    ),
    LLM_DAILY_CALL_CAP: optional(z.coerce.number().int().nonnegative()),
    LLM_MODEL: optional(z.string().min(1)),
    TAG_COST_CAP_USD: optional(z.coerce.number().nonnegative()),
    /** Turns on token mode for the admin; checked by `adminAccess`, so a short value never stops the server. */
    ADMIN_TOKEN: optional(z.string()),
    /** 1 or true: local mode without a token also on a production server (`next start`). */
    ADMIN_LOCAL: flag(),
    BACKUP_DIR: optional(z.string()),
    /** A recorded-responses file that answers every outbound request (tests and e2e only). */
    CINEMATCH_HTTP_FIXTURES: optional(z.string()),
    /** The folder of cached network answers (default `data/cache`); unused while recorded answers are on. */
    CINEMATCH_CACHE_ROOT: optional(z.string()),
    ADMIN_TEST_JOBS: flag(),
    /** The request date in place of the server date (tests and e2e only). */
    CINEMATCH_TODAY: optional(z.iso.date()),
    /** Who may call `/api/public/v1/` (default `local`: this machine). */
    PUBLIC_API: optional(z.enum(['off', 'local', 'open'])),
    /** Public calls of one address (default 60) and of all addresses (default 600) in a minute. */
    PUBLIC_API_RATE_PER_MIN: optional(z.coerce.number().int().min(1).max(10_000)),
    PUBLIC_API_TOTAL_PER_MIN: optional(z.coerce.number().int().min(1).max(100_000)),
    /** 1: a proxy on this machine writes the last `X-Forwarded-For` entry. 0: no proxy. `open` needs one of them. */
    PUBLIC_API_TRUST_PROXY: optional(z.enum(['0', '1']).transform((v) => v === '1')),
  })
  .refine((env) => env.PUBLIC_API !== 'open' || env.PUBLIC_API_TRUST_PROXY !== undefined, {
    path: ['PUBLIC_API_TRUST_PROXY'],
    message: 'PUBLIC_API=open needs PUBLIC_API_TRUST_PROXY: 1 behind your own proxy on this machine, 0 with no proxy',
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  return envSchema.parse(source);
}

export const ADMIN_TOKEN_MIN = 24;

/**
 * How the admin opens. A token of 24 or more characters turns on token mode. A shorter token, also
 * one of spaces only, turns the admin off for every request (`tooShort`: the caller logs a warning),
 * never back to local mode. With no token, local mode is on in development; a production server
 * needs ADMIN_LOCAL for it, because a reverse proxy on the same machine can make the requests it
 * forwards look local.
 */
export function adminAccess(env: Pick<Env, 'ADMIN_TOKEN' | 'ADMIN_LOCAL'>, nodeEnv: string | undefined = process.env.NODE_ENV): { token: string | null; local: boolean; tooShort: boolean } {
  // Only an empty value means unset (loadEnv maps it to undefined); spaces alone are a short token.
  const value = env.ADMIN_TOKEN?.trim();
  if (value !== undefined) return value.length < ADMIN_TOKEN_MIN ? { token: null, local: false, tooShort: true } : { token: value, local: false, tooShort: false };
  return { token: null, local: nodeEnv !== 'production' || env.ADMIN_LOCAL === true, tooShort: false };
}
