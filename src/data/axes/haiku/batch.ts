/**
 * The optional Haiku tagger: tags films through the Message Batches API and stores the result
 * as `film_mood` rows with method "haiku". Off unless LLM_ENABLED=true and a key are set.
 *
 *   LLM_ENABLED=true ANTHROPIC_API_KEY=... npm run tag:haiku [-- --limit 300]
 */
import Anthropic from '@anthropic-ai/sdk';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../../../cli.ts';
import { loadEnv } from '../../../config/env.ts';
import { openDb, urlFromArgs, type Db } from '../../../db/client.ts';
import { filmMood } from '../../../db/schema.ts';
import { excludedSet } from '../../../db/upsert.ts';
import { DEFAULT_MODEL, llmOffReason } from '../../../llm/client.ts';
import { derive } from '../../derive.ts';
import { realSleep } from '../../http-cache.ts';
import { readStep, writeStep } from '../../setup-state.ts';
import { filmPrompt, METHOD_VERSION, TAG_SYSTEM, TAG_TOOL, tagInputSchema, type TagFilm, type TagInput } from './prompt.ts';

export const STEP = 'axes:haiku';
export const CHUNK_SIZE = 5000;
export const DEFAULT_COST_CAP_USD = 10;
const MAX_TOKENS = 1024;

/** Batch API prices for Claude Haiku 5.5, US dollars per million tokens (50% of the standard rate). */
export const BATCH_PRICE = { input: 0.05, output: 0.25, cacheRead: 0.005, cacheWrite: 0.0625 };
/** Token estimates for the projection: the system prompt with the tool, and one answer. */
export const EST = { overheadTokens: 1800 + 406, outputTokens: 350 };

export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

/** Projected cost of tagging `films` once, from the token estimates. */
export function projectCostUsd(films: readonly TagFilm[]): number {
  const input = films.reduce((s, f) => s + EST.overheadTokens + estimateTokens(filmPrompt(f)), 0);
  return (input * BATCH_PRICE.input + films.length * EST.outputTokens * BATCH_PRICE.output) / 1e6;
}

/** Cost of one answered request from its reported usage. */
export function usageCostUsd(u: Pick<Anthropic.Usage, 'input_tokens' | 'output_tokens' | 'cache_read_input_tokens' | 'cache_creation_input_tokens'>): number {
  return (
    (u.input_tokens * BATCH_PRICE.input +
      (u.cache_read_input_tokens ?? 0) * BATCH_PRICE.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * BATCH_PRICE.cacheWrite +
      u.output_tokens * BATCH_PRICE.output) /
    1e6
  );
}

/** Progress kept in `setup_step`, so a stopped run resumes its open batch instead of paying twice. */
export interface TagCursor {
  pending: { batchId: string; filmIds: string[]; attempt: 1 | 2 } | null;
  failed: string[];
  spentUsd: number;
}

