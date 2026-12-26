import { describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, QUERY_PREFIX, type Embedder } from '../../data/embed/model.ts';
import { readFixture } from '../../db/load-fixture.ts';
import { MOODS } from '../../engine/moods.ts';
import { kidsPhrase } from '../kids-words.ts';
import { negationScopes, outsideNegations } from '../negation-scope.ts';
import { parseText, type ParsedText } from '../parse-text.ts';
import { buildIndex } from '../search.ts';
import { textNames } from '../text-names.ts';

const fixture = readFixture();
const names = textNames(
  buildIndex(
    fixture.map((f) => ({ id: f.id, kind: 'film' as const, title: f.title, year: f.year, sitelinks: f.sitelinks, embedded: true, hidden: false })),
    fixture.flatMap((f) => f.directors.map((name, i) => ({ personId: f.director_qids[i]!, name, filmId: f.id, role: 'director' as const }))),
  ),
);
const embedded: string[] = [];
/** Every text is nearest to the cozy mood, so a mood cue that is read always sets a mood. */
const embedder: Embedder = {
  model: 'stub',
  dim: EMBEDDING_DIM,
  embed: async (texts) => {
    if (texts.length === 1) embedded.push(texts[0]!.replace(QUERY_PREFIX, ''));
    return texts.map((t) => {
      const v = new Float32Array(EMBEDDING_DIM);
      const prompt = MOODS.findIndex((m) => m.prompts.some((p) => t === QUERY_PREFIX + p));
      v[prompt >= 0 ? prompt : MOODS.findIndex((m) => m.id === 'cozy')] = 1;
      return v;
    });
  },
};
const read = (text: string) => parseText(text, { embedder, names });

/** Every way to refuse: those a rule reads, and those it only keeps apart. */
const HEADS = [
  ...['no', 'not', 'nothing', 'never', 'without', 'without any', 'except', 'except for', 'excluding', 'none of', 'nobody', 'neither', 'nor', 'minus', 'cannot watch'],
  ...['not a', 'not too', 'not very', 'not really', 'not into', 'not like', 'nothing like', 'nothing with', 'nothing by', 'not by', 'not from', 'not in', 'not about', 'not for', 'never again', 'no more', 'no films with', 'no films by', 'nothing from', 'nothing too'],
  ...["I don't want", 'I do not want', 'I dont want', "I don't like", "I don't feel like", "I don't need", "don't show me", "please don't give me", "I didn't enjoy", "I wouldn't watch", "I can't stand", "I won't watch", "it shouldn't be", "it isn't", "we aren't after"],
  ...["I'm not in the mood for", 'not in the mood for', 'I am not up for', "I'm not keen on", 'not exactly', 'definitely not', 'rather not', 'I would rather not see'],
  ...['I hate', 'I really dislike', 'avoid', 'avoiding', 'skip', 'anything but', 'everything but', 'other than', 'rather than', 'instead of', 'apart from', 'aside from', 'tired of', 'sick of', 'fed up with', 'bored of', 'free of', 'steer clear of', 'stay away from', 'leave out', 'rule out'],
];

/** The words that set a condition, and the item a refusal of them may set. */
const WORDS: Array<{ kind: string; word: string; out?: string }> = [
  { kind: 'genre', word: 'horror', out: 'not_scary' },
  { kind: 'genre', word: 'thrillers', out: 'genre_out:thriller' },
  { kind: 'genre', word: 'romantic comedies', out: 'genre_out:romance' },
  { kind: 'genre', word: 'documentaries', out: 'genre_out:documentary' },
  { kind: 'country', word: 'from Japan', out: 'country_out:JP' },
  { kind: 'country', word: 'films from Japan', out: 'country_out:JP' },
  { kind: 'nationality', word: 'Japanese films', out: 'country_out:JP' },
  { kind: 'nationality', word: 'an American film', out: 'country_out:US' },
  { kind: 'language', word: 'in French', out: 'language_out:fr' },
  { kind: 'language', word: 'French-language films', out: 'language_out:fr' },
  { kind: 'person', word: 'Alfred Hitchcock' },
  { kind: 'person', word: 'by Alfred Hitchcock' },
  { kind: 'person', word: 'films directed by Denis Villeneuve' },
  { kind: 'title', word: 'like Arrival' },
  { kind: 'title', word: 'films like Rear Window' },
  { kind: 'title', word: 'similar to Taxi Driver' },
  { kind: 'length', word: 'under 90 minutes' },
  { kind: 'length', word: 'something short' },
  { kind: 'length', word: 'under two hours' },
  { kind: 'mood', word: 'cozy' },
  { kind: 'mood', word: 'sad', out: 'not_dark' },
  { kind: 'mood', word: 'slow' },
  { kind: 'mood', word: 'fast-paced' },
  { kind: 'fame', word: 'hidden gems' },
  { kind: 'date', word: 'new films' },
  { kind: 'date', word: 'films from 2019' },
  { kind: 'date', word: '80s films' },
  { kind: 'company', word: 'for the kids' },
];

