import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { MOODS } from '../engine/moods.ts';
import type { MoodId } from '../engine/types.ts';
import { fromRoot } from '../paths.ts';

export const GOLDEN_DIR = fromRoot('eval', 'golden');
export const QUERIES_FILE = 'queries.jsonl';
export const LABELS_FILE = 'labels.jsonl';
/** Share of judged films in the top 5 that every system needs before its Precision@5 counts. */
export const COVERAGE_MIN = 0.9;
export const EXPECTED_QUERIES = 48;
/**
 * Golden sets: `main` is the gated set; `relevance` holds requests where the picks drifted away
 * from what was asked (a topic overridden by the profile, a seed's neighbourhood lost); `mood`
 * holds bare mood-button requests, two per mood (no profile, then a profile), each labelled with a
 * list of films that fit the mood, written before any engine output. A pick off the list is a
 * miss. Both are reported next to the gate, not gated.
 */
export const GOLDEN_SETS = { main: '', relevance: 'relevance-', mood: 'mood-' } as const;
export type GoldenSet = keyof typeof GOLDEN_SETS;

const qid = z.string().regex(/^Q\d+$/, 'expected a Wikidata QID');
const moodId = z.enum(MOODS.map((m) => m.id) as [MoodId, ...MoodId[]]);

export const querySchema = z
  .object({
    id: z.string().regex(/^[a-z]\d{2,}$/),
    /** mood: a mood button; text: free text parsed at run time; seed: "like X"; constrained: kids or a runtime limit. */
    kind: z.enum(['mood', 'text', 'seed', 'constrained']),
    text: z.string().min(1),
    request: z
      .object({
        moodId: moodId.optional(),
        maxRuntimeMin: z.number().int().positive().optional(),
        company: z.enum(['solo', 'couple', 'kids']),
        seed: z.object({ filmId: qid, modifiers: z.array(z.enum(['lighter', 'darker', 'shorter', 'faster', 'newer'])) }).optional(),
      })
      .strict(),
    profile: z.union([z.literal('none'), z.object({ love: z.array(qid).min(1), dislike: z.array(qid).optional() }).strict()]),
  })
  .strict();
export type GoldenQuery = z.infer<typeof querySchema>;

export const labelSchema = z
  .object({
    query_id: z.string(),
    film_id: qid,
    /** Shown for review only; the QID is the key. */
    title: z.string().optional(),
    label: z.enum(['fit', 'miss']),
    provisional: z.boolean(),
  })
  .strict();
export type GoldenLabel = z.infer<typeof labelSchema>;

/** Labels by query, then by film. */
export type LabelIndex = Map<string, Map<string, 'fit' | 'miss'>>;

/** Parses JSON lines with a schema; the error names the file and line. */
export function parseJsonl<T>(text: string, schema: z.ZodType<T>, name: string): T[] {
  return text.split('\n').flatMap((line, i) => {
    if (line.trim() === '') return [];
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      throw new Error(`${name}:${i + 1}: not valid JSON`);
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new Error(`${name}:${i + 1}: ${parsed.error.issues.map((x) => `${x.path.join('.') || 'line'} ${x.message}`).join('; ')}`);
    return [parsed.data];
  });
}

export function parseQueries(text: string): GoldenQuery[] {
  const queries = parseJsonl(text, querySchema, QUERIES_FILE);
  const seen = new Set<string>();
  for (const q of queries) {
    if (seen.has(q.id)) throw new Error(`${QUERIES_FILE}: duplicate query id ${q.id}`);
    seen.add(q.id);
    if (q.kind === 'seed' && !q.request.seed) throw new Error(`${QUERIES_FILE}: ${q.id} is a seed query without a seed`);
    if (q.kind === 'mood' && !q.request.moodId) throw new Error(`${QUERIES_FILE}: ${q.id} is a mood query without a mood`);
  }
  return queries;
}

export const parseLabels = (text: string) => parseJsonl(text, labelSchema, LABELS_FILE);

/**
 * Indexes labels and checks them: every label names a known query and, when `knownFilms` is
 * given, a film in the catalog. A later line for the same pair replaces an earlier one.
 */
export function indexLabels(labels: readonly GoldenLabel[], queries: readonly GoldenQuery[], knownFilms?: ReadonlySet<string>): LabelIndex {
  const queryIds = new Set(queries.map((q) => q.id));
  const index: LabelIndex = new Map();
  for (const l of labels) {
    if (!queryIds.has(l.query_id)) throw new Error(`${LABELS_FILE}: label for unknown query ${l.query_id}`);
    if (knownFilms && !knownFilms.has(l.film_id)) throw new Error(`${LABELS_FILE}: label for unknown film ${l.film_id} (${l.query_id})`);
    let byFilm = index.get(l.query_id);
    if (!byFilm) index.set(l.query_id, (byFilm = new Map()));
    byFilm.set(l.film_id, l.label);
  }
  return index;
}

export function loadGolden(dir: string = GOLDEN_DIR, set: GoldenSet = 'main'): { queries: GoldenQuery[]; labels: GoldenLabel[] } {
  const prefix = GOLDEN_SETS[set];
  return {
    queries: parseQueries(readFileSync(resolve(dir, prefix + QUERIES_FILE), 'utf8')),
    labels: parseLabels(readFileSync(resolve(dir, prefix + LABELS_FILE), 'utf8')),
  };
}

/** Top-k picks per query id, for one system. */
export type Ranking = ReadonlyMap<string, readonly string[]>;

/** Mean over queries of (fit films in the top k) / k. An unlabelled film counts as a miss. */
export function goldenPrecision(ranking: Ranking, labels: LabelIndex, k = 5): number {
  if (ranking.size === 0) return 0;
  let sum = 0;
  for (const [q, ids] of ranking) sum += ids.slice(0, k).filter((id) => labels.get(q)?.get(id) === 'fit').length / k;
  return sum / ranking.size;
}

/** Share of the top-k picks, over all queries, that carry a label. */
export function judgedCoverage(ranking: Ranking, labels: LabelIndex, k = 5): number {
  let judged = 0;
  let total = 0;
  for (const [q, ids] of ranking) {
    for (const id of ids.slice(0, k)) {
      total++;
      if (labels.get(q)?.has(id)) judged++;
    }
  }
  return total === 0 ? 1 : judged / total;
}

/** Throws "label more" when a system's top-5 coverage is below the minimum. */
export function assertCoverage(system: string, ranking: Ranking, labels: LabelIndex): number {
  const coverage = judgedCoverage(ranking, labels);
  if (coverage < COVERAGE_MIN) throw new Error(`label more: ${system} top-5 coverage ${coverage.toFixed(3)} < ${COVERAGE_MIN}`);
  return coverage;
}
