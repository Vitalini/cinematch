import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { fixtureTaggedCandidates } from '../../engine/__tests__/fixture-source.ts';
import { inputHash } from '../../engine/recommend.ts';
import type { Candidate, RecommendInput } from '../../engine/types.ts';
import { NO_NAMES } from '../../server/text-names.ts';
import {
  armRequests,
  buildControls,
  checkControls,
  compareItems,
  CONTRACT,
  CONTROLS_FILE,
  draw,
  drawProfile,
  frozenDifferences,
  JUDGE_WRAPPER,
  loadNewQueries,
  newQueries,
  olderProfileFilms,
  queriesText,
  rankedItems,
  readBaseline,
  readRule,
  RULE_FILE,
  type ArmRequest,
  type Control,
  type Controls,
} from '../arm-g.ts';
import { JUDGE_README, loadSets, readPoolKey, readPoolKeys, poolKeyPath } from '../arms.ts';
import { GOLDEN_SETS } from '../golden.ts';
import { shuffle } from '../prng.ts';
import { loadEvalCatalog, type EvalCatalog } from '../run.ts';

const DAY = '2026-12-25';
const NONE = new Set<string>();
const base = fixtureTaggedCandidates[0]!;
/** A known, tagged, older film at `angle` from the x axis: a smaller angle between two films is a higher similarity. */
const film = (n: number, angle: number, over: Partial<Candidate> = {}): Candidate => ({
  ...base,
  id: `Q${n}`,
  embedding: Float32Array.from([Math.cos(angle), Math.sin(angle)]),
  popPct: 0.95,
  releaseDate: '2001-05-04',
  seriesQid: null,
  franchiseQid: null,
  ...over,
});
const line = (n: number) => Array.from({ length: n }, (_, i) => film(i + 1, i * 0.05));
/** A seed whose shuffle puts `first` at the front, so a test can choose the first loved film. */
const seedFor = (films: readonly Candidate[], first: string) => {
  for (let seed = 0; seed < 10_000; seed++) if (shuffle(films, seed)[0]!.id === first) return seed;
  throw new Error(`no seed puts ${first} first`);
};