export interface TagOptions {
  model?: string;
  costCapUsd?: number;
  chunkSize?: number;
  limit?: number;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

export interface TagResult {
  tagged: number;
  failed: number;
  batches: number;
  spentUsd: number;
}

export class CostCapError extends Error {}

/** Embedded films with text that have no Haiku tags for their current text. */
async function filmsToTag(db: Db, limit: number | undefined): Promise<TagFilm[]> {
  const res = await db.execute<{ id: string; title: string; year: number | null; runtime_min: number | null; genre_buckets: string[]; mpa_rating: string | null; text_en: string; text_hash: string }>(sql`
    select f.id, f.title, f.year, f.runtime_min, f.genre_buckets, f.mpa_rating, t.text_en, t.text_hash
    from film f join film_text t on t.film_id = f.id join film_embedding e on e.film_id = f.id
    left join film_mood m on m.film_id = f.id
    where not (m.method is not distinct from 'haiku' and m.text_hash is not distinct from t.text_hash)
    order by f.pop_pct desc nulls last, f.sitelinks desc, substring(f.id from 2)::bigint
    limit ${limit ?? 1_000_000}`);
  return res.rows.map((r) => ({ id: r.id, title: r.title, year: r.year, runtimeMin: r.runtime_min, genres: r.genre_buckets, mpaRating: r.mpa_rating, text: r.text_en, textHash: r.text_hash }));
}

const requestParams = (f: TagFilm, model: string): Anthropic.MessageCreateParamsNonStreaming => ({
  model,
  max_tokens: MAX_TOKENS,
  system: TAG_SYSTEM,
  messages: [{ role: 'user', content: filmPrompt(f) }],
  tools: [TAG_TOOL],
  tool_choice: { type: 'tool', name: TAG_TOOL.name },
  output_config: { effort: 'low' },
});

/** The valid tags of an ended batch by film id, and the cost it reported. */
async function readResults(client: Anthropic, batchId: string): Promise<{ tags: Map<string, TagInput>; costUsd: number }> {
  const tags = new Map<string, TagInput>();
  let costUsd = 0;
  for await (const r of await client.messages.batches.results(batchId)) {
    if (r.result.type !== 'succeeded') continue;
    const message = r.result.message;
    costUsd += usageCostUsd(message.usage);
    const block = message.content.find((b) => b.type === 'tool_use' && b.name === TAG_TOOL.name);
    const parsed = tagInputSchema.safeParse(block?.type === 'tool_use' ? block.input : undefined);
    if (message.stop_reason === 'tool_use' && parsed.success) tags.set(r.custom_id, parsed.data);
  }
  return { tags, costUsd };
}

async function storeTags(db: Db, films: ReadonlyMap<string, TagFilm>, tags: ReadonlyMap<string, TagInput>): Promise<void> {
  const values = [...tags].map(([filmId, t]) => ({
    filmId,
    tone: t.tone,
    pace: t.pace,
    intensity: t.intensity,
    complexity: t.complexity,
    moods: [...t.moods].sort((a, b) => b.fit - a.fit || a.id.localeCompare(b.id)).map((m) => ({ id: m.id, fit: Math.round(m.fit * 100) / 100 })),
    familyOk: t.family_ok,
    method: 'haiku' as const,
    methodVersion: METHOD_VERSION,
    textHash: films.get(filmId)?.textHash ?? null,
    taggedAt: new Date(),
  }));
  for (let i = 0; i < values.length; i += 1000) {
    await db
      .insert(filmMood)
      .values(values.slice(i, i + 1000))
      // The tag-file columns are cleared: a `tags` row overwritten here stops counting as tagged.
      .onConflictDoUpdate({ target: filmMood.filmId, set: excludedSet(filmMood, ['tone', 'pace', 'intensity', 'complexity', 'moods', 'familyOk', 'family', 'tagMinAge', 'known', 'method', 'methodVersion', 'textHash', 'taggedAt']) });
  }
}

/**
 * Tags films in batches of `chunkSize`. Before each submission the projected cost, added to what
 * the run has spent, must stay inside the cap. A film whose answer is missing or invalid goes into
 * one retry batch; when that fails too it is marked failed and keeps its zero-shot tags. At the
 * end the derive step recomputes the mood centroids and fits from the new tags.
 */
export async function tagWithHaiku(db: Db, client: Anthropic, opts: TagOptions = {}): Promise<TagResult> {
  const model = opts.model ?? DEFAULT_MODEL;
  const cap = opts.costCapUsd ?? DEFAULT_COST_CAP_USD;
  const sleep = opts.sleep ?? realSleep;
  const pollMs = opts.pollMs ?? 60_000;
  const log = opts.log ?? (() => {});
  const cursor: TagCursor = { pending: null, failed: [], spentUsd: 0, ...((await readStep(db, STEP))?.cursor as Partial<TagCursor> | undefined) };
  const result: TagResult = { tagged: 0, failed: 0, batches: 0, spentUsd: cursor.spentUsd };
  const save = (status: 'running' | 'done') =>
    writeStep(db, STEP, status, { cursor, counts: { tagged: result.tagged, failed: cursor.failed.length, spent_usd: Math.round(cursor.spentUsd * 100) / 100 } });

  let byId = new Map<string, TagFilm>();

  async function submit(films: TagFilm[], attempt: 1 | 2): Promise<void> {
    const projected = projectCostUsd(films);
    if (cursor.spentUsd + projected > cap) {
      throw new CostCapError(`projected cost $${(cursor.spentUsd + projected).toFixed(2)} passes the cap of $${cap.toFixed(2)} (TAG_COST_CAP_USD); nothing submitted`);
    }
    const batch = await client.messages.batches.create({ requests: films.map((f) => ({ custom_id: f.id, params: requestParams(f, model) })) });
    cursor.pending = { batchId: batch.id, filmIds: films.map((f) => f.id), attempt };
    result.batches++;
    await save('running');
    log(`tag:haiku: batch ${batch.id} with ${films.length} films (attempt ${attempt}, projected $${projected.toFixed(2)})`);
  }

  /** Waits for the open batch, stores its tags and returns the films to retry. */
  async function settle(): Promise<TagFilm[]> {
    const { batchId, filmIds, attempt } = cursor.pending!;
    while ((await client.messages.batches.retrieve(batchId)).processing_status !== 'ended') await sleep(pollMs);
    const { tags, costUsd } = await readResults(client, batchId);
    cursor.spentUsd += costUsd;
    result.spentUsd = cursor.spentUsd;
    await storeTags(db, byId, tags);
    result.tagged += tags.size;
    const missing = filmIds.filter((id) => !tags.has(id));
    cursor.pending = null;
    if (attempt === 2) cursor.failed.push(...missing);
    await save('running');
    log(`tag:haiku: ${tags.size} tagged, ${missing.length} without a valid answer, $${cursor.spentUsd.toFixed(2)} spent`);
    return attempt === 1 ? missing.flatMap((id) => byId.get(id) ?? []) : [];
  }

  /** Submits the films that had no valid answer on the first attempt, once. */
  async function retryOnce(films: TagFilm[]): Promise<void> {
    if (films.length === 0) return;
    await submit(films, 2);
    await settle();
  }

  if (cursor.pending) {
    log(`tag:haiku: resuming batch ${cursor.pending.batchId}`);
    byId = new Map((await filmsToTag(db, undefined)).map((f) => [f.id, f]));
    await retryOnce(await settle());
  }
  const failed = new Set(cursor.failed);
  const fresh = (await filmsToTag(db, opts.limit)).filter((f) => !failed.has(f.id));
  byId = new Map(fresh.map((f) => [f.id, f]));
  const chunkSize = opts.chunkSize ?? CHUNK_SIZE;
  for (let i = 0; i < fresh.length; i += chunkSize) {
    await submit(fresh.slice(i, i + chunkSize), 1);
    await retryOnce(await settle());
  }

  result.failed = cursor.failed.length;
  await save('done');
  if (result.tagged > 0) await derive(db, { log });
  return result;
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const env = loadEnv();
    const off = llmOffReason(env);
    if (off) {
      console.log(`SKIP: ${off}`);
      return;
    }
    const { values } = parseArgs({ options: { dir: { type: 'string' }, limit: { type: 'string' } } });
    const { db, close } = await openDb(urlFromArgs(process.argv));
    try {
      const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
      const r = await tagWithHaiku(db, client, {
        model: env.LLM_MODEL,
        costCapUsd: env.TAG_COST_CAP_USD,
        limit: values.limit ? Number(values.limit) : undefined,
        log: console.log,
      });
      console.log(`tag:haiku: ${r.tagged} films tagged, ${r.failed} failed, ${r.batches} batches, $${r.spentUsd.toFixed(2)} spent`);
    } finally {
      await close();
    }
  });
}
