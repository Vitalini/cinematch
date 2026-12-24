/**
 * The "like X" measure: 20 seeds and the films a person asking for something like each seed would be
 * glad to get (written by a judge, resolved to catalogue ids).
 *
 *   npm run eval:seeds -- --input --dir <catalogue>     # writes data/plan-b/seeds/input.txt for the judge
 *   npm run eval:seeds -- --resolve --dir <catalogue>   # neighbours.txt -> eval/seeds/neighbours.jsonl
 *   npm run eval:seeds -- --score --dir <catalogue>     # hits@5 of "like <seed>" (empty profile, solo)
 *
 * A title resolves by its folded title and year (the year may be off by one when no film has the exact
 * year); among several films the one with the most sitelinks wins.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../cli.ts';
import { SEED_FILMS } from '../data/axes/tagfile/lists.ts';
import { openDb, type Db } from '../db/client.ts';
import { recommend } from '../engine/recommend.ts';
import { TAGGED_SEED_AXIS_SHARE } from '../engine/score.ts';
import { DEFAULT_WEIGHTS } from '../engine/weights.ts';
import { fromRoot } from '../paths.ts';
import { buildProfile } from '../server/build-profile.ts';
import { normalizeTitle } from '../server/search.ts';
import { loadEvalCatalog } from './run.ts';

export const SEEDS_DIR = join('data', 'plan-b', 'seeds');
export const NEIGHBOURS_FILE = fromRoot('eval', 'seeds', 'neighbours.jsonl');
/** T1 acceptance: every seed has at least this many resolved neighbours. */
export const MIN_RESOLVED = 6;
export const HITS_AT = 5;

export interface SeedNeighbours {
  seed: string;
  title: string;
  year: number;
  neighbours: string[];
  unresolved: string[];
}

type TitleRow = {
  id: string;
  title: string;
  year: number | null;
  sitelinks: number;
};

/** Resolves `title (year)` against the catalogue rows; null when no film matches. */
export function resolveTitle(rows: readonly TitleRow[], title: string, year: number): string | null {
  const key = normalizeTitle(title);
  const same = rows.filter((r) => normalizeTitle(r.title) === key);
  const pick = (ys: number[]) =>
    same.filter((r) => r.year != null && ys.includes(r.year)).sort((a, b) => b.sitelinks - a.sitelinks)[0]?.id ?? null;
  return pick([year]) ?? pick([year - 1, year + 1]);
}

/** Parses the judge's lines: `<seed title> (<year>): <title> (<year>); <title> (<year>); ...`. */
export function parseNeighbours(text: string): Array<{ title: string; year: number; neighbours: Array<{ title: string; year: number }> }> {
  const item = (s: string) => {
    const m = /^(.+?) \((\d{4})\)$/.exec(s.trim());
    if (!m) throw new Error(`"${s.trim()}" is not "<title> (<year>)"`);
    return { title: m[1]!, year: Number(m[2]) };
  };
  return text
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((line) => {
      const at = line.indexOf('):');
      if (at < 0) throw new Error(`"${line}" has no "<seed> (<year>):"`);
      return { ...item(line.slice(0, at + 1)), neighbours: line.slice(at + 2).split(';').filter((s) => s.trim() !== '').map(item) };
    });
}

const titleRows = async (db: Db) => (await db.execute<TitleRow>(sql`select id, title, year, sitelinks from film`)).rows;

async function writeInput(db: Db, file: string) {
  const rows = await titleRows(db);
  const lines: string[] = [];
  for (const [title, year] of SEED_FILMS) {
    const id = resolveTitle(rows, title, year);
    if (!id) throw new Error(`seed ${title} (${year}) is not in the catalogue`);
    const f = (
      await db.execute<{ description: string | null; directors: string | null }>(
        sql`select f.description, (select string_agg(p.name, ', ') from person p where p.id = any(f.director_qids)) as directors from film f where f.id = ${id}`,
      )
    ).rows[0]!;
    lines.push(`${title} (${year}), directed by ${f.directors ?? 'unknown'}: ${f.description ?? ''}`);
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, lines.join('\n') + '\n');
  console.log(`eval:seeds: ${lines.length} seeds in ${file}`);
}

