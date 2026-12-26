/**
 * `npm run catalog:report -- [--dir <catalogue folder>]`
 *
 * Read-only numbers of a catalogue: size and tagged share, the 40 named titles, the pass rates of every
 * threshold that reads the axes, the films per mood centroid, the era of the 12 bare moods (empty
 * profile, solo) and the kids pool per mood. On a tagged catalogue it also lists the family-tagged films
 * that the horror or war veto removes. Last come the countries, the languages and the measure behind
 * "less widely known".
 */
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../cli.ts';
import { openDb, type Db } from '../db/client.ts';
import { ANIMATION_FORMAT, FAMILY_AXIS_BELOW, FAMILY_GENRE, familyFilm, G_MIN_AGE, NOT_FOR_CHILDREN_GENRES, teenOk } from '../engine/filters.ts';
import { MOODS, normalisePoint } from '../engine/moods.ts';
import { MOOD_MATCH_MIN } from '../engine/reasons.ts';
import { recommend } from '../engine/recommend.ts';
import { axisMatch } from '../engine/score.ts';
import type { Candidate, MoodId } from '../engine/types.ts';
import { DEFAULT_WEIGHTS } from '../engine/weights.ts';
import { loadEvalCatalog } from '../eval/run.ts';
import { buildProfile } from '../server/build-profile.ts';
import { NAMED_TITLES } from './axes/tagfile/lists.ts';
import { countryName, isUnmapped } from './wikidata/origin-table.ts';
import { kindsCoverage } from './wikidata/kinds.ts';
import { originCoverage } from './wikidata/origin.ts';

/** A film "fits" a mood for the kids pool at this continuous fit. */
export const KIDS_POOL_FIT = 0.5;
/** "Less widely known" admits films at or under this `pop_pct`. */
export const LESS_KNOWN_MAX = 0.75;
/** Films whose value the bound was checked against: The Butcher (1970), Deep Red (1975), The Guilty (2018) and its remake (2021). */
const NAMED_FAME = ['Q1196689', 'Q1516994', 'Q30126665', 'Q101666960'];
const BANDS = ['to 1969', '1970-89', '1990-2009', '2010 on'] as const;
const bandOf = (year: number) => (year <= 1969 ? BANDS[0] : year <= 1989 ? BANDS[1] : year <= 2009 ? BANDS[2] : BANDS[3]);

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
}

const pct = (n: number, d: number) => `${n.toLocaleString('en-US')} (${((100 * n) / Math.max(d, 1)).toFixed(1)}%)`;
const level = (x: number) => Math.round(x * 4) + 1;

/** How much of the catalogue has countries and languages, and which values have no code. */
async function originReport(db: Db, say: (line: string) => void): Promise<void> {
  const films = (await db.execute<{ title: string; year: number | null; c: string[] | null; l: string[] | null }>(sql`select title, year, country_codes as c, language_codes as l from film order by title, id`)).rows;
  const o = await originCoverage(db);
  say(`countries: ${pct(o.with_country, o.films)} of the films have one with a code; languages: ${pct(o.with_language, o.films)}; films never asked: ${o.not_asked}`);
  const shared = films.filter((f) => f.c?.includes('US') && f.c.length > 1);
  say(`films of the US and one more country: ${pct(shared.length, films.length)}; of these with an original language other than English: ${pct(shared.filter((f) => f.l?.some((x) => x !== 'en')).length, shared.length)}, without English at all: ${pct(shared.filter((f) => f.l?.length && !f.l.includes('en')).length, shared.length)}`);
  for (const [name, read] of [['country', (f: (typeof films)[number]) => f.c], ['language', (f: (typeof films)[number]) => f.l]] as const) {
    const none = films.filter((f) => read(f)?.length === 0);
    say(`films with no ${name}: ${none.length}${none.length ? ` (${none.map((f) => `${f.title} (${f.year})`).join(', ')})` : ''}`);
    const unmapped = new Map<string, number>();
    for (const code of films.flatMap((f) => (read(f) ?? []).filter(isUnmapped))) unmapped.set(code, (unmapped.get(code) ?? 0) + 1);
    say(`${name} values without a code: ${unmapped.size}${unmapped.size ? ` (${[...unmapped].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([q, n]) => `${q} ${n}`).join(', ')})` : ''}`);
  }
  const byCountry = new Map<string, number>();
  for (const code of films.flatMap((f) => f.c ?? [])) if (!isUnmapped(code)) byCountry.set(code, (byCountry.get(code) ?? 0) + 1);
  say(`films per country, the ten most: ${[...byCountry].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([code, n]) => `${countryName(code)} ${n.toLocaleString('en-US')}`).join(', ')}`);
}

