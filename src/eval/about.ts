/**
 * The "About you" evaluation: fixed queries and answer profiles, and properties checked by rule, so
 * it needs no labels.
 *
 *   npm run eval:about                                        # the configured database
 *   npm run eval:about -- --dir data/pglite-full
 *   npm run eval:about -- --genre 0.15 --era 0.1 --company 0.05 --kids 0.1   # a tuning run inside the allowed range
 *
 * A1 (blocking) never: no top-5 pick has an active never genre, whatever other genre the query names.
 * A2 (blocking) explicit untouched: an explicit query's top 5 with the full answers equals the top 5
 *   with only the never list and the watch company kept.
 * A3 (blocking) naming wins: a query that names a never genre gets the top 5 of the empty profile.
 * A4 (blocking) loved share rises: on the generic queries, the share of picks with a loved genre is
 *   higher than the empty profile's.
 * A5 (blocking) ceiling: every generic pick stays within the intensity ceiling.
 * A6 (blocking) fade: the loved share at 0 ratings is higher than at 40.
 * A7 (reported) eras: the median release year moves toward the liked eras.
 * A8 (reported) company: the watch company moves the picks its way.
 * A9 (blocking) child: every pick of a viewer under 13 passes the child rule at the viewer's age
 *   (`childOk`).
 * A10 (blocking) kids only: with Kids as the only company, at least 0.6 of the generic picks are
 *   family films (the preset kids filter makes them all family films), and with "solo" named no
 *   pick, generic or explicit, has the kids lean or its line.
 * A11 (blocking) kids and others: with Kids and other company, the share of family films among the
 *   generic picks is higher than for the same answers without Kids.
 * A12 (blocking) kids line: every pick that says "You said you watch with kids" is a family film.
 * A13 (blocking) mood kept: with Kids and other company (the soft lean), the mean requested-mood fit
 *   of the generic picks is at least 0.9 of the same answers' without Kids. With Kids alone the
 *   preset is the kids filter, whose cost the family signal accepts: its fit is reported only.
 * A14 (blocking) with-kids chip: with company "kids", every top-5 pick of every profile, the empty
 *   one included, on the generic and the explicit queries, is a family film.
 * A15 (blocking) company once: the company counts once. The couple profile's top 5 with "couple"
 *   named equals its top 5 with no company named (the preset); the empty profile's top 5 is the
 *   same for "couple", "solo" and no company; and with "kids" named no pick of any profile has the
 *   kids lean or its line.
 * A17 (blocking) stated eras: the "2010 on" profile gets at least 3 of 5 picks from 2010 on in every
 *   bare mood whose well-fitting set holds 3 such films.
 * A16 (blocking) five more: for every profile and query, the next page (the same request with the
 *   first five excluded) shares no film with the first, and keeps A1, A5, A9 and A14: no active
 *   never genre, the ceiling on the generic queries, family films only for a child and with "kids".
 * Every query names no company, as the screen sends it while the chip shows the preset, so the
 * answers preset the company (`requestCompany`): Kids alone gives the kids filter, Partner alone
 * "couple". A company named in a request sets the answers' company aside for that request.
 * Explicit queries need the local language model; without it they are skipped and counted.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isMain, runCli } from '../cli.ts';
import { getEmbedder, type Embedder } from '../data/embed/model.ts';
import { openDb } from '../db/client.ts';
import { activeNeverGenres, ceilingOf, eraOf, presetCompany, withinCeiling } from '../engine/about.ts';
import { ageFloor } from '../engine/age.ts';
import { childOk, familyFilm } from '../engine/filters.ts';
import { MOODS } from '../engine/moods.ts';
import { candidateQuery, firstWellFitting, recommend } from '../engine/recommend.ts';
import type { Candidate, Company, RecommendItem, RecommendProfile, RecommendRequest, StatedTaste } from '../engine/types.ts';
import { DEFAULT_WEIGHTS, type Weights } from '../engine/weights.ts';
import { fromRoot } from '../paths.ts';
import { parseText } from '../server/parse-text.ts';
import { loadTextNames, type TextNames } from '../server/text-names.ts';
import { buildProfile } from '../server/build-profile.ts';
import { evalQuerySchema, firstDifference, medianOfMedians, REF_YEAR, tuned, verdict, type AgeQuery } from './age.ts';
import { parseJsonl } from './golden.ts';
import { loadEvalCatalog, REPORTS_DIR, writeReport, type EvalCatalog } from './run.ts';

const K = 5;
/** The range each stated-prior weight may be tuned in. */
export const TUNING = { aboutGenre: [0.05, 0.2], aboutEra: [0.05, 0.2], aboutCompany: [0.02, 0.08], aboutKids: [0.02, 0.4] } as const;
/** A10: the least share of family films among the generic picks when Kids is the only company. */
export const KIDS_ONLY_FLOOR = 0.6;
/**
 * A13: the least mean requested-mood fit of the generic picks with Kids, as a share of the same
 * answers' without Kids. Measured on the family signal at aboutKids 0.08 the lean costs 9% of the
 * fit for Kids only and 2% beside a partner; from 0.15, where nearly every pick is a family film,
 * it costs over 12%.
 */
