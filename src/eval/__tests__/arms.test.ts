import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  agesText,
  appendJudged,
  armFileSchema,
  armJson,
  armPath,
  armRules,
  broughtIn,
  guardArm,
  guardReport,
  buildPoolKey,
  controlAgreement,
  drawControls,
  freshGateLines,
  FROZEN,
  frozenChanges,
  gateLines,
  judgeRow,
  kidsAgesIds,
  kidsPicks,
  kidsViolations,
  mergeAges,
  nextAgesIds,
  pairedBootstrap,
  parseAges,
  poolKeyPath,
  precisionAt,
  readArms,
  readFrozenTexts,
  readPoolKeys,
  scoreArm,
  tasteWins,
  unjudgedPairs,
  withoutPooled,
  type ArmFile,
  type ArmTop20,
  type ArmScore,
  type FreshGateInput,
  type SetLabels,
} from '../arms.ts';
import type { GoldenLabel, GoldenSet, LabelIndex } from '../golden.ts';
import { mulberry32, shuffle } from '../prng.ts';

const label = (query_id: string, film_id: string, l: 'fit' | 'miss'): GoldenLabel => ({ query_id, film_id, label: l, provisional: true });

function setOf(queries: string[], labels: GoldenLabel[]): SetLabels {
  const index: LabelIndex = new Map();
  for (const l of labels) {
    if (!index.has(l.query_id)) index.set(l.query_id, new Map());
    index.get(l.query_id)!.set(l.film_id, l.label);
  }
  return { queries, queryText: new Map(queries.map((q) => [q, `request ${q}`])), labels, index };
}

const fits = (q: string, ids: string[]) => ids.map((f) => label(q, f, 'fit'));
const misses = (q: string, ids: string[]) => ids.map((f) => label(q, f, 'miss'));

/** Two main queries, one relevance and two mood queries, each fully labelled for arm A. */
function sets(): Record<GoldenSet, SetLabels> {
  return {
    main: setOf(['q01', 'q02'], [...fits('q01', ['Q1', 'Q2', 'Q3', 'Q4']), ...misses('q01', ['Q5', 'Q6', 'Q7', 'Q8']), ...fits('q02', ['Q1', 'Q2', 'Q3']), ...misses('q02', ['Q4', 'Q5', 'Q9'])]),
    relevance: setOf(['r01'], fits('r01', ['Q1', 'Q2', 'Q3'])),
    mood: setOf(['m01', 'm02'], [...fits('m01', ['Q1', 'Q2']), ...fits('m02', ['Q1'])]),
  };
}

const arm = (name: ArmFile['arm'], engine: Record<string, string[]>, popular: Record<string, string[]>, genre: Record<string, string[]>): ArmFile => ({
  arm: name,
  catalogVersion: 'wd-test',
  catalogChecksum: 'abc',
  picks: { engine, baselines: { popular, genre }, kids: { cozy: ['Q1', 'Q2'] } },
});

const armA = arm(
  'A',
  { q01: ['Q1', 'Q2', 'Q3', 'Q5', 'Q6'], q02: ['Q1', 'Q2', 'Q4', 'Q5', 'Q9'], r01: ['Q1', 'Q2', 'Q4', 'Q5', 'Q6'], m01: ['Q1', 'Q3', 'Q4', 'Q5', 'Q6'], m02: ['Q2', 'Q3', 'Q4', 'Q5', 'Q6'] },
  { q01: ['Q5', 'Q6', 'Q7', 'Q8', 'Q1'], q02: ['Q4', 'Q5', 'Q9', 'Q1', 'Q2'] },
  { q01: ['Q1', 'Q5', 'Q6', 'Q7', 'Q8'], q02: ['Q4', 'Q5', 'Q9', 'Q1', 'Q2'] },
);

describe('prng', () => {
  it('is stable for a seed and differs across seeds', () => {
    const xs = Array.from({ length: 20 }, (_, i) => i);
    expect(shuffle(xs, 42)).toEqual(shuffle(xs, 42));
    expect(shuffle(xs, 42)).not.toEqual(shuffle(xs, 43));
    expect([...shuffle(xs, 42)].sort((a, b) => a - b)).toEqual(xs);
    const r = mulberry32(41);
    expect([r(), r()]).toEqual(((g) => [g(), g()])(mulberry32(41)));
  });
});

