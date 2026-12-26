/**
 * Runs the engine on the local catalog and prints the picks with their reason facts.
 *
 *   npm run recommend -- --mood cozy --max-runtime 100 --company couple
 *   npm run recommend -- --text "dark thriller under 2 hours"
 *   npm run recommend -- --mood tense --love "Arrival" --love "Interstellar" --seen "Inception:9" --hide "Memento"
 *   npm run recommend -- --mood cozy --born 2016 --ref-year 2026
 *
 * Profile flags build an in-memory profile; nothing is written to the database. The request is read
 * and answered as in the app, so the same request gives the same picks.
 */
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../src/cli.ts';
import { loadEnv } from '../src/config/env.ts';
import { getEmbedder } from '../src/data/embed/model.ts';
import { openDb } from '../src/db/client.ts';
import { COMPANIES } from '../src/engine/about.ts';
import { MODIFIERS } from '../src/engine/modifiers.ts';
import { MOOD_IDS } from '../src/engine/moods.ts';
import { DEFAULT_K, inputHash, recommend } from '../src/engine/recommend.ts';
import type { CandidateSource, RecommendItem, ReasonFact, RecommendInput, RecommendProfile } from '../src/engine/types.ts';
import { buildProfile, type Reaction } from '../src/server/build-profile.ts';
import { createCandidateSource, textArray, type VectorBackend } from '../src/server/candidates.ts';
import { filmVectors, viewerOf } from '../src/server/profile.ts';
import type { CoreBody } from '../src/server/recommend-core.ts';
import { answerRequest } from '../src/server/recommend-service.ts';
import { requestDay } from '../src/server/request-day.ts';
import { createRuntime, type Runtime } from '../src/server/runtime.ts';
import { textNames } from '../src/server/text-names.ts';

const readArgs = (argv: string[]) => parseArgs({
  args: argv,
  options: {
    mood: { type: 'string' },
    text: { type: 'string' },
    'max-runtime': { type: 'string' },
    company: { type: 'string' },
    like: { type: 'string' },
    modifier: { type: 'string', multiple: true, default: [] },
    love: { type: 'string', multiple: true, default: [] },
    seen: { type: 'string', multiple: true, default: [] },
    hide: { type: 'string', multiple: true, default: [] },
    dislike: { type: 'string', multiple: true, default: [] },
    born: { type: 'string' },
    'ref-year': { type: 'string' },
    k: { type: 'string' },
    runs: { type: 'string', default: '20' },
    backend: { type: 'string' },
    dir: { type: 'string' },
  },
}).values;
type Args = ReturnType<typeof readArgs>;

function oneOf<T extends string>(value: string | undefined, allowed: readonly T[], flag: string): T | undefined {
  if (value === undefined) return undefined;
  if (!allowed.includes(value as T)) throw new Error(`--${flag} must be one of: ${allowed.join(', ')}`);
  return value as T;
}

/** A year flag: an integer from 1900 to 2100, as the profile column allows. A typo must not drop the age rule silently. */
function yearOf(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1900 || n > 2100) throw new Error(`--${flag} must be a year from 1900 to 2100`);
  return n;
}

const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(xs.length * 0.95) - 1)]!;

type FilmInfo = { title: string; year: number | null; runtime_min: number | null; pop_pct: number | null };

function describeFact(f: ReasonFact, title: (id: string) => string): string {
  switch (f.kind) {
    case 'similar_to_liked':
      return `close to ${f.filmIds.map(title).join(' and ')} (liked)`;
    case 'similar_to_seed':
      return `like ${title(f.filmId)}`;
    case 'mood_match':
      return `fits ${f.moodId}: tone ${f.axes.tone}, pace ${f.axes.pace}, intensity ${f.axes.intensity}, complexity ${f.axes.complexity}`;
    case 'matches_request':
      return f.axes ? `matches the request: tone ${f.axes.tone}, pace ${f.axes.pace}, intensity ${f.axes.intensity}, complexity ${f.axes.complexity}` : `matches the request (cos ${f.similarity})`;
    case 'acclaim':
      return `acclaim: ${f.criticScore != null ? `critics ${Math.round(f.criticScore * 100)}%, ` : ''}${f.awardWins} award wins`;
    case 'runtime_fit':
      return `${f.minutes} min within ${f.limit}`;
    case 'hidden_gem':
      return `lesser-known (pop pct ${f.popPct})`;
    case 'era_fit':
      return 'brought in by the era prior';
    case 'loved_genre':
      return `brought in by the loved genre ${f.genre}`;
    case 'liked_era':
      return `brought in by the liked era ${f.era}`;
    case 'with_kids':
      return 'brought in by watching with kids';
    case 'close_mood':
      return `kids fill: fits the close mood ${f.moodId}`;
  }
}

/** Wraps a source and records the time of each retrieval. */
function timed(source: CandidateSource, times: number[]): CandidateSource {
  return {
    ...source,
    async candidates(q) {
      const t0 = performance.now();
      const out = await source.candidates(q);
      times.push(performance.now() - t0);
      return out;
    },
  };
}

/** The id of a film named on the command line, by its QID or its title. */
async function filmId(rt: Runtime, title: string): Promise<string> {
  if (/^Q\d+$/.test(title)) return title;
  const hit = textNames(await rt.searchIndex()).title(title);
  if (hit?.kind !== 'film') throw new Error(`No film matches "${title}"`);
  return hit.id;
}