/** Where the refusal stands. `wish` is the text around it, which must read as if it stood alone. */
const FRAMES: Array<{ wish: string; text: (refusal: (word: string) => string, word: string) => string }> = [
  { wish: '', text: (no, w) => no(w) },
  { wish: 'a war film', text: (no, w) => `a war film, ${no(w)}` },
  { wish: 'a war film', text: (no, w) => `${no(w)}, a war film` },
  { wish: 'a war film', text: (no, w) => `a war film but ${no(w)}` },
  { wish: 'a war film', text: (no, w) => `${no(w)} but a war film` },
  { wish: 'a war film', text: (no, w) => `a war film; ${no(w)}. ` },
  { wish: '', text: (no, w) => `${no('westerns')} or ${w}` },
  { wish: '', text: (no, w) => `${no(w)} or psychological thrillers` },
  { wish: '', text: (no, w) => `${no('gloomy')}, strange or ${w}` },
  { wish: '', text: (no, w) => `${no('psychological')} ${w}` },
  { wish: '', text: (no, w) => no(`anything that's ${w}`) },
  { wish: '', text: (no, w) => no(`films that are ${w}`) },
  { wish: 'a war film', text: (no, w) => `a war film, ${no(`in the mood for ${w}`)}` },
];

/** What a reading asks for: everything but what it leaves out, and what it leaves out by a bound. */
function asked({ request, conditions = [], ...r }: ParsedText) {
  return {
    fields: { ...request, queryVector: undefined, withoutGenres: undefined, origins: undefined, axisBounds: undefined },
    items: conditions.filter((c) => !c.kind.endsWith('_out')).map((c) => c.id),
    applied: (r.applied ?? []).filter((w) => !w.startsWith('not_')),
    recency: r.recency,
    person: r.person?.name,
    series: r.series,
    altTitle: r.altTitle,
    didYouMean: r.didYouMean,
  };
}

describe('a word inside a negation', () => {
  it.each(FRAMES.map((frame, i) => [frame.text((w) => `NO ${w}`, 'WORD'), i] as const))('asks for nothing in "%s"', async (_, i) => {
    const frame = FRAMES[i]!;
    const alone = frame.wish ? asked(await read(frame.wish)) : asked(await read('something'));
    const wrong: string[] = [];
    for (const head of HEADS) {
      for (const { word, out } of WORDS) {
        const text = frame.text((w) => `${head} ${w}`, word);
        embedded.length = 0;
        const r = await read(text);
        if (JSON.stringify(asked(r)) !== JSON.stringify(alone)) wrong.push(`${text} => ${JSON.stringify(asked(r))}`);
        const refused = out != null && ((r.conditions ?? []).some((c) => c.id === out) || (r.applied as string[] | undefined)?.includes(out));
        const named = [...(r.unused ?? []), ...(r.dropped ?? []).map((d) => d.phrase)].join(' | ');
        const content = word.split(/\s+/).at(-1)!;
        if (!refused && !named.includes(content)) wrong.push(`${text} => says nothing about "${word}", only "${named}"`);
        if ([r.wish ?? text, ...embedded].some((t) => t.includes(word))) wrong.push(`${text} => gives the words on: ${r.wish ?? text}`);
      }
    }
    expect(wrong.slice(0, 25)).toEqual([]);
  });

  it('is counted, so that a change of the lists above is seen', () => {
    expect(HEADS.length * WORDS.length * FRAMES.length).toBe(28_756);
  });
});

describe('the scope of a negation', () => {
  const refused = (text: string) => negationScopes(text).map(([from, to]) => text.slice(from, to));

  it.each([
    ['a war film, not a slow Japanese one, please', ['not a slow Japanese one']],
    ['no westerns, dark thrillers or horror, a comedy', ['no westerns, dark thrillers or horror']],
    ['not by J.J. Abrams or Mr. Hitchcock. A comedy', ['not by J.J. Abrams or Mr. Hitchcock']],
    ["it's not over 1,5 hours but funny", ["it's not over 1,5 hours"]],
    ['why not a comedy', []],
  ])('goes to the end of the clause in "%s"', (text, spans) => {
    expect(refused(text)).toEqual(spans);
  });

  // The registered rows that narrow a scope. Nothing else does.
  it.each([
    ['a not too scary Japanese thriller', ['not too scary']],
    ['something not scary from Japan', ['not scary']],
    ['something not scary under 90 minutes', ['not scary']],
    ['a comedy no longer than 90 minutes from Japan', ['no longer than 90 minutes']],
    ['a non-American comedy', ['non-American']],
    ['a horror-free evening', ['horror-free']],
    ['a non-stop thriller', []],
  ])('is narrowed by a registered form in "%s"', (text, spans) => {
    expect(refused(text)).toEqual(spans);
  });

  it('leaves the rest of the text in its place', () => {
    expect(outsideNegations('a comedy, no horror, please')).toBe('a comedy,          , please');
  });

  it.each(["I don't want a film without horror", 'no non-American films', 'never avoid horror', 'nothing that is slow and without horror'])('a refusal inside another refuses nothing: "%s"', async (text) => {
    const r = await read(text);
    expect(r.conditions ?? []).toEqual([]);
    expect(r.applied ?? []).toEqual([]);
    expect([...(r.unused ?? []), ...(r.dropped ?? []).map((d) => d.phrase)].join(' ')).toMatch(/horror|American/);
  });

  it('two refusals of one list both hold', async () => {
    const r = await read('no westerns and no musicals');
    expect(r.request.withoutGenres?.slice().sort()).toEqual(['music', 'western']);
  });

  it('a refused company is no company', () => {
    expect(kidsPhrase('not for the kids')).toBeNull();
    expect(kidsPhrase('no horror, for the kids')?.[0]).toBe('for the kids');
  });
});
