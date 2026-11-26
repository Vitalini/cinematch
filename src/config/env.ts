import { z } from 'zod';

const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(emptyToUndefined, schema.optional());

export const envSchema = z.object({
  DATABASE_URL: optional(z.string().regex(/^(pglite:|postgres(ql)?:\/\/|memory:)/, 'expected pglite:<dir>, memory: or postgres://')),
  VECTOR_BACKEND: optional(z.enum(['pgvector', 'memory'])),
  COOKIE_SECRET: optional(z.string().min(32)),
  TMDB_API_TOKEN: optional(z.string()),
  ANTHROPIC_API_KEY: optional(z.string()),
  LLM_ENABLED: optional(z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1')),
  LLM_DAILY_CALL_CAP: optional(z.coerce.number().int().nonnegative()),
  LLM_MODEL: optional(z.string().min(1)),
  TAG_COST_CAP_USD: optional(z.coerce.number().nonnegative()),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  return envSchema.parse(source);
}