/** The request of the flags, in the words of the app's form. */
async function bodyOf(rt: Runtime, args: Args): Promise<CoreBody> {
  return {
    text: args.text,
    moodId: oneOf(args.mood, MOOD_IDS, 'mood'),
    maxRuntimeMin: args['max-runtime'] ? Number(args['max-runtime']) : undefined,
    company: oneOf(args.company, COMPANIES, 'company'),
    ...(args.like && { seed: { filmId: await filmId(rt, args.like), modifiers: args.modifier.map((m) => oneOf(m, MODIFIERS, 'modifier')!) } }),
    k: args.k ? Number(args.k) : DEFAULT_K,
  };
}

/** The in-memory profile of the flags. */
async function profileOf(rt: Runtime, args: Args): Promise<RecommendProfile> {
  const reactions: Reaction[] = [];
  for (const t of args.love) reactions.push({ filmId: await filmId(rt, t), kind: 'love' });
  for (const t of args.seen) {
    const [, title, rating] = t.match(/^(.*?)(?::(\d+))?$/)!;
    reactions.push({ filmId: await filmId(rt, title!), kind: 'seen', rating: rating ? Number(rating) : null });
  }
  for (const t of args.hide) reactions.push({ filmId: await filmId(rt, t), kind: 'hide' });
  for (const t of args.dislike) reactions.push({ filmId: await filmId(rt, t), kind: 'dislike' });
  const profile = buildProfile(reactions, await filmVectors(rt.db, reactions.map((r) => r.filmId)));
  const born = yearOf(args.born, 'born');
  if (born != null) profile.viewer = viewerOf(born, yearOf(args['ref-year'], 'ref-year'));
  return profile;
}

/** Answers the request that the flags in `argv` describe. */
export async function answerFlags(rt: Runtime, argv: string[], today = requestDay()) {
  const args = readArgs(argv);
  const profile = await profileOf(rt, args);
  return { args, profile, today, answer: await answerRequest(rt, await bodyOf(rt, args), async () => profile, today) };
}

async function main(): Promise<void> {
  const env = loadEnv();
  const argv = process.argv.slice(2);
  const flags = readArgs(argv);
  const { db, close } = await openDb(flags.dir ? `pglite:${flags.dir}` : env.DATABASE_URL);
  try {
    const backend = (flags.backend ?? env.VECTOR_BACKEND ?? 'pgvector') as VectorBackend;
    const times: number[] = [];
    const source = timed(await createCandidateSource(db, backend), times);
    const rt = await createRuntime({ db, source, cookieSecret: '', loadEmbedder: getEmbedder });
    const { args, profile, today, answer } = await answerFlags(rt, argv);
    const { request, result, understood } = answer;

    const input: RecommendInput = { request, profile, catalogVersion: rt.catalogVersion, today };
    const runs = Math.max(1, Number(args.runs));
    const ranked = (items: readonly RecommendItem[]) => JSON.stringify(items.map((i) => [i.filmId, i.score]));
    const engineMs: number[] = [];
    let identical = true;
    // An empty page can stand for a text that names a series or nothing the app reads: no engine call is behind it.
    for (let i = 0; i < runs && result.items.length; i++) {
      const t0 = performance.now();
      identical &&= ranked((await recommend(input, { source })).items) === ranked(result.items);
      engineMs.push(performance.now() - t0);
    }

    const ids = [...new Set([...result.items.map((i) => i.filmId), ...result.items.flatMap((i) => i.reasons.flatMap((f) => (f.kind === 'similar_to_liked' ? f.filmIds : f.kind === 'similar_to_seed' ? [f.filmId] : [])))])];
    const info = new Map<string, FilmInfo>();
    if (ids.length) {
      const rows = await db.execute<FilmInfo & { id: string }>(sql`select id, title, year, runtime_min, pop_pct from film where id = any(${textArray(ids)})`);
      for (const r of rows.rows) info.set(r.id, r);
    }
    const title = (id: string) => info.get(id)?.title ?? id;

    const shown = { ...request, queryVector: request.queryVector ? `<${request.queryVector.length}-d>` : undefined };
    console.log(`request ${JSON.stringify(shown)}`);
    console.log(`understood ${JSON.stringify(understood)}`);
    console.log(`profile: ${profile.ratedCount} rated, ${profile.likedIds.size} liked, ${profile.excludeIds.size} excluded${profile.viewer ? `, born ${profile.viewer.birthYear} (read in ${profile.viewer.refYear})` : ''}`);
    result.items.forEach((item, n) => {
      const f = info.get(item.filmId);
      const pop = f?.pop_pct != null ? f.pop_pct.toFixed(2) : '?';
      const reasons = item.reasons.map((r) => describeFact(r, title)).join('; ') || 'no reason facts';
      console.log(`${n + 1}. ${f?.title ?? item.filmId} (${f?.year ?? '?'}, ${f?.runtime_min ?? '?'} min, pop ${pop}) score ${item.score.toFixed(3)}: ${reasons}`);
    });
    if (result.items.length < (request.k ?? DEFAULT_K)) console.log(`only ${result.items.length} films pass the filters and caps`);
    if (engineMs.length) console.log(`p95 engine ms ${p95(engineMs).toFixed(0)}; p95 retrieval ms ${p95(times).toFixed(1)} over ${times.length} runs (${backend}); identical output: ${identical ? 'yes' : 'NO'}`);
    console.log(`${result.engineVersion}, catalog ${result.catalogVersion}, input ${inputHash(input).slice(0, 12)}`);
    if (!identical) process.exitCode = 1;
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