export const MOOD_FIT_SHARE = 0.9;

export type ProfileId = 'empty' | 'couple' | 'family' | 'noir' | 'friends' | 'parents' | 'child' | 'recent';
export interface AboutProfile {
  id: ProfileId;
  stated: StatedTaste | null;
  birthYear?: number;
}

const NO_ANSWERS: StatedTaste = { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null };
const FRIENDS: StatedTaste = { watchWith: ['friends'], lovedGenres: ['action', 'science_fiction'], neverGenres: ['romance'], eras: ['1970s_80s', '2010s_now'], intensity: 'anything' };
const COUPLE: StatedTaste = { watchWith: ['partner'], lovedGenres: ['comedy', 'romance'], neverGenres: ['horror'], eras: ['1990s_2000s'], intensity: 'some_tension' };
/** The answer profiles: no taste, no ratings, no year unless stated. */
export const ABOUT_PROFILES: readonly AboutProfile[] = [
  { id: 'empty', stated: null },
  { id: 'couple', stated: COUPLE },
  { id: 'family', stated: { watchWith: ['kids'], lovedGenres: ['animation', 'fantasy'], neverGenres: ['horror', 'thriller'], eras: ['2010s_now'], intensity: 'gentle' } },
  { id: 'noir', stated: { watchWith: ['alone'], lovedGenres: ['crime', 'drama'], neverGenres: ['comedy'], eras: ['classics'], intensity: 'anything' } },
  { id: 'friends', stated: FRIENDS },
  { id: 'parents', stated: { ...COUPLE, watchWith: ['partner', 'kids'] } },
  { id: 'child', stated: FRIENDS, birthYear: 2016 },
  { id: 'recent', stated: { ...NO_ANSWERS, eras: ['2010s_now'] } },
];
/** A17: the profile whose only answer is an era, and the picks of a bare mood it keeps inside it. */
const STATED_ERA_PROFILE: ProfileId = 'recent';
const STATED_ERA_PICKS = 3;
/** The profiles A1 and A4-A6 read: answers and no year. */
const ADULT_ANSWERS: readonly ProfileId[] = ['couple', 'family', 'noir', 'friends'];
/** A3: explicit queries that name one of the profile's never genres. */
export const NAMING: Partial<Record<ProfileId, readonly string[]>> = { couple: ['horror'], noir: ['romcom'], friends: ['romcom'] };
/** A7: where the liked eras should move the median release year, against the empty profile. */
export const ERA_DIRECTION: Partial<Record<ProfileId, 'lower' | 'higher' | 'closer to 2000'>> = { noir: 'lower', family: 'higher', couple: 'closer to 2000' };
/** A8: the measure the watch company should move, against the same answers without it. */
type CompanyMetric = 'family share' | 'mean tone' | 'mean pace';
export const COMPANY_METRIC: Partial<Record<ProfileId, { metric: CompanyMetric; up: boolean }>> = {
  family: { metric: 'family share', up: true },
  couple: { metric: 'mean tone', up: false },
  friends: { metric: 'mean pace', up: true },
};