describe('the draw of the new profile', () => {
  it('gives the same films twice and in any input order, and others with another seed', () => {
    const films = line(40);
    const drawn = drawProfile(films, NONE, DAY);
    expect(drawProfile(films, NONE, DAY)).toEqual(drawn);
    expect(drawProfile(shuffle(films, 7), NONE, DAY)).toEqual(drawn);
    expect(drawProfile(films, NONE, DAY, 51)).not.toEqual(drawn);
    expect(new Set([...drawn.love, ...drawn.dislike]).size).toBe(9);
  });

  it('takes the five most similar films, then the three least similar', () => {
    const films = line(12);
    expect(drawProfile(films, NONE, DAY, seedFor(films, 'Q1'))).toEqual({ love: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'], dislike: ['Q12', 'Q11', 'Q10'] });
  });

  it('gives a tie to the lower numeric id, on both sides', () => {
    const films = [film(1, 0), ...[100, 20, 3].map((n) => film(n, 0.1)), ...[5, 6].map((n) => film(n, 0.2)), ...[300, 40, 7].map((n) => film(n, 1))].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
    expect(drawProfile(films, NONE, DAY, seedFor(films, 'Q1'))).toEqual({ love: ['Q1', 'Q3', 'Q20', 'Q100', 'Q5', 'Q6'], dislike: ['Q7', 'Q40', 'Q300'] });
  });

  it('skips a second film of a series or franchise, also among the disliked', () => {
    const films = line(14).map((c) => {
      if (['Q1', 'Q3', 'Q14'].includes(c.id)) return { ...c, seriesQid: 'Q900' };
      if (['Q4', 'Q5', 'Q13'].includes(c.id)) return { ...c, franchiseQid: 'Q901' };
      return c;
    });
    expect(drawProfile(films, NONE, DAY, seedFor(films, 'Q1'))).toEqual({ love: ['Q1', 'Q2', 'Q4', 'Q6', 'Q7', 'Q8'], dislike: ['Q12', 'Q11', 'Q10'] });
  });

  it('stops when the pool or the series rule leaves too few films', () => {
    expect(() => drawProfile([], NONE, DAY)).toThrow(/pool of the draw is empty/);
    expect(() => drawProfile(line(8), NONE, DAY)).toThrow(/6 loved and 2 disliked/);
    expect(() => drawProfile(line(20).map((c) => ({ ...c, seriesQid: 'Q900' })), NONE, DAY)).toThrow(/1 loved and 0 disliked/);
  });

  it('never draws a fresh, little-known or untagged film, or one of an older profile', () => {
    const out = [
      film(101, 0.01, { releaseDate: '2026-01-10' }),
      film(102, 0.01, { popPct: 0.899 }),
      film(103, 0.01, { popPct: null }),
      film(104, 0.01, { tagged: false, mood: { ...base.mood!, family: null, ageMin: null } }),
      film(105, 0.01),
    ];
    const { love, dislike } = drawProfile([...line(9), ...out], new Set(['Q105']), DAY);
    expect([...love, ...dislike].sort()).toEqual(line(9).map((c) => c.id).sort());
  });

  it('stops when the tag mark of a film differs from its mood row', () => {
    expect(() => drawProfile([...line(20), film(101, 1, { tagged: false, popPct: 0.1 })], NONE, DAY)).toThrow(/disagree for 1 films \(Q101\)/);
  });
});

describe('the new query set', () => {
  const queries = newQueries(drawProfile(line(20), NONE, DAY));

  it('is the 12 mood buttons without a profile, then with one', () => {
    expect(queries.map((q) => q.id)).toEqual(Array.from({ length: 24 }, (_, i) => `n${String(i + 1).padStart(2, '0')}`));
    const buttons = [
      ['Cozy', 'cozy'],
      ['Make me laugh', 'funny'],
      ['Feel good', 'feel_good'],
      ['Romantic', 'romantic'],
      ['Adrenaline', 'adrenaline'],
      ['Edge of the seat', 'tense'],
      ['Scary', 'scary'],
      ['Make me think', 'mind_bending'],
      ['Have a good cry', 'moving'],
      ['Dark and gritty', 'dark_gritty'],
      ['Epic adventure', 'epic'],
      ['Calm and beautiful', 'calm_beautiful'],
    ];
    expect(queries.map((q) => [q.text, q.request.moodId])).toEqual([...buttons, ...buttons]);
    expect(queries.every((q) => q.kind === 'mood' && q.request.company === 'solo')).toBe(true);
    expect(new Set(queries.slice(0, 12).map((q) => q.profile))).toEqual(new Set(['none']));
    const [profile, ...rest] = queries.slice(12).map((q) => q.profile);
    expect(profile).toMatchObject({ love: { length: 6 }, dislike: { length: 3 } });
    for (const p of rest) expect(p).toEqual(profile);
  });

  it('has its own loader and is no golden set', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'arm-g-')), 'mood-new-queries.jsonl');
    writeFileSync(file, queriesText(queries));
    expect(loadNewQueries(file)).toEqual(queries);
    expect(Object.keys(GOLDEN_SETS)).toEqual(['main', 'relevance', 'mood']);
  });

  it('is drawn without a user table, and only on a later day', async () => {
    const { db, close } = await openDb('memory:');
    try {
      await loadFixtureCatalog(db);
      await db.execute(sql`update film set pop_pct = 1`);
      await db.execute(sql`drop table reaction, profile_taste, recommendation_log, tv_series_watch, profile cascade`);
      const { love, dislike } = (await draw(db, DAY))[12]!.profile as { love: string[]; dislike: string[] };
      const older = olderProfileFilms();
      expect(love).toHaveLength(6);
      expect([...love, ...dislike].filter((id) => older.has(id))).toEqual([]);
      await expect(draw(db, '2026-12-23')).rejects.toThrow(/later than 2026-12-23/);
    } finally {
      await close();
    }
  }, 60_000);
});