/** How much of the catalogue has a kind that its ranking genres lack. */
async function kindsReport(db: Db, say: (line: string) => void): Promise<void> {
  const k = await kindsCoverage(db);
  say(`films with a kind their genres lack: ${pct(k.wider, k.films)}; animation ${k.added_animation}, romance ${k.added_romance}, horror ${k.added_horror}, comedy ${k.added_comedy}; films never asked: ${k.not_asked}`);
}

/** The measure behind "less widely known": who is over the bound, and what stands at it. */
async function fameReport(db: Db, say: (line: string) => void): Promise<void> {
  const { rows } = await db.execute<{ over: number; none: number; films: number; bound: number | null }>(sql`
    select count(*) filter (where pop_pct > ${LESS_KNOWN_MAX})::int as over, count(*) filter (where pop_pct is null)::int as none, count(*)::int as films,
      max(pop_pct) filter (where pop_pct <= ${LESS_KNOWN_MAX})::float8 as bound from film`);
  const { over, none, films, bound } = rows[0]!;
  const at = (await db.execute<{ links: number; n: number }>(sql`select sitelinks as links, count(*)::int as n from film where pop_pct = (select max(pop_pct) from film where pop_pct <= ${LESS_KNOWN_MAX}) group by sitelinks order by sitelinks`)).rows;
  say(`less widely known (pop_pct <= ${LESS_KNOWN_MAX}): ${pct(over, films)} are over it, ${none} have no value; the highest value within it is ${bound?.toFixed(4) ?? 'none'}, held by ${at.map((r) => `${r.n} films with ${r.links} links`).join(' and ')}`);
  const known = (await db.execute<{ title: string; year: number | null; pop: number | null; links: number }>(sql`select title, year, pop_pct::float8 as pop, sitelinks as links from film where id = any(${`{${NAMED_FAME.join(',')}}`}::text[]) order by year`)).rows;
  say(`pop_pct of named films: ${known.map((f) => `${f.title} (${f.year}) ${f.pop?.toFixed(3) ?? 'no value'}, ${f.links} links`).join('; ')}`);
}

