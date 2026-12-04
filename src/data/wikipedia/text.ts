import { createHash } from 'node:crypto';
import { inArray, sql } from 'drizzle-orm';
import { isMain, runCli } from '../../cli.ts';
import { openDb, urlFromArgs, type Db } from '../../db/client.ts';
import { film, filmText, genre, person, type TextQuality } from '../../db/schema.ts';
import { excludedSet } from '../../db/upsert.ts';
import { fmt, noStep, progress, writeStep } from '../setup-state.ts';
import { byQid } from '../wikidata/queries.ts';
import { TITLES_PER_REQUEST, type WikipediaClient } from './client.ts';

export const STEP = 'text';
/** A lead with at least this many words makes the text `full`. */
export const FULL_LEAD_WORDS = 60;
export const FULL_SHARE_GATE = 0.85;

export interface TextFacts {
  title: string;
  year: number | null;
  description: string | null;
  genres: string[];
  directors: string[];
}

export const wordCount = (s: string) => (s.trim() === '' ? 0 : s.trim().split(/\s+/).length);
export const textHash = (s: string) => createHash('sha256').update(s).digest('hex');

/** Plain-text lead with citation markers, empty brackets and doubled spaces removed. */
export function cleanLead(extract: string): string {
  return extract
    .replace(/\[(?:\d+|[a-z]|citation needed|note \d+|nb \d+)\]/gi, '')
    .replace(/\(\s*[;,]\s*/g, '(')
    .replace(/\(\s*\)/g, '')
    .split(/\n+/)
    .map((p) => p.replace(/\s+/g, ' ').replace(/\s+([,.;:!?)])/g, '$1').trim())
    .filter((p) => p !== '')
    .join(' ');
}

const ABBREVIATION = /(?:^|\s)(?:[A-Z]|Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|No|U\.S|U\.K)\.$/;