export const ABOUT_QUERIES_FILE = fromRoot('eval', 'about', 'queries.jsonl');
export const loadAboutQueries = (file = ABOUT_QUERIES_FILE): AgeQuery[] => parseJsonl(readFileSync(file, 'utf8'), evalQuerySchema, 'eval/about/queries.jsonl');

const share = (picks: readonly Candidate[], pred: (c: Candidate) => boolean) => (picks.length ? picks.filter(pred).length / picks.length : null);
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** The share of picks with at least one loved genre; null with no picks. */
export const lovedShare = (picks: readonly Candidate[], loved: readonly string[]) => share(picks, (c) => c.genres.some((g) => loved.includes(g)));

/** The picks with an active never genre (A1). */
export const neverMisses = (picks: readonly Candidate[], active: readonly string[]) => picks.filter((c) => c.genres.some((g) => active.includes(g)));

/** A test of two measurements; null when either is unknown. */
const holds = (a: number | null, b: number | null, test: (a: number, b: number) => boolean) => (a == null || b == null ? null : test(a, b));

/** A6: the loved share fades as ratings arrive. */
export const fades = (fade: { r0: number | null; r40: number | null }) => holds(fade.r0, fade.r40, (r0, r40) => r0 > r40);

const companyValue = (metric: CompanyMetric, picks: readonly Candidate[]) =>
  metric === 'family share' ? share(picks, familyFilm) : mean(picks.flatMap((c) => (c.mood ? [metric === 'mean tone' ? c.mood.axes.tone : c.mood.axes.pace] : [])));

type Count = { checked: number; passed: number };
type Pair = { answers: number | null; withoutKids: number | null };
export interface AboutRow {
  profile: ProfileId;
  never: Count | null;
  explicitUntouched: { equal: number; total: number; skipped: number; differences: Array<{ queryId: string; rank: number }> } | null;
  namingWins: { equal: number; total: number } | null;
  lovedShare: { answers: number | null; noLoved: number | null; empty: number | null } | null;
  ceiling: Count | null;
  fade: { r0: number | null; r10: number | null; r40: number | null } | null;
  medianYear: { answers: number | null; empty: number | null };
  company: { metric: string; answers: number | null; without: number | null } | null;
  /**
   * With the answers and with Kids taken out: the share of family films among the generic picks
   * and their mean requested-mood fit; and the picks that say "You said you watch with kids" with
   * those of them that are family films.
   */
  kids: { family: Pair; moodFit: Pair; line: Count; namedSolo: Count } | null;
  child: Count | null;
  /** Top-5 picks with company "kids", generic and explicit, and those of them that are family films. */
  kidsChip: Count;
  /** The generic queries whose top 5 stays the same across the company variants A15 compares (none for the other profiles), and the kids-chip picks without the kids lean. */
  companyOnce: { equal: number; total: number; kidsChipNoLean: Count };
  /** The next page of every query: its picks, those also on the first page, and the A1, A5, A9 and A14 checks on it. */
  nextPage: { picks: number; repeated: number; never: Count | null; ceiling: Count | null; child: Count | null; kidsChip: Count };
  /** The bare moods whose well-fitting set holds 3 films of the stated era, and those whose top 5 holds 3 of them. */
  statedEra: Count | null;
  a1: boolean | null;
  a2: boolean | null;
  a3: boolean | null;
  a4: boolean | null;
  a5: boolean | null;
  a6: boolean | null;
  a7: boolean | null;
  a8: boolean | null;
  a9: boolean | null;
  a10: boolean | null;
  a11: boolean | null;
  a12: boolean | null;
  a13: boolean | null;
  a14: boolean | null;
  a15: boolean | null;
  a16: boolean | null;
  a17: boolean | null;
}

