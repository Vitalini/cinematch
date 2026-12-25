import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { fixtureTaggedCandidates, fixtureTaggedCentroids } from '../../engine/__tests__/fixture-source.ts';
import { familyFilm } from '../../engine/filters.ts';
import { createMemorySource } from '../../engine/memory-source.ts';
import { inputHash } from '../../engine/recommend.ts';
import type { Candidate, RecommendInput, RecommendItem } from '../../engine/types.ts';
import { NO_NAMES } from '../../server/text-names.ts';
import {
  armPicks,
  armRequests,
  buildControls,
  checkControls,
  checkPicks,
  compareItems,
  CONTRACT,
  CONTROLS_FILE,
  displayed,
  draw,
  drawProfile,
  endOfRound,
  failBeforeJudge,
  freshMoodsGate,
  frozenDifferences,
  gatesBeforeJudge,
  JUDGE_WRAPPER,
  judgeGates,
  loadNewQueries,
  loadQuerySets,
  lockDifferences,
  LOCKED_CODE,
  mayFollow,
  newQueries,
  nextAttempt,
  olderProfileFilms,
  partTexts,
  poolKeyFile,
  poolRows,
  queriesText,
  rankedItems,
  readBaseline,
  readRule,
  recordAttempt,
  roundState,
  RULE_FILE,
  scoreArmG,
  validReply,
  verdictRecord,
  type ArmEntry,
  type ArmPicks,
  type ArmRequest,
  type Attempt,
  type Control,
  type Controls,
  type LabelRow,
  type Lock,
  type PoolKey,
  type Result,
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
    expect(lines).toContain('different: n01');
    expect(compareItems({ ...frozen, children: {} }, frozen, some).ok).toBe(false);
    expect(compareItems(frozen, frozen, some.slice(1)).ok).toBe(false);
  });

  describe('with arm G', () => {
    let fresh: Candidate[];
    let withFresh: Pick<EvalCatalog, 'films' | 'byId' | 'source'>;
    let picks: ArmPicks;
    const adding = (added: readonly Candidate[]) => {
      const films = [...catalog.films, ...added];
      return { films, byId: new Map(films.map((f) => [f.id, f])), source: createMemorySource(films, fixtureTaggedCentroids) };
    };

    beforeAll(async () => {
      const { queries } = await rankedItems(requests.filter((r) => r.block === 'new'), catalog.source);
      // Two fresh copies of the best film of each mood, and one of its fifth film. The later copy is the better known one.
      const like = Object.entries(queries).slice(0, 12).flatMap(([, items]) => [items[0]!, items[0]!, items[4]!]);
      fresh = like.map(({ filmId }, i) => ({ ...catalog.byId.get(filmId)!, id: `Q${9_000_001 + i}`, releaseDate: '2026-03-13', year: 2026, seriesQid: null, popPct: 0, qualityPct: 0, views30d: i % 5 ? 100 * i : null, quality: i % 7 ? i / 100 : null }));
      withFresh = adding(fresh);
      picks = await armPicks(requests, withFresh);
    });

    it('freezes the card or the reason of every request, and the facts of the displayed films outside the items', () => {
      expect([picks.queries.length, picks.children.length]).toEqual([116, 48]);
      expect(new Set(picks.children.map((e) => 'reason' in e && e.reason))).toEqual(new Set(['kids', 'minor']));
      const carded = picks.queries.filter((e) => 'freshPick' in e);
      expect(carded.length).toBeGreaterThan(12);
      expect(Object.keys(carded[0]!)).toEqual(['id', 'items', 'freshPick', 'left', 'winner', 'runnerUp']);
      const [first] = carded;
      expect(displayed(first!)).toHaveLength(6);
      expect(picks.films[displayed(first!)[1]!]).toEqual({ releaseDate: '2026-03-13', tagged: true });
      expect(new Set([...picks.queries, ...picks.children].flatMap(displayed))).toEqual(new Set(Object.keys(picks.films)));
    });

    it('leaves the ranked items as the baseline has them', async () => {
      const items = (group: 'queries' | 'children') => Object.fromEntries(picks[group].map((e) => [e.id, e.items]));
      expect(compareItems(await rankedItems(requests, withFresh.source), { queries: items('queries'), children: items('children') }, requests).ok).toBe(true);
    });

    it('records a changed score of a ranked item as a fail before the judge, with the later gates not run', async () => {
      const arm = { arm: 'G' as const, day: DAY, lockCommit: 'a'.repeat(40), catalogVersion: '1', catalogChecksum: 'c'.repeat(64), ...picks };
      const baseline = await rankedItems(requests, withFresh.source);
      const gates = (before: typeof baseline) => gatesBeforeJudge(arm, before, requests, withFresh, { met: true, value: 1 });
      expect(failBeforeJudge(await gates(baseline))).toBeNull();
      for (const [group, id] of [['queries', 'n01'], ['children', Object.keys(baseline.children).find((id) => baseline.children[id]!.length === 5)!]] as const) {
        const moved = structuredClone(baseline);
        moved[group][id]![4]!.score += 1e-6;
        expect(failBeforeJudge(await gates(moved))!.gates).toMatchObject({ '6': { met: false }, '7': { met: true }, '8a': { met: true }, '9': { met: true }, '1': 'not run', '2': 'not run', '3': 'not run', '4': 'not run', '5': 'not run', '8b': 'not run' });
      }
    });

    it('agrees with the independent check on every request', async () => {
      expect(await checkPicks(picks, requests, withFresh)).toEqual({ met: true, value: { queries: 116, children: 48, of: { queries: 116, children: 48 }, differ: [] } });
    });

    it('agrees with it in the wide set and without a film too', async () => {
      const some = requests.filter((r) => r.block === 'new');
      const seen = new Set<string | number>();
      for (const like of catalog.films.filter((f, i) => i % 4 === 0 || familyFilm(f))) {
        const one = adding([{ ...like, id: 'Q9000001', releaseDate: '2026-03-13', seriesQid: null, popPct: 0, qualityPct: 0 }]);
        const found = await armPicks(some, one);
        expect(await checkPicks(found, some, one)).toMatchObject({ met: true });
        for (const e of found.queries) seen.add('reason' in e ? e.reason : e.freshPick.setSize);
      }
      expect(seen).toEqual(new Set([30, 90, 'no-film']));
    });

    it('is caught by the independent check on each planted error', async () => {
      const at = picks.queries.findIndex((e) => 'freshPick' in e && e.freshPick.setSize === 30 && e.runnerUp != null);
      const entry = picks.queries[at] as Extract<ArmEntry, { freshPick: unknown }>;
      const refused = picks.queries.findIndex((e) => 'reason' in e && e.reason !== 'no-film');
      const plant = async (index: number, over: object) => {
        const queries = picks.queries.map((e, i) => (i === index ? ({ ...e, ...over } as ArmEntry) : e));
        const { met, value } = await checkPicks({ ...picks, queries }, requests, withFresh);
        expect((value as { differ: string[] }).differ).toHaveLength(1);
        return met;
      };
      const card = (filmId: string, setSize = 30) => ({ freshPick: { filmId, setSize } });
      // A fresh film of this request alone that only the wide set holds: its mood component is below the floor of 30.
      const request = requests.filter((r) => r.id === entry.id);
      let below: Candidate | undefined;
      for (const f of fresh) {
        const [alone] = (await armPicks(request, adding([f]))).queries;
        if (alone && 'freshPick' in alone && alone.freshPick.setSize === 90) below ??= f;
      }
      expect(await plant(refused, { reason: 'no-film' })).toBe(false); // a wrong reason
      expect(await plant(at, card(below!.id))).toBe(false); // a film below the floor
      expect(await plant(at, card(entry.items[4]!.filmId))).toBe(false); // a film of the ranked five
      expect(await plant(at, card(entry.freshPick.filmId, 90))).toBe(false); // the wide set when the narrow one has a film
      expect(await plant(at, card(entry.runnerUp!.filmId))).toBe(false); // the second-best film
    });

    it('is refused with a missing, unknown or doubled request', async () => {
      const [first, ...rest] = picks.queries;
      await expect(checkPicks({ ...picks, queries: rest }, requests, withFresh)).rejects.toThrow('missing q01');
      await expect(checkPicks({ ...picks, queries: [...picks.queries, first!] }, requests, withFresh)).rejects.toThrow('doubled q01');
      await expect(checkPicks({ ...picks, queries: [...picks.queries, { ...first!, id: 'x1' }] }, requests, withFresh)).rejects.toThrow('unknown x1');
    });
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

describe('the lock', () => {
  const sha = (n: number) => String(n).repeat(64);
  const files = Object.fromEntries(LOCKED_CODE.map((p) => [p, sha(3)]));
  const lock: Lock = { preRegistration: { commit: 'a'.repeat(40), rule: sha(1) }, baseline: { commit: 'b'.repeat(40), items: sha(2) }, code: { commit: 'c'.repeat(40), files } };
  const shas: Record<string, string> = { 'eval/arms/g-rule.json': sha(1), 'eval/arms/G0.json': sha(2), ...files };

  it('compares each file in its commit and in the working tree', () => {
    expect(lockDifferences(lock, (_, p) => shas[p]!, (p) => shas[p]!)).toEqual([]);
    expect(lockDifferences(lock, (_, p) => (p === 'eval/arms/G0.json' ? null : shas[p]!), (p) => (p === 'src/engine/fresh-pick.ts' ? sha(9) : shas[p]!))).toEqual(['eval/arms/G0.json in commit bbbbbbb', 'src/engine/fresh-pick.ts']);
  });

  it('covers the rule, the two sources and the score, and none of the code frozen before', () => {
    expect(LOCKED_CODE).toContain('src/eval/arm-g.ts');
    expect(Object.keys(readRule().source.files).filter((p) => (LOCKED_CODE as readonly string[]).includes(p))).toEqual([]);
  });
});

describe('the pool, the judge and the score, on invented labels', () => {
  const sets = loadQuerySets();
  const all = [...sets.main, ...sets.relevance, ...sets.mood, ...sets.new];
  const newIds = sets.new.map((q) => q.id);
  const index = new Map(all.map((q, i) => [q.id, i]));
  const text = new Map(all.map((q) => [q.id, q.text]));
  const ranked = (id: string, place: number) => `Q${1000 + index.get(id)! * 10 + place}`;
  const card = (id: string) => `Q${9000 + index.get(id)!}`;
  const items = (id: string) => [1, 2, 3, 4, 5].map((p) => ({ filmId: ranked(id, p), score: 1 }) as RecommendItem);
  const parts = (filmId: string, score: number, popularity: number) => ({ filmId, score, mood: 0.4, quality: 0.1, popularity });

  interface Case {
    /** The queries with a card; by default all 24 new ones. */
    cards?: readonly string[];
    miss?: ReadonlyArray<readonly [id: string, film: string]>;
    unlabelled?: ReadonlyArray<readonly [id: string, film: string]>;
    controls?: readonly Control[];
    /** Changes the picks of G before the pool is made. */
    edit?: (g: ArmPicks) => void;
  }
  const make = ({ cards = newIds, miss = [], unlabelled = [], controls = [], edit }: Case = {}) => {
    const g0 = Object.fromEntries(all.map((q) => [q.id, items(q.id)]));
    const queries = all.map(({ id }): ArmEntry =>
      cards.includes(id)
        ? { id, items: items(id), freshPick: { filmId: card(id), setSize: 30 }, left: [2, 5], winner: parts(card(id), 0.8, 0.09), runnerUp: parts('Q8000', 0.78, 0.05) }
        : { id, items: items(id), reason: 'covered' },
    );
    const films = Object.fromEntries(queries.flatMap(displayed).map((id) => [id, { releaseDate: id.startsWith('Q9') && id.length === 5 ? '2026-12-01' : '2001-05-04', tagged: true }]));
    const g = { day: DAY, queries, children: [], films };
    edit?.(g);
    const has = (list: Case['miss'], request: string, film: string) => list!.some(([id, f]) => text.get(id) === request && f === film);
    const rows = poolRows(sets, g0, g, controls).map((r) => ({ ...r, card: { title: `Film ${r.film_id}`, year: 2001, about: !r.film_id.startsWith('Q9') } }));
    const labels = rows.filter((r) => !has(unlabelled, r.request, r.film_id)).map((r): LabelRow => ({ round: 1, k: r.k, label: has(miss, r.request, r.film_id) ? 'miss' : 'fit' }));
    return { sets, g0, g, key: { round: 1 as const, rows }, labels };
  };
  const { first: controls } = JSON.parse(readFileSync(CONTROLS_FILE, 'utf8')) as Controls;
  const cardsMiss = (...ids: string[]) => ids.map((id) => [id, card(id)] as const);
  const score = (c?: Case) => scoreArmG(make(c));
  const effectOf = (c: Case, set = 'new') => (score(c).reported.effects as Record<string, { mean: number; lo: number }>)[set]!;

  it.each([
    [['n01', 'n13'], [], -0.04167, true],
    [['n01', 'n02', 'n13'], [], -0.05, true],
    [['n01', 'n02', 'n18'], [], -0.05833, false],
    [['n01', 'n02', 'n13', 'n14'], [], -0.06667, false],
    [['n01', 'n02', 'n13', 'n14'], ['n03', 'n15'], -0.05833, false],
  ])('puts the lower bound for misses on %j and gains on %j at %d', (losses, gains, bound, met) => {
    const gate = score({ miss: [...cardsMiss(...losses), ...gains.map((id) => [id, ranked(id, 5)] as const)] }).gates['3'];
    expect((gate.value as { lo: number }).lo).toBeCloseTo(bound, 5);
    expect(gate.met).toBe(met);
  });

  it('counts the fresh card against ranked pick five, whose label has two roles', () => {
    const lost = [...cardsMiss('n04'), ['n04', ranked('n04', 5)] as const];
    expect(effectOf({ miss: lost }).mean).toBeCloseTo(0, 12);
    // Pick five changes from miss to fit: the effect of the query falls by 0.2.
    expect(effectOf({ miss: cardsMiss('n04') }).mean).toBeCloseTo(-0.2 / 24, 12);
    // Without its label pick five is a miss for G0 at place five, and a hole in the coverage of both arms.
    const unlabelled = [['n04', ranked('n04', 5)]] as const;
    expect(effectOf({ unlabelled }).mean).toBeCloseTo(0.2 / 24, 12);
    expect(judgeGates(make({ unlabelled, controls }))['1'].value).toEqual({ G0: { main: 'N/A', relevance: 'N/A', new: 119 / 120 }, G: { main: 'N/A', relevance: 'N/A', new: 143 / 144 } });
  });

  it('counts a displayed card without a label as a miss', () => {
    expect(effectOf({ unlabelled: [['n04', card('n04')]] })).toEqual(effectOf({ miss: cardsMiss('n04') }));
  });

  it('keeps the queries without a card in the resample as zeros', () => {
    const { gates } = score();
    expect(gates['4']).toEqual({ met: true, value: { mean: 0, lo: 0, hi: 0 } });
    expect(gates['5'].met).toBe(true);
    const one = { cards: [...newIds, 'q07', 'r03'], miss: cardsMiss('q07', 'r03') };
    expect(effectOf(one, 'main').mean).toBeCloseTo(-0.2 / 48, 12);
    expect(effectOf(one, 'relevance').mean).toBeCloseTo(-0.2 / 20, 12);
    const four = ['r01', 'r02', 'r03', 'r04'];
    expect(score({ cards: [...newIds, ...four], miss: cardsMiss(...four) }).gates['5'].met).toBe(false);
    expect(score({ cards: [...newIds, ...four], miss: cardsMiss(...four.slice(1)) }).gates['5'].met).toBe(true);
  });

  describe('the success line', () => {
    const bare = newIds.slice(0, 12);
    const labelled = (c?: Case) => score(c).gates['8b'];

    it('needs ten bare moods with a fitting fresh film, "funny" among them', () => {
      expect(labelled({ miss: cardsMiss('n11', 'n12') })).toEqual({ met: true, value: { moods: 10, of: 12, funny: true, missed: ['n11', 'n12'] } });
      expect(labelled({ miss: cardsMiss('n10', 'n11', 'n12') }).met).toBe(false);
      expect(labelled({ miss: cardsMiss('n02') })).toMatchObject({ met: false, value: { moods: 11, funny: false } });
      const { g } = make({ cards: newIds.filter((id) => !['n10', 'n11', 'n12'].includes(id)) });
      expect(freshMoodsGate(g, sets.new)).toMatchObject({ met: false, value: { moods: 9 } });
      expect(freshMoodsGate(make().g, sets.new)).toMatchObject({ met: true, value: { moods: 12 } });
      // A fresh card without a label is no fit.
      expect(labelled({ unlabelled: cardsMiss('n10', 'n11', 'n12') })).toMatchObject({ met: false, value: { moods: 9 } });
    });

    it('counts a fresh film that the ranking put in the first two, also without a tag, and only by its own label', () => {
      const ranking: Case = { cards: newIds.filter((id) => !bare.includes(id)), edit: (g) => bare.forEach((id) => (g.films[ranked(id, 2)] = { releaseDate: '2026-12-01', tagged: false })) };
      expect(labelled(ranking).met).toBe(true);
      const second = bare.slice(0, 3).map((id) => [id, ranked(id, 2)] as const);
      expect(labelled({ ...ranking, miss: second })).toMatchObject({ met: false, value: { moods: 9 } });
      expect(score(ranking).reported.rankedFreshWithoutTag).toHaveLength(12);
      const third: Case = { ...ranking, edit: (g) => bare.forEach((id) => (g.films[ranked(id, 3)] = { releaseDate: '2026-12-01', tagged: true })) };
      expect(labelled(third)).toMatchObject({ met: false, value: { moods: 0 } });
    });

    it('reads the dates frozen with the picks, and stops without one', () => {
      expect(labelled({ edit: (g) => bare.forEach((id) => (g.films[card(id)] = { releaseDate: null, tagged: true })) })).toMatchObject({ met: false, value: { moods: 0 } });
      expect(() => score({ edit: (g) => void delete g.films[card('n05')] })).toThrow(`no release date for the displayed film ${card('n05')}`);
    });
  });

  it('stops on a missing, unknown or doubled query id of either arm, and on a label that is not of the round', () => {
    const good = make();
    const { queries } = good.g;
    const withQueries = (q: ArmEntry[]) => () => scoreArmG({ ...good, g: { ...good.g, queries: q } });
    expect(withQueries(queries.slice(1))).toThrow('the queries of G: missing q01');
    expect(withQueries([...queries, queries[0]!])).toThrow('doubled q01');
    expect(withQueries([...queries, { ...queries[0]!, id: 'x1' }])).toThrow('unknown x1');
    const g0 = Object.fromEntries(Object.entries(good.g0).slice(1));
    expect(() => scoreArmG({ ...good, g0 })).toThrow('the queries of G0: missing q01');
    expect(() => scoreArmG({ ...good, labels: [...good.labels, good.labels[0]!] })).toThrow('the labels: doubled j0001');
    expect(() => scoreArmG({ ...good, labels: good.labels.map((l) => ({ ...l, round: 2 })) })).toThrow('another round');
  });

  it('pools every displayed card once per text, in a seeded order that does not follow the arms', () => {
    const { g0, g, key } = make({ cards: [...newIds, 'q07', 'm03'] });
    // 24 new queries and one main query, six cards each; the card of the old mood set is not pooled.
    expect(key.rows).toHaveLength(25 * 6);
    expect(key.rows.map((r) => r.k).slice(0, 2)).toEqual(['j0001', 'j0002']);
    expect(key.rows.find((r) => r.film_id === ranked('n01', 5))!.places).toEqual([{ arm: 'G0', set: 'new', query_id: 'n01', place: 5 }, { arm: 'G', set: 'new', query_id: 'n01', place: 6 }]);
    expect(poolRows(sets, g0, { queries: [...g.queries].reverse() }, []).map((r) => r.film_id)).toEqual(key.rows.map((r) => r.film_id));
    const sorted = [...key.rows].sort((a, b) => (a.request < b.request ? -1 : a.request > b.request ? 1 : Number(a.film_id.slice(1)) - Number(b.film_id.slice(1))));
    expect(key.rows).toEqual(shuffle(sorted, 45));
    // The two halves share their texts, so a film that both show is one row.
    const shared = make({ edit: (arm) => (arm.queries.find((e) => e.id === 'n13') as Extract<ArmEntry, { freshPick: unknown }>).freshPick.filmId = card('n01') });
    expect(shared.key.rows.find((r) => r.film_id === card('n01'))!.places.map((p) => p.query_id)).toEqual(['n01', 'n13']);
  });

  it('gives a control that equals a displayed pair one row with both roles, and stops on two truths', () => {
    const control = (expected: 'fit' | 'miss'): Control => ({ set: 'mood', query_id: 'm01', request: text.get('n01')!, film_id: ranked('n01', 3), expected });
    const { key } = make({ controls: [control('miss')] });
    expect(key.rows).toHaveLength(24 * 6);
    expect(key.rows.filter((r) => r.control)).toMatchObject([{ film_id: ranked('n01', 3), control: { query_id: 'm01', expected: 'miss' }, places: [{ arm: 'G0' }, { arm: 'G' }] }]);
    expect(() => make({ controls: [control('miss'), { ...control('fit'), query_id: 'm13' }] })).toThrow('two controls hold one pair');
  });

  /** Labels each control as expected but for the first `wrong` ones. */
  const withControls = (wrong: number, c: Case = {}) => {
    const input = make({ ...c, controls });
    let left = wrong;
    const labels = input.key.rows.map((r, i): LabelRow => {
      if (!r.control) return input.labels[i]!;
      const agrees = left-- <= 0;
      return { ...input.labels[i]!, label: agrees === (r.control.expected === 'fit') ? 'fit' : 'miss' };
    });
    return { ...input, labels };
  };
  it('holds the round to 48 of 60 controls and to 0.95 of the cards of each arm and set', () => {
    expect(judgeGates(withControls(12))).toMatchObject({ '1': { met: true }, '2': { met: true, value: { agree: 48, of: 60 } } });
    expect(judgeGates(withControls(13))['2'].met).toBe(false);
    expect(() => judgeGates(make())).toThrow('the round holds 0 controls');
    const holes = (n: number) => judgeGates(make({ controls, unlabelled: newIds.slice(0, n).map((id) => [id, ranked(id, 1)] as const) }))['1'].met;
    expect([holes(6), holes(7)]).toEqual([true, false]);
  });

  it('reports the control errors by direction, the fresh cards alone and the winners', () => {
    const { reported } = scoreArmG(withControls(5, { miss: cardsMiss('n01') }));
    const errors = Object.values(reported.controlErrors as Record<string, { stricter: number; moreLenient: number; of: number }>);
    expect(errors.reduce((n, e) => n + e.stricter + e.moreLenient, 0)).toBe(5);
    expect(errors.reduce((n, e) => n + e.of, 0)).toBe(60);
    expect(reported.freshCards).toMatchObject({ bySet: { main: { fit: 'N/A', cards: 0, requests: 48 }, new: { fit: 23, cards: 24, requests: 24 } }, byHalf: { bare: { fit: 11, cards: 12 } }, bySetSize: { '30': { fit: 23, cards: 24, requests: 92 }, '90': { fit: 'N/A', cards: 0, requests: 92 } } });
    expect(reported.bareWinners).toEqual({ films: 12, mostMoodsOfOneFilm: 1, leadBelowPopularityLead: 12, withRunnerUp: 12 });
    expect(reported.withoutAboutText).toEqual({ fresh: 1, ranked: 0 });
    expect((reported.bareMoods as unknown[])[1]).toMatchObject({ id: 'n02', label: 'fit', firstCard: { filmId: ranked('n02', 1) } });
    expect(reported.sixCards).toMatchObject({ G0: { new: 1 }, G: { main: 'N/A', new: 143 / 144 } });
  });

  it('names an untagged fresh film among the ranked picks, but none of the old mood set, of which it gives only the number of cards', () => {
    const edit = (g: ArmPicks) => {
      for (const id of ['n03', 'm03']) g.films[ranked(id, 4)] = { releaseDate: '2026-12-01', tagged: false };
    };
    expect(score({ cards: [...newIds, 'm05'], edit }).reported).toMatchObject({ rankedFreshWithoutTag: [{ query: 'n03', film: ranked('n03', 4) }], oldMoodQueriesWithCard: 1 });
  });

  describe('the replies of a round', () => {
    const input = withControls(0);
    const { rows } = input.key;
    const texts = partTexts(rows.map((r) => r.k));
    const digest = (s: string) => createHash('sha256').update(s).digest('hex');
    const key: PoolKey = { round: 1, lockCommit: 'a'.repeat(40), gates: {}, rows, parts: texts.map((t, i) => ({ part: i + 1, rows: 0, sha256: digest(t) })) };
    const reply = (part: number) => input.labels.slice((part - 1) * 75, part * 75).map(({ k, label }) => JSON.stringify({ k, label }));
    const good = (part: number) => reply(part).join('\n') + '\n';

    it('go to the judge as the prompt, the wrapper with the number of the part, and 75 rows', () => {
      expect(texts).toHaveLength(Math.ceil(rows.length / 75));
      expect(texts[1]).toBe(`${JUDGE_README}The content of part-2.jsonl follows. Reply with the content of part-2.out.jsonl only.\n${rows.slice(75, 150).map((r) => r.k).join('\n')}\n`);
    });

    it('are valid only with the keys of the part, once each and in order, and nothing else', () => {
      const keys = rows.slice(0, 75).map((r) => r.k);
      const [a, b, ...rest] = reply(1) as [string, string, ...string[]];
      expect(validReply(good(1), keys)).toHaveLength(75);
      for (const bad of [[b, ...rest], [a, a, b, ...rest], [a, a, ...rest], [a.replace('j0001', 'j9999'), b, ...rest], [b, a, ...rest], [a.replace(/fit|miss/, 'maybe'), b, ...rest], ['Here are the labels:', a, b, ...rest], [a.replace('}', ',"why":"x"}'), b, ...rest]]) {
        expect(validReply(bad.join('\n'), keys)).toBeNull();
      }
      expect(validReply('', keys)).toBeNull();
    });

    it('come part by part, with one retry on the same bytes', () => {
      const one = nextAttempt(key, [], 1, texts[0]!, null);
      expect(one).toEqual({ round: 1, part: 1, attempt: 1, input: digest(texts[0]!), reply: 'no reply', status: 'invalid' });
      expect(() => nextAttempt(key, [one], 1, `${texts[0]} `, good(1))).toThrow('other bytes');
      expect(() => nextAttempt(key, [one], 2, texts[1]!, good(2))).toThrow('part 1 of round 1 is next');
      const two = nextAttempt(key, [one], 1, texts[0]!, good(1));
      expect(two).toMatchObject({ attempt: 2, status: 'valid', reply: digest(good(1)) });
      expect(() => nextAttempt(key, [one, two], 1, texts[0]!, good(1))).toThrow('part 2 of round 1 is next');
      // The lines of the first round do not count in the second.
      expect(nextAttempt({ ...key, round: 2 }, [one, two], 1, texts[0]!, good(1))).toMatchObject({ round: 2, attempt: 1 });
    });

    it('end the round at the second invalid attempt, with no gate and no agreement', () => {
      const one = nextAttempt(key, [], 1, texts[0]!, good(1));
      const two = nextAttempt(key, [one], 2, texts[1]!, 'no');
      const three = nextAttempt(key, [one, two], 2, texts[1]!, null);
      expect(roundState(key, [one, two, three])).toBe('void');
      expect(() => nextAttempt(key, [one, two, three], 3, texts[2]!, good(3))).toThrow('no part of it runs again');
      expect(endOfRound(key, [one, two, three], [good(1)], input)).toEqual({ gates: { '1': 'not run', '2': 'not run' }, labels: null });
    });

    it('give the labels of a complete round, and none when too few controls agree', () => {
      const attempts = texts.reduce<Attempt[]>((done, t, i) => [...done, nextAttempt(key, done, i + 1, t, good(i + 1))], []);
      expect(roundState(key, attempts)).toBe('complete');
      const replies = texts.map((_, i) => good(i + 1));
      expect(endOfRound(key, attempts, replies, input)).toMatchObject({ gates: { '2': { met: true, value: { agree: 60 } } }, labels: input.labels });
      const fits = rows.map((r) => JSON.stringify({ k: r.k, label: 'fit' }));
      const allFit = texts.map((_, i) => fits.slice(i * 75, (i + 1) * 75).join('\n'));
      const { gates, labels } = endOfRound(key, attempts, allFit, input);
      expect(labels).toBeNull();
      expect(Object.keys(gates)).toEqual(['1', '2']);
      expect(gates['2']).toMatchObject({ met: false });
    });

    /** Every part of a round with its reply, one attempt after the other, as the save step does it. */
    const played = (replyOf: (part: number) => string, before = { attempts: [] as Attempt[], rounds: [] as Array<{ round: number; gates: { '1': 'not run'; '2': 'not run' } }> }, round: PoolKey = key) => {
      const store = new Map<string, string>();
      const at = (a: Attempt) => `${a.round}/${a.part}/${a.attempt}`;
      let last: ReturnType<typeof recordAttempt> = { record: { stage: 'judging', ...before }, labels: null };
      texts.forEach((t, i) => {
        const line = nextAttempt(round, last.record.attempts, i + 1, t, replyOf(i + 1));
        store.set(at(line), replyOf(i + 1));
        last = recordAttempt(round, last.record, line, (a) => store.get(at(a))!, input);
      });
      return last;
    };
    const allFit = (part: number) => rows.slice((part - 1) * 75, part * 75).map((r) => JSON.stringify({ k: r.k, label: 'fit' })).join('\n');

    it('are recorded as a void round with its gates and no label, and the second round keeps the lines of the first', () => {
      const first = played(allFit);
      expect(first).toMatchObject({ labels: null, record: { stage: 'void', rounds: [{ round: 1, gates: { '1': { met: true }, '2': { met: false } } }] } });
      expect(Object.keys(first.record).sort()).toEqual(['attempts', 'rounds', 'stage']);
      const second = played(good, first.record as never, { ...key, round: 2 });
      expect(second.record).toMatchObject({ stage: 'judging', rounds: [{ round: 1 }, { round: 2, gates: { '2': { met: true } } }] });
      expect(second.record.attempts).toHaveLength(2 * texts.length);
      expect(second.labels!.every((l) => l.round === 2)).toBe(true);
    });

    it('count as they were saved: an earlier reply that changed since stops the round', () => {
      const attempts = texts.slice(0, -1).reduce<Attempt[]>((done, t, i) => [...done, nextAttempt(key, done, i + 1, t, good(i + 1))], []);
      const last = nextAttempt(key, attempts, texts.length, texts.at(-1)!, good(texts.length));
      const flipped = good(1).replace('"fit"', '"miss"');
      expect(flipped).not.toBe(good(1));
      expect(() => recordAttempt(key, { attempts, rounds: [] }, last, (a) => (a.part === 1 ? flipped : good(a.part)), input)).toThrow('the reply of part 1, attempt 1 is not the saved one');
    });

    it('give one verdict with the lines of every attempt, and only for the labels of the recorded round', () => {
      const { record, labels } = played(good);
      const scored = { ...input, labels: labels! };
      expect(verdictRecord(scored, { '6': { met: true, value: 1 } }, record)).toMatchObject({ stage: 'verdict', verdict: 'pass', attempts: record.attempts, gates: { '1': { met: true }, '2': { met: true }, '3': { met: true }, '6': { met: true }, '7': 'not run', '8b': { met: true } } });
      const four = withControls(0, { miss: cardsMiss('n01', 'n02', 'n13', 'n14') });
      expect(verdictRecord(four, {}, { ...record, rounds: [{ round: 1, gates: judgeGates(four) }] })).toMatchObject({ verdict: 'fail', gates: { '3': { met: false }, '4': { met: true }, '5': { met: true } } });
      expect(() => verdictRecord({ ...scored, labels: labels!.slice(0, 60) }, {}, record)).toThrow('not those of the recorded round');
    });
  });

  it('leaves only gate 9 with a result after a difference before the first run', () => {
    expect(Object.values(failBeforeJudge({ '9': { met: false, value: 1 } })!.gates).filter((g) => g !== 'not run')).toHaveLength(1);
  });

  it('never replaces a failed arm, a verdict or a second void round', () => {
    const gates = failBeforeJudge({ '9': { met: false, value: 1 } })!.gates;
    const round = (n: number) => ({ round: n, gates: { '1': 'not run' as const, '2': 'not run' as const } });
    const failed: Result = { stage: 'fail before the judge', gates };
    const judging: Result = { stage: 'judging', attempts: [], rounds: [] };
    const once: Result = { stage: 'void', attempts: [], rounds: [round(1)] };
    const twice: Result = { stage: 'void', attempts: [], rounds: [round(1), round(2)] };
    const verdict: Result = { stage: 'verdict', verdict: 'pass', gates, attempts: [], rounds: [round(1)], reported: {}, notMeasured: [] };
    const allowed = (old: Result | null) => [failed, judging, once, verdict].map((next) => mayFollow(old, next));
    expect(allowed(null)).toEqual([true, true, true, false]);
    expect(allowed(judging)).toEqual([false, true, true, true]);
    expect(allowed(once)).toEqual([false, true, true, false]);
    for (const last of [failed, twice, verdict]) expect(allowed(last)).toEqual([false, false, false, false]);
    expect(poolKeyFile(1)).not.toBe(poolKeyFile(2));
  });

  it('saves and scores only with the picks, the key and the labels that are committed as they stand', () => {
    const repo = mkdtempSync(join(tmpdir(), 'arm-g-'));
    try {
      const root = join(import.meta.dirname, '..', '..', '..');
      for (const name of ['src', 'eval', 'package.json', 'tsconfig.json']) cpSync(join(root, name), join(repo, name), { recursive: true });
      symlinkSync(join(root, 'node_modules'), join(repo, 'node_modules'));
      const arms = (name: string) => join(repo, 'eval', 'arms', name);
      const gates = failBeforeJudge({ '9': { met: false, value: 1 } })!.gates;
      const scored: Result = { stage: 'verdict', verdict: 'pass', gates, attempts: [], rounds: [{ round: 1, gates: { '1': 'not run', '2': 'not run' } }], reported: {}, notMeasured: [] };
      rmSync(arms('g-lock.json'), { force: true });
      writeFileSync(arms('g-result.json'), JSON.stringify(scored));
      const inputs = ['G.json', 'g-pool-key-1.json', 'g-labels.jsonl'];
      for (const name of inputs) writeFileSync(arms(name), '{}');
      const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=none', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, stdio: 'ignore' });
      git('init');
      git('add', 'src', 'eval');
      git('commit', '-m', 'inputs');
      const run = (...args: string[]) => spawnSync(join(root, 'node_modules', '.bin', 'tsx'), ['src/eval/arm-g.ts', ...args], { cwd: repo, encoding: 'utf8' });
      const refuses = (name: string, ...args: string[]) => {
        writeFileSync(arms(name), '{ }');
        const { status, stderr } = run(...args);
        expect(stderr).toContain(`eval/arms/${name} is not committed as it stands`);
        expect(status).toBe(1);
        writeFileSync(arms(name), '{}');
      };
      for (const name of inputs) refuses(name, '--score');
      expect(run('--save', '1', '--round', '1').stderr).toContain('g-lock.json does not exist yet');
      expect(run('--lock').stdout).toContain('lock: 6 files');
      git('add', 'eval/arms/g-lock.json');
      git('commit', '-m', 'lock');
      for (const name of inputs.slice(0, 2)) refuses(name, '--save', '1', '--round', '1');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);
});