describe('arm files', () => {
  it('writes the same bytes for the same arm', () => {
    expect(armJson(armA)).toBe(armJson(structuredClone(armA)));
    expect(armJson(armA).endsWith('}\n')).toBe(true);
    expect(armJson(armA)).not.toMatch(/commit|frozenAt/);
  });

  it('writes the committed arms back to their bytes, arm D among them', () => {
    const arms = readArms();
    expect(arms.map((a) => a.arm)).toContain('D');
    for (const a of arms) expect(armJson(a)).toBe(readFileSync(armPath(a.arm), 'utf8'));
  });

  it('keeps the request date and the weight override in the file, for the dated arms only', () => {
    const rules = armRules('F-taste0', '2026-12-22');
    expect(rules).toEqual({ today: '2026-12-22', weights: { moodTaste: 0 } });
    expect(armRules('F', '2026-12-22')).toEqual({ today: '2026-12-22' });
    expect(armRules('E', undefined)).toEqual({});
    expect(() => armRules('E', '2026-12-22')).toThrow(/no request date/);
    expect(() => armRules('F', undefined)).toThrow(/--day/);
    expect(() => armRules('F', '2026-13-01')).toThrow(/--day/);
    const { picks, ...head } = armA;
    const file: ArmFile = { ...head, arm: 'F-taste0', ...rules, picks };
    expect(armJson(armFileSchema.parse(JSON.parse(armJson(file))))).toBe(armJson(file));
  });

  it('guards the picks byte for byte, the top 20 apart, and ignores the checksum', () => {
    const top20: ArmTop20 = { arm: 'A', catalogVersion: 'wd-test', catalogChecksum: 'abc', engine: { q01: [['Q1', 0.9]] }, kids: { cozy: [['Q1', 0.8]] } };
    const same = guardArm(armA, armJson(top20), { file: { ...structuredClone(armA), catalogChecksum: 'other' }, top20 });
    expect(same).toEqual({ picks: true, differ: [], top20: true, checksum: false });
    const moved = structuredClone(armA);
    moved.picks.engine.q01 = ['Q2', 'Q1', 'Q3', 'Q5', 'Q6'];
    moved.picks.kids.cozy = ['Q2'];
    const rescored = { ...top20, engine: { q01: [['Q1', 0.91]] as Array<[string, number]> } };
    expect(guardArm(armA, armJson(top20), { file: moved, top20: rescored })).toEqual({ picks: false, differ: ['q01', 'kids cozy'], top20: false, checksum: true });
  });

  it('reports the catalogue checksum apart from the comparison when asked', () => {
    const top20: ArmTop20 = { arm: 'A', catalogVersion: armA.catalogVersion, catalogChecksum: armA.catalogChecksum, engine: { q01: [['Q1', 0.9], ['Q2', 0.8]] }, kids: {} };
    const rebuilt = { file: { ...armA, catalogChecksum: 'other' }, top20: { ...top20, catalogChecksum: 'other' } };
    const run = (fresh: typeof rebuilt, apart: boolean) => guardReport('A', guardArm(armA, armJson(top20), fresh, apart), apart);
    expect(run(rebuilt, true)).toEqual({ lines: ['guard A: picks identical; top 20 with scores identical; catalogue checksum differs (reported, not compared)'], exitCode: 0 });
    expect(run(rebuilt, false)).toEqual({ lines: ['guard A picks: identical', 'guard A top 20 with scores: DIFFERENT', 'guard A catalogue checksum: different'], exitCode: 1 });
    const rescored = { ...rebuilt, top20: { ...rebuilt.top20, engine: { q01: [['Q1', 0.9], ['Q2', 0.81]] as Array<[string, number]> } } };
    expect(run(rescored, true)).toEqual({ lines: ['guard A: picks identical; top 20 with scores DIFFERENT; catalogue checksum differs (reported, not compared)'], exitCode: 1 });
  });
});