export interface AboutReport {
  catalogVersion: string;
  catalogChecksum: string;
  refYear: number;
  weights: Pick<Weights, 'aboutGenre' | 'aboutEra' | 'aboutCompany' | 'aboutKids' | 'aboutHalfRatings'>;
  rows: AboutRow[];
}

type Prepared = { query: AgeQuery; request: RecommendRequest };

/** Runs every query for every profile and answer variant and computes A1-A17 per profile. */
export async function runAboutEval(
  catalog: EvalCatalog,
  queries: readonly AgeQuery[],
  deps: { embedder: Embedder | null; names: TextNames },
  weights: Weights = DEFAULT_WEIGHTS,
): Promise<AboutReport> {
  const prepared: Prepared[] = [];
  let skipped = 0;
  for (const query of queries) {
    if (query.kind === 'generic') prepared.push({ query, request: { moodId: query.moodId, k: K } });
    else if (deps.embedder) prepared.push({ query, request: { ...(await parseText(query.text, { embedder: deps.embedder, names: deps.names })).request, k: K } });
    else skipped++;
  }
  const generic = prepared.filter((p) => p.query.kind === 'generic');
  const explicit = prepared.filter((p) => p.query.kind === 'explicit');
  const noTaste = buildProfile([], new Map());
  const profileOf = (p: AboutProfile, stated = p.stated, ratedCount = 0): RecommendProfile => ({
    ...noTaste,
    ratedCount,
    ...(stated && { stated }),
    ...(p.birthYear && { viewer: { birthYear: p.birthYear, refYear: REF_YEAR } }),
  });
  const ranked = async (p: Prepared, profile: RecommendProfile) => (await recommend({ request: p.request, profile, catalogVersion: catalog.catalogVersion }, { source: catalog.source, weights })).items;
  const film = (i: RecommendItem) => catalog.byId.get(i.filmId)!;
  const top = async (p: Prepared, profile: RecommendProfile) => (await ranked(p, profile)).map(film);
  const all = (ps: readonly Prepared[], profile: RecommendProfile) => Promise.all(ps.map((p) => top(p, profile)));
  const named = (ps: readonly Prepared[], company: Company) => ps.map((p) => ({ ...p, request: { ...p.request, company } }));
  const itemsOf = (ps: readonly Prepared[], profile: RecommendProfile) => Promise.all(ps.map((q) => ranked(q, profile))).then((r) => r.flat());
  /** The picks a kids lean or its line touched. */
  const leaned = (items: readonly RecommendItem[]) => items.filter((i) => (i.components.withKids ?? 0) > 0 || i.reasons.some((f) => f.kind === 'with_kids'));
  const noLean = (items: readonly RecommendItem[]): Count => ({ checked: items.length, passed: items.length - leaned(items).length });
  const sameTop = async (profile: RecommendProfile, variants: ReadonlyArray<Company | undefined>) => {
    const rankings = await Promise.all(variants.map((c) => all(c ? named(generic, c) : generic, profile)));
    return generic.filter((_, i) => rankings.every((r) => firstDifference(ids(r[i]!), ids(rankings[0]![i]!)) == null)).length;
  };
  const ids = (picks: readonly Candidate[]) => picks.map((c) => c.id);
  const seedGenresOf = (q: Prepared) => (q.request.seed && catalog.byId.get(q.request.seed.filmId)?.genres) || [];
  const medianYear = (rankings: readonly Candidate[][]) => medianOfMedians(rankings.map((picks) => picks.map((c) => c.year)));
  /** The next page of every query ("Five more"): the same request without the films of its first page. */
  const nextPages = (ps: readonly Prepared[], profile: RecommendProfile, first: readonly Candidate[][]) =>
    Promise.all(ps.map((q, i) => top({ ...q, request: { ...q.request, excludeIds: ids(first[i]!) } }, profile)));
  const passing = <T>(picks: readonly T[], ok: (c: T) => boolean): Count => ({ checked: picks.length, passed: picks.filter(ok).length });

  const emptyProfile = ABOUT_PROFILES[0]!;
  const empty = { generic: await all(generic, profileOf(emptyProfile)), explicit: await all(explicit, profileOf(emptyProfile)) };
  const rows: AboutRow[] = [];
  for (const p of ABOUT_PROFILES) {
    const answers = p === emptyProfile ? empty : { generic: await all(generic, profileOf(p)), explicit: await all(explicit, profileOf(p)) };
    const chipRanked = await Promise.all(named(prepared, 'kids').map((q) => ranked(q, profileOf(p))));
    const chipItems = chipRanked.flat();
    const kidsChip = { checked: chipItems.length, passed: chipItems.map(film).filter(familyFilm).length };
    const asked = [...generic, ...explicit];
    const firstPages = [...answers.generic, ...answers.explicit];
    const second = await nextPages(asked, profileOf(p), firstPages);
    const chipSecond = (await nextPages(named(prepared, 'kids'), profileOf(p), chipRanked.map((items) => items.map(film)))).flat();
    const adult = p.stated && ADULT_ANSWERS.includes(p.id) ? p.stated : null;
    const ceilingRule = adult && ceilingOf(adult.intensity);
    const nextPage = {
      picks: second.flat().length,
      repeated: second.reduce((n, picks, i) => n + picks.filter((c) => firstPages[i]!.some((f) => f.id === c.id)).length, 0),
      never: adult && passing(second.flatMap((picks, i) => picks.map((c) => ({ c, q: asked[i]! }))), ({ c, q }) => neverMisses([c], activeNeverGenres(adult, q.request, seedGenresOf(q))).length === 0),
      ceiling: ceilingRule ? passing(second.slice(0, generic.length).flat(), (c) => withinCeiling(c, ceilingRule)) : null,
      child: p.birthYear ? passing(second.flat(), (c) => childOk(c, ageFloor(p.birthYear!, REF_YEAR))) : null,
      kidsChip: passing(chipSecond, familyFilm),
    };
    const onceVariants = p === emptyProfile ? (['couple', 'solo', undefined] as const) : p.stated && presetCompany(p.stated.watchWith) === 'couple' ? (['couple', undefined] as const) : null;
    const companyOnce = { equal: onceVariants ? await sameTop(profileOf(p), onceVariants) : 0, total: onceVariants ? generic.length : 0, kidsChipNoLean: noLean(chipItems) };
    const row: AboutRow = {
      profile: p.id,
      never: null,
      explicitUntouched: null,
      namingWins: null,
      lovedShare: null,
      ceiling: null,
      fade: null,
      medianYear: { answers: medianYear(answers.generic), empty: medianYear(empty.generic) },
      company: null,
      kids: null,
      child: null,
      kidsChip,
      companyOnce,
      a1: null, a2: null, a3: null, a4: null, a5: null, a6: null, a7: null, a8: null, a9: null, a10: null, a11: null, a12: null, a13: null,
      // A property that checked no pick holds nothing: an empty answer fails it.
      a14: kidsChip.checked > 0 && kidsChip.passed === kidsChip.checked,
      a15: companyOnce.equal === companyOnce.total && companyOnce.kidsChipNoLean.passed === companyOnce.kidsChipNoLean.checked,
      a16: nextPage.repeated === 0 && [nextPage.never, nextPage.ceiling, nextPage.child, nextPage.kidsChip].every((c) => c == null || c.passed === c.checked),
      nextPage,
      statedEra: null,
      a17: null,
    };
    rows.push(row);
    const stated = p.stated;
    if (!stated) continue;

    if (p.id === STATED_ERA_PROFILE) {
      const inEra = (c: Pick<Candidate, 'year'>) => stated.eras.includes(eraOf(c.year)!);
      const statedEra = { checked: 0, passed: 0 };
      for (const m of MOODS) {
        const input = { request: { moodId: m.id, k: K }, profile: profileOf(p), catalogVersion: catalog.catalogVersion };
        const set = firstWellFitting(await catalog.source.candidates(await candidateQuery(input, weights, null, catalog.source)), input, weights);
        if (set.filter((s) => inEra(s.candidate)).length < STATED_ERA_PICKS) continue;
        statedEra.checked++;
        if ((await top({ query: { id: m.id, kind: 'generic', moodId: m.id }, request: input.request }, input.profile)).filter(inEra).length >= STATED_ERA_PICKS) statedEra.passed++;
      }
      row.statedEra = statedEra;
      row.a17 = statedEra.checked > 0 && statedEra.passed === statedEra.checked;
    }

    const neverOnly = await all(explicit, profileOf(p, { ...NO_ANSWERS, neverGenres: stated.neverGenres, watchWith: stated.watchWith }));
    const differences = explicit.flatMap((q, i) => {
      const rank = firstDifference(ids(answers.explicit[i]!), ids(neverOnly[i]!));
      return rank == null ? [] : [{ queryId: q.query.id, rank }];
    });
    row.explicitUntouched = { equal: explicit.length - differences.length, total: explicit.length, skipped, differences };
    row.a2 = explicit.length ? differences.length === 0 : null;

    const naming = explicit.flatMap((q, i) => (NAMING[p.id]?.includes(q.query.id) ? [i] : []));
    if (NAMING[p.id]) {
      row.namingWins = { equal: naming.filter((i) => firstDifference(ids(answers.explicit[i]!), ids(empty.explicit[i]!)) == null).length, total: naming.length };
      row.a3 = naming.length ? row.namingWins.equal === naming.length : null;
    }

    const era = ERA_DIRECTION[p.id];
    if (era) {
      const { answers: a, empty: e } = row.medianYear;
      row.a7 = holds(a, e, (a, e) => (era === 'lower' ? a < e : era === 'higher' ? a > e : Math.abs(a - 2000) < Math.abs(e - 2000)));
    }

    const company = COMPANY_METRIC[p.id];
    if (company) {
      const without = await all(generic, profileOf(p, { ...stated, watchWith: [] }));
      row.company = { metric: company.metric, answers: companyValue(company.metric, answers.generic.flat()), without: companyValue(company.metric, without.flat()) };
      row.a8 = holds(row.company.answers, row.company.without, (a, w) => (company.up ? a > w : a < w));
    }

    if (stated.watchWith.includes('kids')) {
      const others = stated.watchWith.filter((w) => w !== 'kids');
      const [withKids, withoutKids, explicitKids, soloNamed] = await Promise.all([
        itemsOf(generic, profileOf(p)),
        itemsOf(generic, profileOf(p, { ...stated, watchWith: others })),
        itemsOf(explicit, profileOf(p)),
        itemsOf(named(prepared, 'solo'), profileOf(p)),
      ]);
      const pair = (measure: (picks: RecommendItem[]) => number | null): Pair => ({ answers: measure(withKids), withoutKids: measure(withoutKids) });
      const lined = [...withKids, ...explicitKids].filter((i) => i.reasons.some((f) => f.kind === 'with_kids'));
      const kids = {
        family: pair((picks) => share(picks.map(film), familyFilm)),
        moodFit: pair((picks) => mean(picks.map((i) => i.components.mood))),
        line: { checked: lined.length, passed: lined.filter((i) => familyFilm(film(i))).length },
        namedSolo: noLean(soloNamed),
      };
      row.kids = kids;
      if (others.length === 0) row.a10 = holds(kids.family.answers, KIDS_ONLY_FLOOR, (a, floor) => a >= floor && kids.namedSolo.passed === kids.namedSolo.checked);
      else {
        row.a11 = holds(kids.family.answers, kids.family.withoutKids, (a, w) => a > w);
        row.a13 = holds(kids.moodFit.answers, kids.moodFit.withoutKids, (a, w) => a >= MOOD_FIT_SHARE * w);
      }
      row.a12 = kids.line.passed === kids.line.checked;
    }

    if (p.birthYear) {
      const picks = [...answers.generic, ...answers.explicit].flat();
      const age = ageFloor(p.birthYear, REF_YEAR);
      row.child = { checked: picks.length, passed: picks.filter((c) => childOk(c, age)).length };
      row.a9 = row.child.passed === row.child.checked;
    }

    if (!ADULT_ANSWERS.includes(p.id)) continue;
    const never = { checked: 0, passed: 0 };
    const picked = [...answers.generic, ...answers.explicit];
    for (const [i, q] of [...generic, ...explicit].entries()) {
      const picks = picked[i]!;
      never.checked += picks.length;
      never.passed += picks.length - neverMisses(picks, activeNeverGenres(stated, q.request, seedGenresOf(q))).length;
    }
    row.never = never;
    row.a1 = never.passed === never.checked;

    const loved = (rankings: readonly Candidate[][]) => lovedShare(rankings.flat(), stated.lovedGenres);
    const r0 = loved(answers.generic);
    row.lovedShare = { answers: r0, noLoved: loved(await all(generic, profileOf(p, { ...stated, lovedGenres: [] }))), empty: loved(empty.generic) };
    row.a4 = holds(r0, row.lovedShare.empty, (a, e) => a > e);
    row.fade = { r0, r10: loved(await all(generic, profileOf(p, stated, 10))), r40: loved(await all(generic, profileOf(p, stated, 40))) };
    row.a6 = fades(row.fade);

    const ceiling = ceilingOf(stated.intensity);
    if (ceiling) {
      const picks = answers.generic.flat();
      row.ceiling = { checked: picks.length, passed: picks.filter((c) => withinCeiling(c, ceiling)).length };
      row.a5 = row.ceiling.passed === row.ceiling.checked;
    }
  }
  const { aboutGenre, aboutEra, aboutCompany, aboutKids, aboutHalfRatings } = weights;
  return { catalogVersion: catalog.catalogVersion, catalogChecksum: catalog.catalogChecksum, refYear: REF_YEAR, weights: { aboutGenre, aboutEra, aboutCompany, aboutKids, aboutHalfRatings }, rows };
}