describe('the control lists', () => {
  const sets = loadSets();
  const keys = readPoolKeys();
  const controls = buildControls(sets, keys);
  const pair = (r: Pick<Control, 'request' | 'film_id'>) => `${r.request}|${r.film_id}`;

  it('takes the first list from the controls of the third key', () => {
    const rows = readPoolKey(poolKeyPath(3)).filter((r) => r.control);
    expect(controls.first.map((c) => [c.set, c.query_id, c.film_id, c.expected])).toEqual(rows.map((r) => [r.set, r.query_id, r.film_id, r.expected]));
  });

  it('gives two full lists of different pairs, the second in the strata of the draw', () => {
    expect(() => checkControls(controls, () => true)).not.toThrow();
    expect(controls.second.map((c) => `${c.set} ${c.expected}`)).toEqual(['main fit', 'relevance fit', 'mood fit', 'main miss'].flatMap((stratum, i) => Array<string>(i === 3 ? 30 : 10).fill(stratum)));
  });

  it('repeats no row of an older key in the second list, also under another query id', () => {
    const old = new Set(keys.flat().map((r) => pair({ request: sets[r.set].queryText.get(r.query_id)!, film_id: r.film_id })));
    expect(controls.second.filter((c) => old.has(pair(c)))).toEqual([]);

    // The same text under a new id: the drawn pair becomes a used pair and is not drawn again.
    const drawn = controls.second[0]!;
    const twin = { ...sets, main: { ...sets.main, queryText: new Map([...sets.main.queryText, ['q99', drawn.request]]) } };
    const used = [...keys.slice(0, 3), [...keys[3]!, { k: 'j9999', set: 'main' as const, query_id: 'q99', film_id: drawn.film_id, control: true, expected: 'miss' as const }]];
    expect(buildControls(twin, used).second.map(pair)).not.toContain(pair(drawn));
  });

  it('stops on a short list, a doubled pair, a film without a card or a missing key', () => {
    const bad = (first: Control[]): Controls => ({ ...controls, first });
    expect(() => checkControls(bad(controls.first.slice(1)), () => true)).toThrow(/59 rows/);
    const [a, , ...rest] = controls.first as [Control, Control, ...Control[]];
    const twoTruths: Control = { ...a, query_id: 'q99', expected: a.expected === 'fit' ? 'miss' : 'fit' };
    expect(() => checkControls(bad([a, twoTruths, ...rest]), () => true)).toThrow(/59 different pairs/);
    expect(() => checkControls(controls, (id) => id !== a.film_id)).toThrow(/without a card/);
    expect(() => buildControls(sets, keys.slice(0, 3))).toThrow(/four older judge rounds/);
  });
});

describe('the frozen requests', () => {
  const embedded: string[] = [];
  const embedder: Embedder = {
    model: 'stub',
    dim: EMBEDDING_DIM,
    embed: async (texts) => {
      embedded.push(...texts);
      return texts.map(() => Float32Array.from({ length: EMBEDDING_DIM }, (_, i) => (i === 0 ? 1 : 0)));
    },
  };
  const deps = { embedder, names: NO_NAMES };
  let h: DbHandle;
  let catalog: EvalCatalog;
  let requests: ArmRequest[];
  let profile: { love: string[]; dislike: string[] };

  beforeAll(async () => {
    h = await openDb('memory:');
    await loadFixtureCatalog(h.db);
    catalog = await loadEvalCatalog(h.db);
    const [a, b, c] = catalog.films.map((f) => f.id) as [string, string, string];
    profile = { love: [a, b], dislike: [c] };
    requests = await armRequests(catalog, deps, DAY, newQueries(profile));
  }, 60_000);
  afterAll(async () => {
    await h.close();
  });

  it('are 116 queries in set order and 48 requests for children, all with five picks and the day', () => {
    const blocks = [...Array(48).fill('main'), ...Array(20).fill('relevance'), ...Array(24).fill('mood'), ...Array(24).fill('new'), ...Array(48).fill('children')];
    expect(requests.map((r) => r.block)).toEqual(blocks);
    expect(new Set(requests.map((r) => r.id)).size).toBe(164);
    expect(requests.every(({ input }) => input.request.k === 5 && input.today === DAY)).toBe(true);
  });

  it('never parse the button text of the new queries', () => {
    const fresh = requests.filter((r) => r.block === 'new');
    for (const { input } of fresh) expect(Object.keys(input.request).sort()).toEqual(['company', 'k', 'moodId']);
    expect(embedded.length).toBeGreaterThan(0);
    expect(embedded.filter((t) => t.endsWith('Make me laugh'))).toEqual([]);
    expect(fresh[0]!.input.profile.likedIds.size).toBe(0);
    expect(fresh[12]!.input.profile.likedIds).toEqual(new Set(profile.love));
  });

  it('ask for children with the company, and with a viewer of each age without a history', () => {
    const children = requests.filter((r) => r.block === 'children');
    expect(children.slice(0, 12).every(({ input }) => input.request.company === 'kids' && input.profile.viewer === undefined)).toBe(true);
    expect([12, 24, 36].map((i) => children[i]!.input.profile.viewer)).toEqual([
      { birthYear: 2016, refYear: 2026 },
      { birthYear: 2011, refYear: 2026 },
      { birthYear: 2008, refYear: 2026 },
    ]);
  });

  it('change their hash with the day, the count, the profile and the viewer', () => {
    const { input } = requests.find((r) => r.id === 'n01')!;
    const others: RecommendInput[] = [
      { ...input, today: '2026-12-26' },
      { ...input, request: { ...input.request, k: 10 } },
      { ...input, profile: requests.find((r) => r.id === 'n13')!.input.profile },
      { ...input, profile: { ...input.profile, viewer: { birthYear: 2016, refYear: 2026 } } },
    ];
    expect(new Set([input, ...others].map(inputHash)).size).toBe(5);
  });

  it('give items that the guard compares whole, by set', async () => {
    const some = requests.filter((r) => ['q01', 'n01', 'kids-cozy'].includes(r.id));
    const frozen = await rankedItems(some, catalog.source);
    expect(frozen.queries.n01).toHaveLength(5);
    expect(frozen.queries.n01![0]).toMatchObject({ filmId: expect.stringMatching(/^Q/), score: expect.any(Number), components: expect.any(Object), reasons: expect.any(Array) });
    expect(compareItems(frozen, await rankedItems(some, catalog.source), some)).toEqual({
      ok: true,
      lines: ['guard G0: identical items for 2 of 2 queries (main 1 of 1, relevance 0 of 0, mood 0 of 0, new 1 of 1)', 'guard G0: identical items for 1 of 1 requests of the children block'],
    });

    const moved = structuredClone(frozen);
    moved.queries.n01![4]!.score += 1e-6;
    const { ok, lines } = compareItems(frozen, moved, some);
    expect(ok).toBe(false);
    expect(lines).toContain('guard G0: different: n01');
    expect(compareItems({ ...frozen, children: {} }, frozen, some).ok).toBe(false);
    expect(compareItems(frozen, frozen, some.slice(1)).ok).toBe(false);
  });
});