describe('pool', () => {
  const armD = arm('D', { q01: ['Q1', 'Q10', 'Q11', 'Q5', 'Q6'], q02: ['Q1', 'Q2', 'Q3', 'Q12', 'Q9'], r01: ['Q1', 'Q2', 'Q3', 'Q13', 'Q6'], m01: ['Q1', 'Q2', 'Q14', 'Q5', 'Q6'], m02: ['Q1', 'Q3', 'Q4', 'Q5', 'Q6'] }, { q01: ['Q15', 'Q6', 'Q7', 'Q8', 'Q1'], q02: ['Q4', 'Q5', 'Q9', 'Q1', 'Q2'] }, { q01: ['Q1', 'Q5', 'Q6', 'Q7', 'Q8'], q02: ['Q4', 'Q5', 'Q9', 'Q1', 'Q2'] });

  it('never holds a labelled pair, takes the baselines of the main set, and holds each pair once', () => {
    const s = sets();
    const pairs = unjudgedPairs([armA, armD], s);
    for (const p of pairs) expect(s[p.set].index.get(p.query_id)?.has(p.film_id) ?? false).toBe(false);
    const keys = pairs.map((p) => `${p.query_id} ${p.film_id}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('q01 Q15');
    expect(keys).toContain('q01 Q10');
    expect(keys).toContain('m01 Q14');
  });

  it('draws controls with one seed and never names an arm in a judge row', () => {
    const s = sets();
    const controls = drawControls(s);
    expect(controls).toEqual(drawControls(s));
    for (const c of controls) expect(s[c.set].index.get(c.query_id)?.get(c.film_id)).toBe(c.expected);
    const key = buildPoolKey(unjudgedPairs([armA, armD], s), controls);
    expect(key.map((r) => r.k)).toEqual(key.map((_, i) => `j${String(i + 1).padStart(4, '0')}`));
    expect(buildPoolKey(unjudgedPairs([armA, armD], s), controls)).toEqual(key);
    const row = judgeRow(key[0]!.k, 'Cozy', { title: 'A film', year: 1999, runtime: 90, genres: ['comedy'], directors: ['X'], about: 'About.' });
    expect(Object.keys(JSON.parse(row))).toEqual(['k', 'request', 'film']);
    expect(row).not.toMatch(/"arm"|control|expected|"[ABCDEF]"|taste/);
  });

  it('draws the controls of a later round from the labels no earlier round pooled', () => {
    const s = sets();
    const first = buildPoolKey(unjudgedPairs([armA, armD], s), drawControls(s));
    // The first round's judged pairs are appended to the labels, as the ingest does.
    const judged = (set: GoldenSet) => first.filter((r) => !r.control && r.set === set).map((r) => label(r.query_id, r.film_id, 'fit'));
    const after = Object.fromEntries(Object.entries(s).map(([set, l]) => [set, setOf(l.queries, [...l.labels, ...judged(set as GoldenSet)])])) as Record<GoldenSet, SetLabels>;
    const pooled = new Set(first.filter((r) => !r.control).map((r) => `${r.query_id} ${r.film_id}`));
    const again = drawControls(after, undefined, pooled);
    for (const c of again) expect(pooled.has(`${c.query_id} ${c.film_id}`)).toBe(false);
    expect(again).toEqual(drawControls(s));
    expect(unjudgedPairs([armA, armD], after)).toEqual([]);
  });

  it('keeps one key file per round and counts only the judged round in the agreement', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pool-key-'));
    const round1 = [{ k: 'j0001', set: 'main' as const, query_id: 'q01', film_id: 'Q1', control: true, expected: 'fit' as const }];
    const round2 = [{ k: 'j0002', set: 'main' as const, query_id: 'q01', film_id: 'Q1', control: true, expected: 'fit' as const }];
    writeFileSync(poolKeyPath(1, dir), JSON.stringify(round1));
    writeFileSync(poolKeyPath(2, dir), JSON.stringify(round2));
    expect(poolKeyPath(1, dir)).toBe(join(dir, 'pool-key.json'));
    expect(poolKeyPath(2, dir)).toBe(join(dir, 'pool-key-2.json'));
    expect(readPoolKeys(dir)).toEqual([round1, round2]);
    expect(controlAgreement(readPoolKeys(dir).flat(), [{ k: 'j0001', label: 'fit' }])).toEqual({ agree: 1, total: 1 });
  });
});

describe('ingest', () => {
  const key = [
    { k: 'j0001', set: 'main' as const, query_id: 'q01', film_id: 'Q20', control: false },
    { k: 'j0002', set: 'main' as const, query_id: 'q01', film_id: 'Q1', control: true, expected: 'fit' as const },
    { k: 'j0003', set: 'mood' as const, query_id: 'm01', film_id: 'Q21', control: false },
  ];

  it('appends judged pairs of the set as provisional rows and skips controls', () => {
    const existing = sets().main.labels;
    const merged = appendJudged(existing, key, [{ k: 'j0001', label: 'miss' }, { k: 'j0002', label: 'fit' }, { k: 'j0003', label: 'fit' }], 'main');
    expect(merged.slice(0, existing.length)).toEqual(existing);
    expect(merged.slice(existing.length)).toEqual([label('q01', 'Q20', 'miss')]);
    expect(controlAgreement(key, [{ k: 'j0002', label: 'miss' }])).toEqual({ agree: 0, total: 1 });
  });

  it('refuses a changed or a duplicate row', () => {
    const existing = [...sets().main.labels, label('q01', 'Q20', 'fit')];
    expect(() => appendJudged(existing, key, [{ k: 'j0001', label: 'miss' }], 'main')).toThrow(/already has the label "fit"/);
    expect(() => appendJudged(existing, key, [{ k: 'j0001', label: 'fit' }], 'main')).toThrow(/never changed or duplicated/);
    expect(() => appendJudged(sets().main.labels, key, [{ k: 'j0001', label: 'fit' }, { k: 'j0001', label: 'fit' }], 'main')).toThrow(/appears twice/);
    expect(() => appendJudged(sets().main.labels, key, [{ k: 'j0099', label: 'fit' }], 'main')).toThrow(/not in the pool key/);
  });
});

describe('scores', () => {
  it('computes P@5 with an unlabelled pick as a miss, and coverage over the picks', () => {
    const a = scoreArm(armA, sets());
    // q01: Q1 Q2 Q3 fit of 5 -> 0.6; q02: Q1 Q2 fit -> 0.4.
    expect(a.sets.main.engine.p5).toBeCloseTo(0.5);
    expect(a.sets.main.engine.coverage).toBe(1);
    // m01: Q1 fit, Q3..Q6 unlabelled -> 0.2; m02: nothing fits -> 0.
    expect(a.sets.mood.engine.p5).toBeCloseTo(0.1);
    expect(a.sets.mood.engine.coverage).toBeCloseTo(0.1);
    expect(a.sets.main.popular!.p5).toBeCloseTo(0.3);
  });

  it('gives a paired bootstrap interval that holds the mean difference', () => {
    const a = new Map([['m01', 0.2], ['m02', 0], ['m03', 0.4], ['m04', 0.6]]);
    const d = new Map([['m01', 0.4], ['m02', 0.2], ['m03', 0.4], ['m04', 0.8]]);
    const b = pairedBootstrap(a, d);
    expect(b.mean).toBeCloseTo(0.15);
    expect(b.lo).toBeLessThanOrEqual(b.mean);
    expect(b.hi).toBeGreaterThanOrEqual(b.mean);
    expect(b.lo).toBeGreaterThanOrEqual(0);
    expect(pairedBootstrap(a, d)).toEqual(b);
  });

  it('scores the old labels without the pooled pairs', () => {
    const s = sets();
    s.main.labels.push(label('q01', 'Q20', 'fit'));
    const old = withoutPooled(s, [{ k: 'j0001', set: 'main', query_id: 'q01', film_id: 'Q20', control: false }]);
    expect(old.main.index.get('q01')?.has('Q20')).toBe(false);
    expect(old.main.index.get('q01')?.get('Q1')).toBe('fit');
  });
});

describe('gate lines', () => {
  const score = (name: ArmScore['arm'], p: Record<GoldenSet, number>, opts: { coverage?: number; popular?: number; mood?: number[] } = {}): ArmScore => {
    const sys = (p5: number, perQuery: number[] = [p5]) => ({ p5, coverage: opts.coverage ?? 1, perQuery: new Map(perQuery.map((x, i) => [`x${i}`, x])) });
    return {
      arm: name,
      sets: {
        main: { engine: sys(p.main), popular: sys(opts.popular ?? 0.2), genre: sys(0.5) },
        relevance: { engine: sys(p.relevance) },
        mood: { engine: sys(p.mood, opts.mood) },
      },
    };
  };
  const a = score('A', { main: 0.65, relevance: 0.56, mood: 0.43 }, { mood: [0.4, 0.4, 0.5] });
  const controls = { agree: 50, total: 60 };

  it('passes when every blocking line holds', () => {
    const d = score('D', { main: 0.64, relevance: 0.54, mood: 0.5 }, { mood: [0.6, 0.4, 0.5] });
    const g = gateLines({ scores: [a, d], controls, kids: [] });
    expect(g.verdict).toBe('pass');
    expect(g.lines.every((l) => l.endsWith(': OK'))).toBe(true);
  });

  it('fails on a main drop, a baseline above the engine, a small mood gain or a kids pick', () => {
    expect(gateLines({ scores: [a, score('D', { main: 0.62, relevance: 0.56, mood: 0.5 }, { mood: [0.6, 0.4, 0.5] })], controls, kids: [] }).verdict).toBe('fail');
    expect(gateLines({ scores: [a, score('D', { main: 0.66, relevance: 0.56, mood: 0.5 }, { popular: 0.7, mood: [0.6, 0.4, 0.5] })], controls, kids: [] }).verdict).toBe('fail');
    const smallGain = gateLines({ scores: [a, score('D', { main: 0.66, relevance: 0.56, mood: 0.45 }, { mood: [0.6, 0.4, 0.5] })], controls, kids: [] });
    expect(smallGain.verdict).toBe('fail');
    expect(smallGain.lines.find((l) => l.startsWith('mood'))).toMatch(/FAIL$/);
    const kids = gateLines({ scores: [a, score('D', { main: 0.66, relevance: 0.56, mood: 0.5 }, { mood: [0.6, 0.4, 0.5] })], controls, kids: ['cozy Q9: rating age 13'] });
    expect(kids.verdict).toBe('fail');
  });

  it('is void on a low coverage or on controls below 48 of 60', () => {
    const d = score('D', { main: 0.66, relevance: 0.56, mood: 0.5 }, { mood: [0.6, 0.4, 0.5] });
    expect(gateLines({ scores: [a, d], controls: { agree: 47, total: 60 }, kids: [] }).verdict).toBe('void');
    expect(gateLines({ scores: [a, score('D', { main: 0.66, relevance: 0.56, mood: 0.5 }, { coverage: 0.9, mood: [0.6, 0.4, 0.5] })], controls, kids: [] }).verdict).toBe('void');
    expect(gateLines({ scores: [a] }).verdict).toBe('void');
  });
});

describe('kids ages', () => {
  it('mixes the picks with other films in one order and flags picks above the limits', () => {
    const ids = kidsAgesIds(['Q1', 'Q2', 'Q1'], ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']);
    expect([...ids].sort()).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5']);
    expect(kidsAgesIds(['Q1', 'Q2'], ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'])).toEqual(ids);
    const ages = parseAges('Q1 1 6\nQ2 0 12\n');
    expect(kidsViolations({ cozy: ['Q1', 'Q2', 'Q3'] }, new Map([['Q3', 13]]), ages)).toEqual(['cozy Q2: second-tagger age 12', 'cozy Q3: rating age 13']);
    expect(() => parseAges('Q1 1 19')).toThrow(/ages line 1/);
  });

  it('asks a later ages file only for picks without an age, with about half as many films that have none', () => {
    const catalog = Array.from({ length: 40 }, (_, i) => `Q${i + 1}`);
    const ages = parseAges('Q1 1 6\nQ2 1 7\nQ30 0 12\nQ31 0 16\n');
    const ids = nextAgesIds(['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q3'], catalog, ages);
    expect(ids).toEqual(nextAgesIds(['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'], catalog, ages));
    expect(ids.filter((id) => ['Q3', 'Q4', 'Q5', 'Q6', 'Q7'].includes(id)).sort()).toEqual(['Q3', 'Q4', 'Q5', 'Q6', 'Q7']);
    expect(ids).toHaveLength(5 + 3);
    for (const id of ids) expect(ages.has(id)).toBe(false);
    expect(ids).not.toEqual(kidsAgesIds(['Q3', 'Q4', 'Q5', 'Q6', 'Q7'], catalog.filter((id) => !ages.has(id)), undefined, 3));
    expect(nextAgesIds(['Q1', 'Q2'], catalog, ages)).toEqual([]);
  });

  it('asks for the picks of arms D and F, and an F pick without an age breaks the limits', () => {
    const f = { ...structuredClone(armA), arm: 'F' as const };
    f.picks.kids.cozy = ['Q1', 'Q3'];
    const arms = [armA, { ...armA, arm: 'D' as const }, { ...armA, arm: 'E' as const, picks: { ...armA.picks, kids: { cozy: ['Q9'] } } }, f];
    const ages = parseAges('Q1 1 6\nQ2 1 7\n');
    expect([...new Set(kidsPicks(arms))]).toEqual(['Q1', 'Q2', 'Q3']);
    expect(nextAgesIds(kidsPicks(arms), ['Q1', 'Q2', 'Q3'], ages)).toEqual(['Q3']);
    expect(kidsViolations(f.picks.kids, new Map(), ages)).toEqual(['cozy Q3: no second-tagger age']);
  });

  it('reads several ages outputs, the first winning for a film in more than one', () => {
    const merged = mergeAges([parseAges('Q1 1 6\nQ2 1 10\n'), parseAges('Q2 1 7\nQ3 0 12\n')]);
    expect([...merged]).toEqual([['Q1', 6], ['Q2', 10], ['Q3', 12]]);
    expect(kidsViolations({ cozy: ['Q1', 'Q2', 'Q3'] }, new Map(), merged)).toEqual(['cozy Q2: second-tagger age 10', 'cozy Q3: second-tagger age 12']);
  });

  it('keeps the lead and the plot words without the fact line', () => {
    const film = { title: 'Up', year: 2009, description: 'film', genre_labels: ['animated film'], directors: ['Pete Docter'], lead: 'Up is a film.', text_en: 'Up (2009). Film. Genres: animated film. Directed by Pete Docter. An old man flies his house.' };
    expect(agesText(film)).toBe('Up is a film. An old man flies his house.');
    expect(agesText({ ...film, text_en: 'Up (2009). Film. Genres: animated film. Directed by Pete Docter. Up is a film. It won awards.' })).toBe('Up is a film. It won awards.');
  });
});

describe('the gate of the fresh films', () => {
  const sys = (coverage = 1) => ({ p5: 0.5, coverage, perQuery: new Map([['x', 0.5]]) });
  const armScore = (name: ArmScore['arm'], coverage?: number): ArmScore => ({ arm: name, sets: { main: { engine: sys(coverage) }, relevance: { engine: sys() }, mood: { engine: sys() } } });
  const even = { mean: 0, lo: -0.02, hi: 0.02 };
  const mood = (moodId: string, first: number, possible = true) => ({ moodId, picks: ['Q1'], first, possible }) as NonNullable<FreshGateInput['evidence']>['moods'][number];
  const moods = (shown: number) => ['funny', ...Array.from({ length: 11 }, (_, i) => `m${i}`)].map((id, i) => mood(id, i < shown ? 1 : 0, i < shown));
  const good: FreshGateInput = {
    scores: [armScore('D'), armScore('E'), armScore('F')],
    controls: { agree: 48, total: 60 },
    gain: { main: even, relevance: even, mood: even },
    kids: [],
    evidence: { moods: moods(10), outside: { checked: 40, changed: [] }, untagged: [] },
    changed: [],
  };
  const verdict = (over: Partial<FreshGateInput>) => freshGateLines({ ...good, ...over }).verdict;
  const evidence = (over: Partial<NonNullable<FreshGateInput['evidence']>>) => verdict({ evidence: { ...good.evidence!, ...over } });

  it('passes when all 11 lines hold', () => {
    const { lines, verdict: v } = freshGateLines(good);
    expect(v).toBe('pass');
    expect(lines).toHaveLength(11);
    expect(lines.every((l) => l.endsWith(': OK'))).toBe(true);
  });

  it('takes a lower bound of -0.049 and refuses -0.051 on the main and the mood set, and a relevance mean below -0.03', () => {
    for (const set of ['main', 'mood'] as const) {
      expect(verdict({ gain: { ...good.gain, [set]: { ...even, lo: -0.049 } } })).toBe('pass');
      expect(verdict({ gain: { ...good.gain, [set]: { ...even, lo: -0.051 } } })).toBe('fail');
    }
    expect(verdict({ gain: { ...good.gain, relevance: { mean: -0.029, lo: -0.2, hi: 0 } } })).toBe('pass');
    expect(verdict({ gain: { ...good.gain, relevance: { mean: -0.031, lo: -0.04, hi: 0 } } })).toBe('fail');
  });

  it('is void on a coverage of 0.949 or 47 of 60 controls, before any other failure', () => {
    expect(verdict({ scores: [armScore('D'), armScore('F', 0.95)] })).toBe('pass');
    expect(verdict({ scores: [armScore('D'), armScore('F', 0.949)] })).toBe('void');
    expect(verdict({ controls: { agree: 47, total: 60 }, kids: ['cozy Q1: rating age 13'] })).toBe('void');
    expect(verdict({ controls: undefined })).toBe('void');
  });

  it('fails on a missing place, a dated change outside the rule, a kids pick, an untagged film or changed frozen data', () => {
    expect(evidence({ moods: [...moods(11).slice(0, 11), mood('epic', 0, true)] })).toBe('fail');
    expect(evidence({ outside: { checked: 40, changed: ['q01'] } })).toBe('fail');
    expect(evidence({ untagged: ['kids cozy Q1'] })).toBe('fail');
    expect(verdict({ kids: ['cozy Q1: rating age 13'] })).toBe('fail');
    expect(verdict({ changed: ['D.json'] })).toBe('fail');
  });

  it('fails when a check did not run', () => {
    expect(verdict({ evidence: undefined })).toBe('fail');
    expect(verdict({ kids: undefined })).toBe('fail');
    expect(evidence({ outside: { checked: 0, changed: [] } })).toBe('fail');
  });

  it('is a miss, not a failure, below 10 moods or without "funny"', () => {
    expect(evidence({ moods: moods(9) })).toBe('miss');
    expect(evidence({ moods: [mood('funny', 0, false), ...Array.from({ length: 11 }, (_, i) => mood(`m${i}`, 1))] })).toBe('miss');
  });

  it('sees a changed byte of arm D, a changed label and a second row of one pair, and allows new rows', () => {
    const texts = readFrozenTexts();
    // The rows of 2026-12-22 alone, whatever later rounds appended.
    texts.labels.mood = texts.labels.mood.split('\n').slice(0, FROZEN.labels.mood.rows).join('\n') + '\n';
    const withMood = (text: string) => frozenChanges({ ...texts, labels: { ...texts.labels, mood: text } });
    const added = JSON.stringify(label('m01', 'Q999999999', 'fit')) + '\n';
    expect(frozenChanges(texts)).toEqual([]);
    expect(withMood(texts.labels.mood + added)).toEqual([]);
    expect(withMood(texts.labels.mood + added + added)).toEqual(['mood labels hold a pair twice']);
    expect(withMood(texts.labels.mood.replace('"fit"', '"miss"'))).toEqual(['mood labels']);
    expect(frozenChanges({ ...texts, arm: texts.arm + ' ' })).toEqual(['D.json']);
  });

  it('reports the first cards, the films arm F brought in and when a taste variant wins', () => {
    const s = sets();
    const f = { ...structuredClone(armA), arm: 'F' as const };
    f.picks.engine.q01 = ['Q5', 'Q4', 'Q1', 'Q2', 'Q7'];
    expect(precisionAt(f.picks.engine, s.main, 2)).toBeCloseTo((0.5 + 1) / 2);
    expect(broughtIn(armA, f, s.main)).toEqual({ fit: 1, total: 2 });
    expect(tasteWins({ main: { ...even, lo: -0.05 }, relevance: even, mood: { ...even, lo: 0.01 } })).toBe(true);
    expect(tasteWins({ main: { ...even, lo: -0.06 }, relevance: even, mood: { ...even, lo: 0.01 } })).toBe(false);
    expect(tasteWins({ main: even, relevance: even, mood: { ...even, lo: 0 } })).toBe(false);
  });
});