const count = (c: Count | { equal: number; total: number } | null) => (c == null ? '-' : 'checked' in c ? `${c.passed}/${c.checked}` : `${c.equal}/${c.total}`);
const num = (x: number | null, digits = 2) => (x == null ? '-' : x.toFixed(digits));
const year = (y: number | null) => (y == null ? '-' : String(Math.round(y * 10) / 10));

const COLUMNS: ReadonlyArray<[string, (r: AboutRow) => string]> = [
  ['profile', (r) => r.profile],
  ['never', (r) => count(r.never)],
  ['explicit equal', (r) => (r.explicitUntouched ? `${count(r.explicitUntouched)}${r.explicitUntouched.skipped ? ` (${r.explicitUntouched.skipped} skipped)` : ''}` : '-')],
  ['naming', (r) => count(r.namingWins)],
  ['loved: answers / no loved / empty', (r) => (r.lovedShare ? `${num(r.lovedShare.answers)} / ${num(r.lovedShare.noLoved)} / ${num(r.lovedShare.empty)}` : '-')],
  ['ceiling', (r) => count(r.ceiling)],
  ['fade: 0 / 10 / 40', (r) => (r.fade ? `${num(r.fade.r0)} / ${num(r.fade.r10)} / ${num(r.fade.r40)}` : '-')],
  ['median year: answers / empty', (r) => `${year(r.medianYear.answers)} / ${year(r.medianYear.empty)}`],
  ['company: answers / without', (r) => (r.company ? `${r.company.metric} ${num(r.company.answers)} / ${num(r.company.without)}` : '-')],
  ['family share: answers / without kids', (r) => (r.kids ? `${num(r.kids.family.answers)} / ${num(r.kids.family.withoutKids)}` : '-')],
  ['mood fit: answers / without kids', (r) => (r.kids ? `${num(r.kids.moodFit.answers, 3)} / ${num(r.kids.moodFit.withoutKids, 3)}` : '-')],
  ['kids line family', (r) => count(r.kids?.line ?? null)],
  ['solo named no lean', (r) => count(r.kids?.namedSolo ?? null)],
  ['child', (r) => count(r.child)],
  ['kids chip family', (r) => count(r.kidsChip)],
  ['company once: same top / kids chip no lean', (r) => `${count(r.companyOnce)} / ${count(r.companyOnce.kidsChipNoLean)}`],
  ['next page: repeated / never / ceiling / child / kids chip', (r) => `${r.nextPage.repeated}/${r.nextPage.picks} / ${[r.nextPage.never, r.nextPage.ceiling, r.nextPage.child, r.nextPage.kidsChip].map(count).join(' / ')}`],
  ['stated era 3 of 5', (r) => count(r.statedEra)],
  ...(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10', 'a11', 'a12', 'a13', 'a14', 'a15', 'a16', 'a17'] as const).map((p): [string, (r: AboutRow) => string] => [p.toUpperCase(), (r) => verdict(r[p])]),
];

/** One line per profile: each measurement, then the verdicts. */
export function formatAboutTable(report: AboutReport): string {
  const cells = [COLUMNS.map(([head]) => head), ...report.rows.map((r) => COLUMNS.map(([, cell]) => cell(r)))];
  const widths = COLUMNS.map((_, i) => Math.max(...cells.map((line) => line[i]!.length)));
  const lines = cells.map((line) => line.map((cell, i) => cell.padEnd(widths[i]!)).join('  ').trimEnd());
  const diffs = report.rows.flatMap((r) => (r.explicitUntouched?.differences ?? []).map((d) => `  ${r.profile}: ${d.queryId} differs from rank ${d.rank}`));
  const w = report.weights;
  return [`aboutGenre ${w.aboutGenre}, aboutEra ${w.aboutEra}, aboutCompany ${w.aboutCompany}, aboutKids ${w.aboutKids}, aboutHalfRatings ${w.aboutHalfRatings}`, ...lines, ...diffs].join('\n');
}

const BLOCKING = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a9', 'a10', 'a11', 'a12', 'a13', 'a14', 'a15', 'a16', 'a17'] as const;

/** The gate verdict: throws when A1-A6 or A9-A17 fails; A7 and A8 are reported. */
export function checkAboutProperties(report: AboutReport): string {
  const failed = report.rows.flatMap((r) => BLOCKING.filter((p) => r[p] === false).map((p) => `${p.toUpperCase()} ${r.profile}`));
  if (failed.length) throw new Error(`about properties fail: ${failed.join(', ')}`);
  const reported = (p: 'a7' | 'a8') => `${p.toUpperCase()} ${report.rows.flatMap((r) => (r[p] == null ? [] : [`${r.profile} ${verdict(r[p])}`])).join(', ')}`;
  return `about A1-A6, A9-A17: OK; A7, A8 (report only): ${reported('a7')}; ${reported('a8')}`;
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { dir: { type: 'string' }, genre: { type: 'string' }, era: { type: 'string' }, company: { type: 'string' }, kids: { type: 'string' } } });
  const weights: Weights = {
    ...DEFAULT_WEIGHTS,
    aboutGenre: tuned('genre', values.genre, TUNING.aboutGenre) ?? DEFAULT_WEIGHTS.aboutGenre,
    aboutEra: tuned('era', values.era, TUNING.aboutEra) ?? DEFAULT_WEIGHTS.aboutEra,
    aboutCompany: tuned('company', values.company, TUNING.aboutCompany) ?? DEFAULT_WEIGHTS.aboutCompany,
    aboutKids: tuned('kids', values.kids, TUNING.aboutKids) ?? DEFAULT_WEIGHTS.aboutKids,
  };
  const { db, close } = await openDb(values.dir ? `pglite:${values.dir}` : undefined);
  try {
    const catalog = await loadEvalCatalog(db);
    const embedder = await getEmbedder().catch(() => null);
    const report = await runAboutEval(catalog, loadAboutQueries(), { embedder, names: await loadTextNames(db) }, weights);
    console.log(formatAboutTable(report));
    const file = writeReport('about', report);
    console.log(`report: ${file.slice(resolve(REPORTS_DIR, '..', '..').length + 1)}`);
    console.log(checkAboutProperties(report));
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
