/**
 * Runs the engine on the local catalog and prints the picks with their reason facts.
 *
 *   npm run recommend -- --mood cozy --max-runtime 100 --company couple
 *   npm run recommend -- --text "dark thriller under 2 hours"
 *   npm run recommend -- --mood tense --love "Arrival" --love "Interstellar" --seen "Inception:9" --hide "Memento"
 *   npm run recommend -- --mood cozy --born 2016 --ref-year 2026
 *
 * Profile flags build an in-memory profile; nothing is written to the database.
 */
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../src/cli.ts';
import { loadEnv } from '../src/config/env.ts';
import { getEmbedder } from '../src/data/embed/model.ts';
import { openDb } from '../src/db/client.ts';
import { MOODS } from '../src/engine/moods.ts';
import { DEFAULT_K, recommend } from '../src/engine/recommend.ts';
import type { CandidateSource, Company, ReasonFact, RecommendInput, RecommendRequest, SeedModifier } from '../src/engine/types.ts';
import { createCandidateSource, textArray, type VectorBackend } from '../src/server/candidates.ts';
import { parseText, withReleaseBound } from '../src/server/parse-text.ts';
import { requestDay } from '../src/server/request-day.ts';
import { loadTextNames } from '../src/server/text-names.ts';
import { buildProfile, filmVectors, viewerOf, type Reaction } from '../src/server/profile.ts';

const COMPANIES: Company[] = ['solo', 'couple', 'kids'];
const MODIFIERS: SeedModifier[] = ['lighter', 'darker', 'shorter', 'faster', 'newer'];

const { values: args } = parseArgs({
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
});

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
    case 'release':
      return `kept place for a fresh film, released ${f.date}`;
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

async function main(): Promise<void> {
  const env = loadEnv();
  const { db, close } = await openDb(args.dir ? `pglite:${args.dir}` : env.DATABASE_URL);
  try {
    const names = await loadTextNames(db);
    const resolve = async (title: string) => {
      const hit = names.title(title);
      const id = /^Q\d+$/.test(title) ? title : hit?.kind === 'film' ? hit.id : null;
      if (!id) throw new Error(`No film matches "${title}"`);
      return id;
    };

    let request: RecommendRequest = { company: 'solo' };
    if (args.text) {
      const parsed = withReleaseBound(await parseText(args.text, { embedder: await getEmbedder(), names }), requestDay());
      request = { ...request, ...parsed.request };
    }
    const mood = oneOf(args.mood, MOODS.map((m) => m.id), 'mood');
    if (mood) request.moodId = mood;
    if (args['max-runtime']) request.maxRuntimeMin = Number(args['max-runtime']);
    const company = oneOf(args.company, COMPANIES, 'company');
    if (company) request.company = company;
    if (args.like) request.seed = { filmId: await resolve(args.like), modifiers: args.modifier.map((m) => oneOf(m, MODIFIERS, 'modifier')!) };
    request.k = args.k ? Number(args.k) : DEFAULT_K;

    const reactions: Reaction[] = [];
    for (const t of args.love) reactions.push({ filmId: await resolve(t), kind: 'love' });
    for (const t of args.seen) {
      const [, title, rating] = t.match(/^(.*?)(?::(\d+))?$/)!;
      reactions.push({ filmId: await resolve(title!), kind: 'seen', rating: rating ? Number(rating) : null });
    }
    for (const t of args.hide) reactions.push({ filmId: await resolve(t), kind: 'hide' });
    for (const t of args.dislike) reactions.push({ filmId: await resolve(t), kind: 'dislike' });
    const profile = buildProfile(reactions, await filmVectors(db, reactions.map((r) => r.filmId)));
    const born = yearOf(args.born, 'born');
    if (born != null) profile.viewer = viewerOf(born, yearOf(args['ref-year'], 'ref-year'));

    const version = await db.execute<{ v: string | null }>(sql`select max(catalog_version) as v from film`);
    const input: RecommendInput = { request, profile, catalogVersion: version.rows[0]?.v ?? 'unknown' };

    const backend = (args.backend ?? env.VECTOR_BACKEND ?? 'pgvector') as VectorBackend;
    const times: number[] = [];
    const source = timed(await createCandidateSource(db, backend), times);
    const t0 = performance.now();
    const result = await recommend(input, { source });
    const firstMs = performance.now() - t0;
    const runs = Math.max(1, Number(args.runs));
    let identical = true;
    for (let i = 1; i < runs; i++) identical &&= JSON.stringify(await recommend(input, { source })) === JSON.stringify(result);

    const ids = [...new Set([...result.items.map((i) => i.filmId), ...result.items.flatMap((i) => i.reasons.flatMap((f) => (f.kind === 'similar_to_liked' ? f.filmIds : f.kind === 'similar_to_seed' ? [f.filmId] : [])))])];
    const info = new Map<string, FilmInfo>();
    if (ids.length) {
      const rows = await db.execute<FilmInfo & { id: string }>(sql`select id, title, year, runtime_min, pop_pct from film where id = any(${textArray(ids)})`);
      for (const r of rows.rows) info.set(r.id, r);
    }
    const title = (id: string) => info.get(id)?.title ?? id;

    const shown = { ...request, queryVector: request.queryVector ? `<${request.queryVector.length}-d>` : undefined };
    console.log(`request ${JSON.stringify(shown)}`);
    console.log(`profile: ${profile.ratedCount} rated, ${profile.likedIds.size} liked, ${profile.excludeIds.size} excluded${profile.viewer ? `, born ${profile.viewer.birthYear} (read in ${profile.viewer.refYear})` : ''}`);
    result.items.forEach((item, n) => {
      const f = info.get(item.filmId);
      const pop = f?.pop_pct != null ? f.pop_pct.toFixed(2) : '?';
      const reasons = item.reasons.map((r) => describeFact(r, title)).join('; ') || 'no reason facts';
      console.log(`${n + 1}. ${f?.title ?? item.filmId} (${f?.year ?? '?'}, ${f?.runtime_min ?? '?'} min, pop ${pop}) score ${item.score.toFixed(3)}: ${reasons}`);
    });
    if (result.items.length < (request.k ?? DEFAULT_K)) console.log(`only ${result.items.length} films pass the filters and caps`);
    console.log(`first call ${firstMs.toFixed(0)} ms; p95 retrieval ms ${p95(times).toFixed(1)} over ${times.length} runs (${backend}); identical output: ${identical ? 'yes' : 'NO'}`);
    console.log(`${result.engineVersion}, catalog ${result.catalogVersion}, input ${result.inputHash.slice(0, 12)}`);
    if (!identical) process.exitCode = 1;
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
