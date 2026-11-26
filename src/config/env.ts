import { z } from 'zod';

const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(emptyToUndefined, schema.optional());

export const envSchema = z.object({
  DATABASE_URL: optional(z.string().regex(/^(pglite:|postgres(ql)?:\/\/|memory:)/, 'expected pglite:<dir>, memory: or postgres://')),
  VECTOR_BACKEND: optional(z.enum(['pgvector', 'memory'])),
  COOKIE_SECRET: optional(z.string().min(32)),
  TMDB_API_TOKEN: optional(z.string()),
  ANTHROPIC_API_KEY: optional(z.string()),
  LLM_ENABLED: z.preprocess(
    (v) => (typeof v === 'string' ? emptyToUndefined(v.trim().toLowerCase()) : v),
    z.enum(['true', 'false', '1', '0', 'yes', 'no']).transform((v) => v === 'true' || v === '1' || v === 'yes').optional(),
  ),
  LLM_DAILY_CALL_CAP: optional(z.coerce.number().int().nonnegative()),
  LLM_MODEL: optional(z.string().min(1)),
  TAG_COST_CAP_USD: optional(z.coerce.number().nonnegative()),
  /** Turns on token mode for the admin; checked by `adminToken`, so a short value never stops the server. */
  ADMIN_TOKEN: optional(z.string()),
  BACKUP_DIR: optional(z.string()),
  /** A recorded-responses file that answers every outbound request (tests and e2e only). */
  CINEMATCH_HTTP_FIXTURES: optional(z.string()),
  ADMIN_TEST_JOBS: optional(z.enum(['1', '0', 'true', 'false']).transform((v) => v === '1' || v === 'true')),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  return envSchema.parse(source);
}

export const ADMIN_TOKEN_MIN = 24;

/**
 * The admin token, or null when unset. A value shorter than 24 characters is refused with
 * `tooShort`: the caller logs a warning and the admin stays off on non-local requests.
 */
export function adminToken(env: Pick<Env, 'ADMIN_TOKEN'>): { token: string | null; tooShort: boolean } {
  const value = env.ADMIN_TOKEN?.trim();
  if (!value) return { token: null, tooShort: false };
  return value.length < ADMIN_TOKEN_MIN ? { token: null, tooShort: true } : { token: value, tooShort: false };
}