export async function catalogReport(db: Db, say: (line: string) => void): Promise<void> {
  const cat = await loadEvalCatalog(db);
  const films = cat.films;
  const withMood = films.filter((c) => c.mood);
  const n = withMood.length;
  const tagged = withMood.filter((c) => c.mood!.family != null);
  say(`films ${films.length.toLocaleString('en-US')}, with a mood row ${n.toLocaleString('en-US')}, tagged ${pct(tagged.length, films.length)}; catalogue ${cat.catalogVersion}`);
  const missing = NAMED_TITLES.filter(([id]) => !cat.byId.has(id));
  say(`named titles present: ${NAMED_TITLES.length - missing.length} of ${NAMED_TITLES.length}${missing.length ? `; missing ${missing.map(([id, t, y]) => `${t} (${y}) ${id}`).join(', ')}` : ''}`);

  // B2, F4: thresholds that read the axes.
  for (const a of ['tone', 'pace', 'intensity', 'complexity'] as const) {
    const counts = [0, 0, 0, 0, 0];
    for (const c of withMood) counts[level(c.mood!.axes[a]) - 1]!++;
    say(`levels ${a}: ${counts.map((x, k) => `${k + 1}: ${x.toLocaleString('en-US')}`).join(', ')}`);
  }
  const count = (p: (c: Candidate) => boolean) => withMood.filter(p).length;
  const I = (c: Candidate) => level(c.mood!.axes.intensity);
  const T = (c: Candidate) => level(c.mood!.axes.tone);
  const P = (c: Candidate) => level(c.mood!.axes.pace);
  say(`ceiling gentle (intensity <= 2): ${pct(count((c) => I(c) <= 2), n)}`);
  say(`ceiling some tension (intensity <= 4): ${pct(count((c) => I(c) <= 4), n)}`);
  say(`family axis cut (tone and intensity below ${FAMILY_AXIS_BELOW}, levels <= 3): ${pct(count((c) => T(c) <= 3 && I(c) <= 3), n)}`);
  const family = films.filter(familyFilm);
  say(`familyFilm, whole rule: ${pct(family.length, films.length)}`);
  const unrated = films.filter((c) => c.minAge == null);
  say(`teen rule, unrated films at 13: ${pct(unrated.filter((c) => teenOk(c, 13)).length, unrated.length)} of ${unrated.length.toLocaleString('en-US')}`);
  say(`text bounds: slow (pace <= 3) ${pct(count((c) => P(c) <= 3), n)}; fast (pace >= 3) ${pct(count((c) => P(c) >= 3), n)}; not dark (tone <= 3) ${pct(count((c) => T(c) <= 3), n)}`);
  say(`stored family_ok: ${pct(count((c) => c.mood!.familyOk), n)}`);
  say(
    `reason line "Fits" (axisMatch >= ${MOOD_MATCH_MIN}): ${MOODS.map((m) => {
      const target = normalisePoint(m.target);
      return `${m.id} ${((100 * count((c) => axisMatch(c.mood!.axes, target) >= MOOD_MATCH_MIN)) / Math.max(n, 1)).toFixed(1)}%`;
    }).join(', ')}`,
  );
  const centroids = await db.execute<{ mood_id: string; n_films: number }>(sql`select mood_id, n_films from mood_centroid order by mood_id`);
  say(`films per mood centroid: ${centroids.rows.map((r) => `${r.mood_id} ${r.n_films.toLocaleString('en-US')}`).join(', ')}`);

  // B7: era of the bare moods; B6: the kids pool.
  const profile = buildProfile([], new Map());
  const top = async (moodId: MoodId, company: 'solo' | 'kids', k = 10) => {
    return (await recommend({ request: { moodId, company, k }, profile, catalogVersion: cat.catalogVersion }, { source: cat.source, weights: DEFAULT_WEIGHTS })).items.map((i) => cat.byId.get(i.filmId)!);
  };
  const shares = (years: number[]) => BANDS.map((b) => `${b} ${(years.filter((y) => bandOf(y) === b).length / Math.max(years.length, 1)).toFixed(2)}`).join(', ');
  const top5: number[] = [];
  const top10: number[] = [];
  const perMood: string[] = [];
  const old: string[] = [];
  const oneBand: string[] = [];
  for (const m of MOODS) {
    const years = (await top(m.id, 'solo')).map((c) => c.year ?? 0);
    top5.push(...years.slice(0, 5));
    top10.push(...years);
    perMood.push(`${m.id} ${median(years.slice(0, 5))} [${years.slice(0, 5).join(', ')}]`);
    if (years.slice(0, 5).filter((y) => y <= 1969).length >= 3) old.push(m.id);
    if (BANDS.some((b) => years.slice(0, 5).filter((y) => bandOf(y) === b).length >= 3)) oneBand.push(m.id);
  }
  say(`bare moods, top 5: median year ${median(top5)}; bands ${shares(top5)}`);
  say(`bare moods, top 10: median year ${median(top10)}; bands ${shares(top10)}`);
  say(`bare moods per mood, top 5: ${perMood.join('; ')}`);
  say(`moods with 3+ of 5 before 1970: ${old.length} (${old.join(', ')}); with 3+ of 5 in one band: ${oneBand.length} (${oneBand.join(', ')})`);

  const gOnly = family.filter((c) => c.minAge === G_MIN_AGE && !c.genres.includes(FAMILY_GENRE) && !c.genres.includes(ANIMATION_FORMAT)).length;
  const animatedPg = family.filter((c) => c.genres.includes(ANIMATION_FORMAT) && !c.genres.includes(FAMILY_GENRE) && c.minAge !== G_MIN_AGE).length;
  say(`kids pool (familyFilm): ${family.length}; through a G rating alone ${gOnly}; animated and PG without a family bucket ${animatedPg}`);
  const kids: string[] = [];
  for (const m of MOODS) {
    const picks = await top(m.id, 'kids');
    const fit5 = picks.slice(0, 5).reduce((s, c) => s + (c.mood?.fits[m.id] ?? 0), 0) / Math.max(1, Math.min(5, picks.length));
    kids.push(`${m.id} ${family.filter((c) => (c.mood?.fits[m.id] ?? 0) >= KIDS_POOL_FIT).length}, picks ${picks.length}, fit of top 5 ${fit5.toFixed(3)}`);
  }
  say(`kids pool per mood (fit >= ${KIDS_POOL_FIT}; With-kids picks of 10; mean fit of the top 5): ${kids.join('; ')}`);
  if (tagged.length > 0) {
    const vetoed = tagged.filter((c) => c.mood!.family && c.genres.some((g) => NOT_FOR_CHILDREN_GENRES.includes(g)));
    const ids = vetoed.map((c) => c.id);
    const titles = (await db.execute<{ title: string; year: number | null }>(sql`select title, year from film where id = any(${`{${ids.join(',')}}`}::text[]) order by title`)).rows;
    say(`family-tagged films the horror or war veto removes: ${vetoed.length}${vetoed.length ? ` (${titles.map((t) => `${t.title} (${t.year})`).join(', ')})` : ''}`);
  }
  await originReport(db, say);
  await kindsReport(db, say);
  await fameReport(db, say);
}

async function main() {
  const { values } = parseArgs({ options: { dir: { type: 'string' } } });
  const { db, close } = await openDb(values.dir ? `pglite:${values.dir}` : undefined);
  try {
    await catalogReport(db, (line) => console.log(line));
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