async function resolve(db: Db, input: string, out: string) {
  const rows = await titleRows(db);
  const resolved: SeedNeighbours[] = parseNeighbours(readFileSync(input, 'utf8')).map((s) => {
    const seed = resolveTitle(rows, s.title, s.year);
    if (!seed) throw new Error(`seed ${s.title} (${s.year}) is not in the catalogue`);
    const ids = s.neighbours.map((n) => ({ n, id: resolveTitle(rows, n.title, n.year) }));
    return {
      seed,
      title: s.title,
      year: s.year,
      neighbours: [...new Set(ids.flatMap((x) => (x.id && x.id !== seed ? [x.id] : [])))],
      unresolved: ids.filter((x) => !x.id).map((x) => `${x.n.title} (${x.n.year})`),
    };
  });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, resolved.map((r) => JSON.stringify(r)).join('\n') + '\n');
  for (const r of resolved) console.log(`${r.title} (${r.year}): ${r.neighbours.length} resolved${r.unresolved.length ? `; unresolved ${r.unresolved.join('; ')}` : ''}`);
  const short = resolved.filter((r) => r.neighbours.length < MIN_RESOLVED).map((r) => r.title);
  console.log(`eval:seeds: ${resolved.length} seeds; at least ${MIN_RESOLVED} resolved for every seed: ${short.length === 0 ? 'OK' : `FAIL (${short.join(', ')})`}`);
}

async function score(db: Db, file: string) {
  if (!existsSync(file)) throw new Error(`no ${file}; run --resolve first`);
  const seeds = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as SeedNeighbours);
  const cat = await loadEvalCatalog(db);
  const profile = buildProfile([], new Map());
  let hits = 0;
  const genres = new Map<string, number>();
  for (const s of seeds) {
    const result = await recommend(
      { request: { seed: { filmId: s.seed, modifiers: [] }, company: 'solo', k: HITS_AT }, profile, catalogVersion: cat.catalogVersion },
      { source: cat.source, weights: DEFAULT_WEIGHTS },
    );
    const picks = result.items.map((i) => i.filmId);
    const h = picks.filter((id) => s.neighbours.includes(id)).length;
    hits += h;
    for (const id of picks) {
      const g = cat.byId.get(id)?.primaryGenre ?? 'none';
      genres.set(g, (genres.get(g) ?? 0) + 1);
    }
    console.log(`${s.title} (${s.year}): ${h} of ${HITS_AT}`);
  }
  console.log(`eval:seeds: tagged-seed share ${TAGGED_SEED_AXIS_SHARE}: hits@${HITS_AT} ${hits} over ${seeds.length} seeds`);
  console.log(`primary genres of the picks: ${[...genres].sort((a, b) => b[1] - a[1]).map(([g, n]) => `${g} ${n}`).join(', ')}`);
}

async function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      input: { type: 'boolean', default: false },
      resolve: { type: 'boolean', default: false },
      score: { type: 'boolean', default: false },
      in: { type: 'string', default: join(SEEDS_DIR, 'neighbours.txt') },
      out: { type: 'string', default: NEIGHBOURS_FILE },
    },
  });
  if (!values.dir || [values.input, values.resolve, values.score].filter(Boolean).length !== 1) {
    throw new Error('usage: eval:seeds -- (--input | --resolve | --score) --dir <catalogue copy>');
  }
  const { db, close } = await openDb(`pglite:${values.dir}`);
  try {
    if (values.input) await writeInput(db, join(SEEDS_DIR, 'input.txt'));
    else if (values.resolve) await resolve(db, values.in, values.out);
    else await score(db, values.out);
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