/** The first `n` sentences of a cleaned lead, for display. */
export function leadExcerpt(lead: string, n = 2): string {
  const sentences: string[] = [];
  let start = 0;
  for (const m of lead.matchAll(/[.!?]["”')]?\s+(?=[A-Z0-9"“'(])/g)) {
    const end = m.index + m[0].trimEnd().length;
    if (ABBREVIATION.test(lead.slice(start, end))) continue;
    sentences.push(lead.slice(start, end).trim());
    start = m.index + m[0].length;
    if (sentences.length === n) return sentences.join(' ');
  }
  sentences.push(lead.slice(start).trim());
  return sentences.slice(0, n).join(' ');
}

const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** Words of the plot section kept in the model text; with the fact line it stays under 512 tokens. */
export const PLOT_WORDS = 250;

/** The first `n` words of a text, ending at the last full sentence when one ends after half of them. */
export function cutWords(text: string, n: number): string {
  const ws = text.replace(/\s+/g, ' ').trim().split(' ');
  if (ws.length <= n) return ws.join(' ');
  const cut = ws.slice(0, n).join(' ');
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > cut.length / 2 ? cut.slice(0, end + 1) : cut;
}

/**
 * The model input: `{title} ({year}). {description}. Genres: {genres}. Directed by
 * {directors}.`, then what the film is about: the first `PLOT_WORDS` words of the article's
 * plot section, or the lead when the article has no plot section. The lead describes
 * production, cast and awards more than the story, so films with the same kind of acclaim
 * looked alike. Empty parts are left out. `plotWords` raises the plot cap (the plot-only tagging retry
 * passes `Infinity`: the whole plot section).
 */
export function modelText(facts: TextFacts, lead: string | null, plot: string | null = null, plotWords = PLOT_WORDS): string {
  const parts = [sentence(facts.year != null ? `${facts.title} (${facts.year})` : facts.title)];
  if (facts.description) parts.push(sentence(facts.description.charAt(0).toUpperCase() + facts.description.slice(1)));
  if (facts.genres.length > 0) parts.push(`Genres: ${facts.genres.join(', ')}.`);
  if (facts.directors.length > 0) parts.push(`Directed by ${facts.directors.join(', ')}.`);
  const about = plot ? cutWords(cleanLead(plot), plotWords) : lead;
  if (about) parts.push(about);
  return parts.join(' ');
}

export function textQualityOf(facts: TextFacts, lead: string | null, plot: string | null = null): TextQuality {
  if ((plot && wordCount(plot) >= FULL_LEAD_WORDS) || (lead && wordCount(lead) >= FULL_LEAD_WORDS)) return 'full';
  return lead || facts.description || facts.genres.length > 0 || facts.directors.length > 0 ? 'thin' : 'none';
}

export interface TextResult {
  films: number;
  full: number;
  thin: number;
  none: number;
  /** Films whose model text holds the plot section. */
  withPlot: number;
  seconds: number;
}

/**
 * Fetches the English lead of every film and stores its model text and display excerpt. Plot
 * sections come from the cache the `plot` step fills; a film without one keeps its lead.
 * With `ids`, only those films are written and the setup step record is left as it is.
 */
export async function buildText(
  db: Db,
  client: WikipediaClient,
  opts: { log?: (l: string) => void; now?: () => Date; ids?: readonly string[] } = {},
): Promise<TextResult> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? (() => new Date());
  const started = Date.now();
  const step = opts.ids ? noStep : writeStep;
  await step(db, STEP, 'running');

  const films = (
    await db
      .select({
        id: film.id,
        title: film.title,
        year: film.year,
        description: film.description,
        enwikiTitle: film.enwikiTitle,
        genreQids: film.genreQids,
        directorQids: film.directorQids,
      })
      .from(film)
      .where(opts.ids ? inArray(film.id, [...opts.ids]) : undefined)
  ).sort((a, b) => byQid(a.id, b.id));
  const genreLabels = new Map((await db.select({ id: genre.id, label: genre.label }).from(genre)).map((g) => [g.id, g.label]));
  const personNames = new Map((await db.select().from(person)).map((p) => [p.id, p.name]));

  const counts = { full: 0, thin: 0, none: 0 };
  let withPlot = 0;
  for (let i = 0; i < films.length; i += TITLES_PER_REQUEST) {
    const batch = films.slice(i, i + TITLES_PER_REQUEST);
    const titled = batch.filter((f) => f.enwikiTitle);
    const leads = new Map((await (titled.length ? client.leads(titled.map((f) => f.enwikiTitle!)) : [])).map((l) => [l.title, l]));
    const plots = new Map<string, string>();
    for (const f of titled) {
      const p = await client.plot(f.enwikiTitle!, { cacheOnly: true });
      if (p?.plot) plots.set(f.id, p.plot);
    }
    const rows = batch.map((f) => {
      const facts: TextFacts = {
        title: f.title,
        year: f.year,
        description: f.description,
        genres: f.genreQids.flatMap((q) => genreLabels.get(q) ?? []),
        directors: f.directorQids.flatMap((q) => personNames.get(q) ?? []),
      };
      const l = f.enwikiTitle ? leads.get(f.enwikiTitle) : undefined;
      const lead = l?.extract ? cleanLead(l.extract) || null : null;
      const plot = plots.get(f.id) ?? null;
      const text = modelText(facts, lead, plot);
      const quality = textQualityOf(facts, lead, plot);
      counts[quality]++;
      if (plot) withPlot++;
      return {
        filmId: f.id,
        textEn: text,
        leadExcerpt: lead ? leadExcerpt(lead) : null,
        wordCount: wordCount(text),
        textQuality: quality,
        wpRevid: l?.revid ?? null,
        textHash: textHash(text),
        fetchedAt: now(),
      };
    });
    if (rows.length > 0) {
      await db
        .insert(filmText)
        .values(rows)
        .onConflictDoUpdate({
          target: filmText.filmId,
          set: excludedSet(filmText, ['textEn', 'leadExcerpt', 'wordCount', 'textQuality', 'wpRevid', 'textHash', 'fetchedAt']),
        });
    }
    const done = Math.min(i + TITLES_PER_REQUEST, films.length);
    if (done >= 200 && (done % 1000 < TITLES_PER_REQUEST || done === films.length)) log(progress('text', done, films.length, started));
    if (done % 1000 < TITLES_PER_REQUEST) await step(db, STEP, 'running', { cursor: { done } });
  }

  const seconds = (Date.now() - started) / 1000;
  const fullPct = films.length ? Math.round((1000 * counts.full) / films.length) / 10 : 0;
  await step(db, STEP, 'done', {
    counts: { films: films.length, ...counts, with_plot: withPlot, full_pct: fullPct, requests: client.stats.requests, cached: client.stats.cacheHits, seconds: Math.round(seconds) },
  });
  log(`text: ${films.length} films, ${counts.full} full (${fullPct}%), ${counts.thin} thin, ${counts.none} none, ${withPlot} with a plot section in ${fmt(seconds)}`);
  return { films: films.length, ...counts, withPlot, seconds };
}

/** `full >= 85%` check over the stored texts. */
export async function textReport(db: Db): Promise<{ ok: boolean; lines: string[] }> {
  const res = await db.execute<{ films: number; texts: number; full: number; thin: number; none: number }>(sql`
    select (select count(*) from film)::int as films, count(*)::int as texts,
      count(*) filter (where text_quality = 'full')::int as full,
      count(*) filter (where text_quality = 'thin')::int as thin,
      count(*) filter (where text_quality = 'none')::int as none
    from film_text`);
  const c = res.rows[0]!;
  const share = c.films > 0 ? c.full / c.films : 0;
  const ok = share >= FULL_SHARE_GATE && c.texts === c.films;
  return {
    ok,
    lines: [
      `texts: ${c.texts}/${c.films} films`,
      `full ${c.full}, thin ${c.thin}, none ${c.none}`,
      `full >= ${FULL_SHARE_GATE * 100}%: ${ok ? 'OK' : 'FAIL'} (${(share * 100).toFixed(1)}%)`,
    ],
  };
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const { db, close } = await openDb(urlFromArgs(process.argv));
    try {
      const r = await textReport(db);
      for (const l of r.lines) console.log(l);
      if (!r.ok) process.exitCode = 1;
    } finally {
      await close();
    }
  });
}