describe('the committed files', () => {
  const rule = readRule();

  it('hold the 24 drawn queries', () => {
    const queries = loadNewQueries();
    expect(queries.map((q) => q.profile).slice(0, 12)).toEqual(Array(12).fill('none'));
    const profile = queries[12]!.profile as { love: string[]; dislike: string[] };
    expect(queries).toEqual(newQueries(profile));
    expect(new Set([...profile.love, ...profile.dislike]).size).toBe(9);
    expect([...profile.love, ...profile.dislike].filter((id) => olderProfileFilms().has(id))).toEqual([]);
  });

  it('hold the control lists of the script', () => {
    expect(JSON.parse(readFileSync(CONTROLS_FILE, 'utf8'))).toEqual(buildControls(loadSets(), readPoolKeys()));
  });

  it('list 164 requests by set, each with its hash, and no result', () => {
    const ids = rule.requests.map(([id]) => id);
    expect(new Set(ids).size).toBe(164);
    expect(ids.slice(92, 116)).toEqual(loadNewQueries().map((q) => q.id));
    expect(rule.contract).toEqual(CONTRACT);
    expect(rule.judge).toMatchObject({ prompt: JUDGE_README, wrapper: JUDGE_WRAPPER });
    expect(Object.keys(rule.files)).toEqual(expect.arrayContaining(['eval/arms/g-controls.json', 'eval/golden/mood-new-queries.jsonl', 'eval/arms/E.json', 'eval/golden/labels.jsonl']));
  });

  it('hold five whole items of the baseline for every frozen request, on the frozen catalogue', () => {
    const { day, preRegistration, catalogVersion, catalogChecksum, queries, children } = readBaseline();
    const { catalogue } = rule;
    expect({ day, catalogVersion, catalogChecksum }).toEqual({ day: rule.day, catalogVersion: catalogue.catalogVersion, catalogChecksum: catalogue.catalogChecksum });
    expect(preRegistration.rule).toBe(createHash('sha256').update(readFileSync(RULE_FILE)).digest('hex'));
    const ids = rule.requests.map(([id]) => id);
    expect([Object.keys(queries), Object.keys(children)]).toEqual([ids.slice(0, 116), ids.slice(116)]);
    const lists = [...Object.values(queries), ...Object.values(children)];
    expect(lists.filter((items) => new Set(items.map((i) => i.filmId)).size !== 5)).toEqual([]);
    expect(lists.flat().every((i) => typeof i.score === 'number' && Object.keys(i.components).length > 0 && Array.isArray(i.reasons))).toBe(true);
  });

  it('name every frozen item that differs', () => {
    const { catalogue, cohort, centroids, cards, requests } = rule;
    const facts = { catalogue, cohort, centroids, cards, requests };
    const shas: Record<string, string> = { '.docs/plans/2026-12-24-arm-g-plan.md': rule.plan, 'data/arm-g-record/judge.json': rule.judge.settings, ...rule.files, ...rule.source.files };
    expect(frozenDifferences(rule, facts, (path) => shas[path] ?? null)).toEqual([]);
    const changed = { ...facts, cohort: { ...cohort, films: cohort.films + 1 } };
    expect(frozenDifferences(rule, changed, (path) => (path === 'src/engine/mmr.ts' ? null : shas[path]!))).toEqual(['cohort', 'src/engine/mmr.ts']);
  });
});
