import { describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, QUERY_PREFIX, type Embedder } from '../../data/embed/model.ts';
import { MOODS } from '../../engine/moods.ts';
import type { MoodId } from '../../engine/types.ts';
import { otherWords, parseText, readEra, readFeel, readNegations, TEXT_AXIS_BOUND, withReleaseBound } from '../parse-text.ts';
import { buildIndex, queryIndex, type CreditRow, type TitleRow } from '../search.ts';
import { NO_NAMES, textNames } from '../text-names.ts';

/**
 * Embeds each mood prompt to its own unit vector and every other text to the vector of `asked`,
 * so the nearest mood of any text is `asked` by a clear margin.
 */
const moodEmbedder = (asked: MoodId): Embedder => ({
  model: 'stub',
  dim: EMBEDDING_DIM,
  async embed(texts) {
    return texts.map((t) => {
      const prompt = MOODS.findIndex((m) => m.prompts.some((p) => t === QUERY_PREFIX + p));
      const v = new Float32Array(EMBEDDING_DIM);
      v[prompt >= 0 ? prompt : MOODS.findIndex((m) => m.id === asked)] = 1;
      return v;
    });
  },
});
const parse = (text: string, asked: MoodId = 'cozy') => parseText(text, { embedder: moodEmbedder(asked), names: NO_NAMES });

describe('the word list', () => {
  it('bounds the pace on "slow", "slow-burn" and "fast-paced", next to the pace target', async () => {
    expect(await parse('a slow-burn thriller')).toMatchObject({ applied: ['slow'], request: { axisBounds: { pace: { max: TEXT_AXIS_BOUND } }, axisTarget: { pace: 0.25 } } });
    expect(await parse('something slow')).toMatchObject({ applied: ['slow'], request: { axisBounds: { pace: { max: 0.5 } }, axisTarget: { pace: 0 } } });
    expect(await parse('a slow burn')).toMatchObject({ applied: ['slow'], request: { axisTarget: { pace: 0 } } });
    expect(await parse('a fast-paced film')).toMatchObject({ applied: ['fast'], request: { axisBounds: { pace: { min: 0.5 } }, axisTarget: { pace: 1 } } });
    expect(await parse('a fast paced film')).toMatchObject({ applied: ['fast'] });
    expect((await parse('something fast')).applied).toBeUndefined();
    expect((await parse('a quiet film')).request.axisBounds).toBeUndefined();
  });

  it('reads "short" and, without a seed, "shorter" as a short film', async () => {
    expect((await parse('something short')).request.maxRuntimeMin).toBe(100);
    expect((await parse('something shorter')).request.maxRuntimeMin).toBe(100);
    expect((await parse('something shorter, under 90 minutes')).request.maxRuntimeMin).toBe(90);
  });

  it('reads "lighter", "darker" and "faster" without a seed as feel words, and drops "newer"', async () => {
    expect(await parse('something lighter')).toMatchObject({ request: { axisTarget: { tone: 0 } } });
    expect((await parse('something lighter')).applied).toBeUndefined();
    expect((await parse('something darker')).request.axisTarget).toEqual({ tone: 1 });
    expect((await parse('something faster')).request.axisTarget).toEqual({ pace: 1 });
    expect((await parse('something newer')).dropped).toEqual([{ phrase: 'newer', reason: 'needs_film' }]);
  });

  it('bounds the tone on a negated dark word: the word sets no target and is no mood cue', async () => {
    const r = await parse('rainy Sunday, melancholic, not depressing');
    expect(r.applied).toEqual(['not_dark']);
    expect(r.request.axisBounds).toEqual({ tone: { max: 0.5 } });
    expect(r.request.axisTarget!.tone).toBeLessThanOrEqual(0.5);
    expect(r.rest).toBe('rainy Sunday, melancholic');
    expect(await parse('nothing too dark')).toMatchObject({ applied: ['not_dark'], rest: '' });
    for (const text of ['not sad', 'no bleak films', 'never grim', 'not so gloomy', 'without a dark ending']) expect((await parse(text)).applied, text).toEqual(['not_dark']);
    expect((await parse('nothing too dark', 'dark_gritty')).request.moodId).toBeUndefined();
  });

  it('leaves horror out on a negated scary word, and the word names no genre', async () => {
    for (const text of ['not scary', 'no horror please', 'nothing too creepy', 'without anything frightening', 'never spooky']) {
      const r = await parse(text, 'scary');
      if (text.includes('anything')) {
        expect(r.applied, text).toBeUndefined();
        continue;
      }
      expect(r.applied, text).toEqual(['not_scary']);
      expect(r.request.withoutGenres, text).toEqual(['horror']);
      expect(r.request.genres, text).toBeUndefined();
      expect(r.request.namedGenres, text).toBeUndefined();
      expect(r.request.moodId, text).toBeUndefined();
    }
  });

  it('drops any other negated feel word as not supported', async () => {
    expect(await parse('not violent')).toMatchObject({ dropped: [{ phrase: 'not violent', reason: 'not_supported' }], rest: '' });
    expect(readNegations('a thriller, not too slow').dropped).toEqual([{ phrase: 'not too slow', reason: 'not_supported' }]);
    expect(readNegations('not tonight').dropped).toEqual([]);
    expect(readNegations('not tonight').genres).toEqual([]);
  });

  it('leaves a negated genre out of the request: the word names no genre and filters nothing', async () => {
    const cases: Array<[string, string[]]> = [
      ['no horror', ['horror']],
      ['not a horror film', ['horror']],
      ['not a western', ['western']],
      ['without musicals', ['music']],
      ['no musicals', ['music']],
      ['no romance', ['romance']],
      ['nothing romantic', ['romance']],
      ['not a comedy', ['comedy']],
      ['not a romcom', ['romance']],
      ['no romcoms', ['romance']],
      ['no rom-coms', ['romance']],
      ['not a romantic comedy', ['romance']],
    ];
    for (const [text, without] of cases) {
      const r = await parse(text);
      expect(r.request.withoutGenres, text).toEqual(without);
      expect(r.request.genres, text).toBeUndefined();
      expect(r.request.namedGenres, text).toBeUndefined();
      expect(r.dropped, text).toBeUndefined();
    }
  });

  it('keeps the genres a text asks for next to the ones it leaves out', async () => {
    const funny = await parse('something funny, not a romcom, under 100 minutes', 'funny');
    expect(funny.request).toMatchObject({ genres: ['comedy'], namedGenres: ['comedy'], withoutGenres: ['romance'], maxRuntimeMin: 100 });
    expect(funny.rest).toBe('something funny,');
    expect((await parse('a comedy, not a romantic comedy')).request).toMatchObject({ genres: ['comedy'], withoutGenres: ['romance'] });
    expect((await parse('a thriller, no horror')).request).toMatchObject({ genres: ['thriller'], withoutGenres: ['horror'] });
    // The same genre asked and negated: the ask wins, and the negation is a conflict with it.
    const both = await parse('a funny film, not a comedy');
    expect(both.request.genres).toEqual(['comedy']);
    expect(both.request.withoutGenres).toBeUndefined();
    expect(both.dropped).toEqual([{ phrase: 'not a comedy', reason: 'conflict', with: 'funny' }]);
  });

  it('keeps the earlier of two feel words that pull one axis apart, and drops the later one', async () => {
    const r = await parse('a light but dark comedy');
    expect(r.request.axisTarget).toEqual({ tone: 0 });
    expect(r.dropped).toEqual([{ phrase: 'dark', reason: 'conflict', with: 'light' }]);
    expect(readFeel('a dark but light film')).toMatchObject({ axes: { tone: 1 }, dropped: [{ phrase: 'light', with: 'dark' }] });
    expect(readFeel('slow, then fast-paced')).toMatchObject({ axes: { pace: 0 }, applied: ['slow'], dropped: [{ phrase: 'fast-paced', with: 'slow' }] });
    expect(readFeel('sad and dark')).toEqual({ axes: { tone: 0.75, intensity: 1 }, applied: [], dropped: [] });
  });

  it('drops series words: picks are films', async () => {
    expect((await parse('a crime series')).dropped).toEqual([{ phrase: 'series', reason: 'series' }]);
    expect((await parse('a good tv show')).dropped).toEqual([{ phrase: 'tv show', reason: 'series' }]);
    expect((await parse('a british miniseries')).dropped).toEqual([{ phrase: 'miniseries', reason: 'series' }]);
  });

  it('reads a decade as years', async () => {
    const cases: Array<[string, number]> = [
      ['a 1970s thriller', 1970],
      ['something from the 80s', 1980],
      ["a '60s musical", 1960],
      ['nineties comedy', 1990],
      ['a 2000s drama', 2000],
      ['an 00s comedy', 2000],
      ['10s indie', 2010],
      ['the 2020s', 2020],
      ['the 1920s', 1920],
    ];
    for (const [text, from] of cases) expect((await parse(text)).request.years, text).toEqual({ from, to: from + 9 });
    for (const text of ['in my 20s', '1980', 'the 1980s1', 'twenties', 'top 10', 'a woman in her 30s', 'in his forties', 'their 60s']) expect(readEra(text), text).toBeNull();
  });

  it('reads "noir" as a topic, not a dark tone, and "sci fi" as science fiction', async () => {
    const noir = await parse('noir', 'dark_gritty');
    expect(noir.request.axisTarget).toBeUndefined();
    expect(noir.request.moodId).toBeUndefined();
    expect(noir.request.namesTopic).toBe(true);
    for (const text of ['sci fi movie', 'a sci-fi film', 'scifi']) expect((await parse(text)).request.genres, text).toEqual(['science_fiction']);
  });
});

describe('the mood rule', () => {
  it('keeps the nearest mood on a mood cue or a feel word', async () => {
    expect((await parse('something cozy')).request.moodId).toBe('cozy');
    expect((await parse('make me laugh', 'funny')).request.moodId).toBe('funny');
    expect((await parse('a feel-good film', 'feel_good')).request.moodId).toBe('feel_good');
    expect((await parse('slow and quiet', 'calm_beautiful')).request.moodId).toBe('calm_beautiful');
  });

  it('keeps no mood for a text with no cue and no genre', async () => {
    for (const text of ['Kubrick', 'Iranian new wave', 'dinosaurs', 'a black-and-white film noir']) expect((await parse(text, 'epic')).request.moodId, text).toBeUndefined();
  });

  it('keeps a mood next to named genres only when it stands for one of them', async () => {
    expect((await parse('a crime film', 'dark_gritty')).request.moodId).toBe('dark_gritty');
    expect((await parse('a gritty war movie', 'dark_gritty')).request.moodId).toBeUndefined();
  });

  it('keeps no mood on a seed request', async () => {
    const seeded = await parseText('like Arrival but set in space', { embedder: moodEmbedder('mind_bending'), names: { ...NO_NAMES, title: (t) => (t === 'Arrival' ? { kind: 'film', id: 'Q1', title: 'Arrival' } : null) } });
    expect(seeded.request.seed).toEqual({ filmId: 'Q1', modifiers: [] });
    expect(seeded.request.genres).toEqual(['science_fiction']);
    expect(seeded.request.moodId).toBeUndefined();
  });
});

describe('the words ranked by meaning', () => {
  it('marks a text whose words no rule reads', async () => {
    expect((await parse('a film about a lighthouse keeper')).semantic).toBe(true);
    expect((await parse('Iranian new wave')).semantic).toBe(true);
    for (const text of ['a dark, slow, complex film', 'a heist film with a clever twist', 'something cozy', 'a 1970s thriller', 'a crime series']) {
      expect((await parse(text)).semantic, text).toBeUndefined();
    }
    expect(otherWords('films by Andrei Tarkovsky')).toEqual(['andrei', 'tarkovsky']);
  });
});

describe('the seed phrase', () => {
  const titled = (title: string, id: string): TitleRow => ({ id, kind: 'film', title, sitelinks: 10, embedded: true, hidden: false });
  const names = textNames(
    buildIndex([titled('Home Alone', 'Q10'), titled('Home', 'Q11'), titled('The Big Short', 'Q12'), titled('The Big Sleep', 'Q13'), titled('Space Jam', 'Q14'), titled('Romance', 'Q15'), titled('Western', 'Q16')], []),
  );
  const parseTitled = (text: string) => parseText(text, { embedder: moodEmbedder('cozy'), names });

  it('takes the film the search lists first among films with equal titles', async () => {
    const ghost = (id: string, sitelinks: number, quality: number): TitleRow => ({ ...titled('Ghost in the Shell', id), sitelinks, quality });
    const index = buildIndex([ghost('Q20', 43, 0.5), ghost('Q21', 41, 0.8), ghost('Q22', 20, 0.9)], []);
    const { request } = await parseText('like Ghost in the Shell', { embedder: moodEmbedder('cozy'), names: textNames(index) });
    expect(request).toMatchObject({ seed: { filmId: 'Q21' } });
    expect(queryIndex(index, 'ghost in the shell', { limit: 8 })[0]?.id).toBe('Q21');
  });

  it('keeps a rule word inside a catalog title: no company, no runtime, the right film', async () => {
    expect((await parseTitled('like Home Alone')).request).toMatchObject({ seed: { filmId: 'Q10' } });
    expect((await parseTitled('like Home Alone')).request.company).toBeUndefined();
    expect((await parseTitled('like The Big Short')).request).toMatchObject({ seed: { filmId: 'Q12' } });
    expect((await parseTitled('like The Big Short')).request.maxRuntimeMin).toBeUndefined();
    expect((await parseTitled('like Home Alone with the kids')).request).toMatchObject({ company: 'kids', seed: { filmId: 'Q10' } });
  });

  it('reads the year after a seed title as part of the title, not as a release year', async () => {
    const dated = (id: string, title: string, year: number): TitleRow => ({ ...titled(title, id), year });
    const deps = { embedder: moodEmbedder('cozy'), names: textNames(buildIndex([dated('Q30', 'The Conversation', 1974), dated('Q31', 'Suspiria', 1977), dated('Q32', 'Suspiria', 2018)], [])) };
    const plain = await parseText('like The Conversation', deps);
    for (const text of ['like The Conversation (1974)', 'like The Conversation 1974', 'like the conversation (1974)']) {
      expect((await parseText(text, deps)).request, text).toEqual(plain.request);
    }
    expect(plain.request).toMatchObject({ seed: { filmId: 'Q30' } });
    expect((await parseText('like Suspiria (2018) but lighter', deps)).request).toMatchObject({ seed: { filmId: 'Q32', modifiers: ['lighter'] } });
  });

  it('starts no seed on "like" as a verb or on a phrase of genre and mood words only', async () => {
    for (const text of ["I'd like a romance", 'I would like a western', 'I feel like Romance', 'something like a western', 'like a cozy film']) {
      expect((await parseTitled(text)).request.seed, text).toBeUndefined();
    }
    expect((await parseTitled('something like a western')).request.genres).toEqual(['western']);
  });

  it('names no genre with a word of the seed title: it lifts no never genre', async () => {
    expect((await parseTitled('like Space Jam')).request.namedGenres).toBeUndefined();
    expect((await parseTitled('a space comedy like Space Jam')).request.namedGenres).toEqual(['comedy', 'science_fiction']);
  });
});

describe('a title typed alone', () => {
  const wages: TitleRow = { id: 'Q20', kind: 'film', title: 'The Wages of Fear', sitelinks: 40, embedded: true, hidden: false, altKeys: ['le salaire de la peur'] };
  const names = textNames(buildIndex([wages], []));
  const typed: string[] = [];
  const cozy = moodEmbedder('cozy');
  /** Records every embedded text. */
  const embedder: Embedder = {
    ...cozy,
    embed(texts) {
      typed.push(...texts);
      return cozy.embed(texts);
    },
  };
  const parseAlone = (text: string) => parseText(text, { embedder, names });

  it('reads a whole original or alternate title as the film’s own title', async () => {
    const english = await parseAlone('The Wages of Fear');
    typed.length = 0;
    const original = await parseAlone('Le Salaire de la peur');
    expect(original).toEqual({ ...english, altTitle: { filmId: 'Q20', title: 'The Wages of Fear' } });
    expect(typed).toContain(`${QUERY_PREFIX}The Wages of Fear`);
    expect(english.altTitle).toBeUndefined();
  });

  it('reads no title from the start of an alternate title or from a longer text', async () => {
    for (const text of ['Le Salaire', 'Le Salaire de la peur but shorter']) {
      const parsed = await parseAlone(text);
      expect(parsed.altTitle, text).toBeUndefined();
      expect(parsed.rest, text).toContain('Salaire');
    }
    expect((await parseAlone('like Le Salaire de la peur')).request.seed).toMatchObject({ filmId: 'Q20' });
  });

  it('reads a one-word alternate title, or one the rules read a request from, as typed', async () => {
    const alts = { grave: 'Q21', 'piccoli gangsters': 'Q22', 'summer of the 1980s': 'Q23', 'family plot': 'Q24', 'short cuts': 'Q25', 'not too dark': 'Q26', 'no westerns here': 'Q27' };
    const rows = Object.entries(alts).map(([key, id]): TitleRow => ({ id, kind: 'film', title: `Film ${id}`, sitelinks: 10, embedded: true, hidden: false, altKeys: [key] }));
    const plainNames = textNames(buildIndex(rows.map((r) => ({ ...r, altKeys: [] })), []));
    const altNames = textNames(buildIndex(rows, []));
    for (const text of Object.keys(alts)) {
      const read = await parseText(text, { embedder: cozy, names: altNames });
      expect(read.altTitle, text).toBeUndefined();
      expect(read, text).toEqual(await parseText(text, { embedder: cozy, names: plainNames }));
    }
  });
});

describe('the surname rule on typed requests', () => {
  const people = ['Stanley Kubrick', 'Quentin Tarantino', 'Christopher Nolan', 'Alfred Hitchcock', 'Akira Kurosawa', 'Yasujirō Ozu', 'Henry King', 'Robert Wise', 'Oliver Stone', 'Shane Black', 'David Lean'];
  const titles: TitleRow[] = people.flatMap((_, p) => [0, 1, 2].map((i) => ({ id: `Q${1000 + p * 10 + i}`, kind: 'film' as const, title: `Film ${p} ${i}`, sitelinks: 10, embedded: true, hidden: false })));
  const credits: CreditRow[] = titles.map((t, i) => ({ personId: `Q${500 + Math.floor(i / 3)}`, name: people[Math.floor(i / 3)]!, filmId: t.id, role: 'director' }));
  const names = textNames(buildIndex(titles, credits));
  const personOf = async (text: string) => (await parseText(text, { embedder: moodEmbedder('cozy'), names })).person?.name ?? null;

  it('reads a lower-case surname followed by a film noun', async () => {
    const cases: Array<[string, string]> = [
      ['kubrick films', 'Stanley Kubrick'],
      ['tarantino movies', 'Quentin Tarantino'],
      ['nolan film', 'Christopher Nolan'],
      ['a hitchcock movie', 'Alfred Hitchcock'],
      ["kurosawa's films", 'Akira Kurosawa'],
      ['kubrick pictures', 'Stanley Kubrick'],
    ];
    for (const [text, name] of cases) expect(await personOf(text), text).toBe(name);
  });

  it('reads an everyday word as a surname only after "by" or "from", in a full name or as the whole request', async () => {
    for (const text of ['a film about a king', 'something wise', 'king movies', 'a film about a stone', 'Black comedy', 'Stone cold thriller', 'King of the hill type film', 'Wise old mentor story']) {
      expect(await personOf(text), text).toBeNull();
    }
    expect(await personOf('by king')).toBe('Henry King');
    expect(await personOf('directed by king')).toBe('Henry King');
    expect(await personOf('a western from king')).toBe('Henry King');
    expect(await personOf('Henry King')).toBe('Henry King');
    expect(await personOf('Lean')).toBe('David Lean');
    expect(await personOf('Black')).toBe('Shane Black');
  });

  it('reads a surname alone, or a capitalised one that is no everyday word', async () => {
    expect(await personOf('Kubrick')).toBe('Stanley Kubrick');
    expect(await personOf('Ozu')).toBe('Yasujirō Ozu');
    expect(await personOf('kubrick')).toBe('Stanley Kubrick');
    expect(await personOf('Hitchcock thriller')).toBe('Alfred Hitchcock');
    expect(await personOf('a Kubrick film')).toBe('Stanley Kubrick');
    expect(await personOf('a tarantino western')).toBeNull();
  });
});

describe('recency words', () => {
  const film = (id: string, title: string): TitleRow => ({ id, kind: 'film', title, sitelinks: 50, hidden: false, embedded: true });
  const catalogue = textNames(buildIndex([film('Q1', '2001: A Space Odyssey'), film('Q2', 'Blade Runner 2049'), film('Q3', 'New York, New York'), film('Q4', 'Something New'), film('Q5', '2012'), film('Q6', 'Last Year at Marienbad'), film('Q7', 'The New Romantic'), film('Q8', 'The New Mutants'), film('Q9', 'The New World'), film('Q10', 'Death Race 2000')], []));
  const read = (text: string) => parseText(text, { embedder: moodEmbedder('cozy'), names: catalogue });
  const bound = async (text: string) => {
    const { request } = withReleaseBound(await read(text), '2026-12-23');
    return request.released ?? request.years ?? null;
  };
  const NEW = { from: '2024-12-23', to: '2026-12-23' };
  const year = (y: number) => ({ from: y, to: y });

  it.each(['new comedy', 'recent thrillers', 'the latest horror', 'brand new films', 'new scary movies', 'a new family movie', 'something new', 'Something New', 'anything new?', "what's new", 'whats new in horror'])('reads "%s" as new films', async (text) => {
    expect(await bound(text)).toEqual(NEW);
  });

  it.each([
    ...['new French comedy', 'a new, funny film', 'a new and scary film', 'recent Korean thriller', 'a new South Korean crime drama', 'new French-language films', 'a recent critically acclaimed drama'],
    ...['a new psychological thriller', 'new superhero comedy', 'new kids movie', 'a new vampire movie', 'the latest Nolan film', 'his latest film', 'how about a new comedy'],
  ])('reads "%s" as new films, over the word between', async (text) => {
    expect(await bound(text)).toEqual(NEW);
  });

  it.each([
    ...['a drama about a new French teacher', 'a film about a new romance', 'the new girl comedy', 'a new girl movie', 'a new kind of western', 'for her 2 new kids, a comedy', 'I am new, comedy please', 'no new French comedies'],
    ...['a New York comedy', 'a New York film', 'a New Zealand film', "a New Year's Eve comedy", 'French New Wave films', 'The New World', 'The New Mutants film', 'New Mutants movie', 'a documentary on recent history'],
  ])('reads no "new film" in "%s"', async (text) => {
    expect(await bound(text)).toBeNull();
  });

  it('leaves no comma or "and" behind the word it takes out', async () => {
    expect((await read('a new, funny film')).rest).toBe('a funny film');
    expect((await read('a new and scary film')).rest).toBe('a scary film');
    expect((await read('a new, French 80s comedy')).dropped).toEqual([{ phrase: 'new', reason: 'conflict', with: '80s' }]);
  });

  it('takes the word out of the embedded text: it is no topic and no meaning match', async () => {
    expect(await read('new comedy')).toMatchObject({ recency: 'new', rest: 'comedy' });
    expect((await read('something new and scary')).rest).toBe('something and scary');
    expect((await read("what's new horror")).rest).toBe('horror');
    expect((await read('something new scary')).rest).toBe('something scary');
    const r = await read('something new');
    expect(r).toMatchObject({ recency: 'new', rest: 'something' });
    expect(r.request).toEqual({});
    expect(r.semantic).toBeUndefined();
  });

  it.each([
    ['a comedy from 2025', 2025],
    ['this year', 2026],
    ["last year's thrillers", 2025],
    ['a film from 1920', 1920],
    ['a horror film from 2027', 2027],
    ['new films from 2025', 2025],
    ['a film like Blade Runner 2049 but from 2025', 2025],
  ])('reads "%s" as the year %i', async (text, y) => {
    expect(await bound(text)).toEqual(year(y));
    expect((await read(text)).dropped).toBeUndefined();
  });

  it.each([
    ...['like 1917', 'like 1984', 'like 2012', '2012', '2012 for tonight', '2001: A Space Odyssey', '2001: A Space Odyssey but shorter', 'Blade Runner 2049', 'Last Year at Marienbad', 'The New Romantic', 'like The New Romantic', 'like Something New'],
    ...['Iranian new wave', 'something new wave', 'set in New York', 'something New York', 'New York, New York', 'something newer', 'her 2 new kids', 'I am new here', 'no new films'],
    ...['a film from 1919', 'a film from 2028', 'a war film set in 1944', 'about the 2008 crisis', 'the last year of school'],
  ])('reads no release bound in "%s"', async (text) => {
    expect(await bound(text)).toBeNull();
  });

  it.each([
    ['from 2010 to 2015', 'from 2010 to 2015'],
    ['a comedy before 2010', 'before 2010'],
    ['a film from 2015 or later', 'from 2015 or later'],
    ['a drama since last year', 'since last year'],
    ['films up to 2000', 'up to 2000'],
    ['films through 2000', 'through 2000'],
    ['no films from 2025', 'no films from 2025'],
    ['nothing from this year', 'nothing from this year'],
    ['anything except 2025', 'except 2025'],
    ["I don't want new films from 2025", "don't want new films from 2025"],
  ])('leaves the range or the unwanted year in "%s" unread and says so', async (text, phrase) => {
    const r = await read(text);
    expect(r.recency).toBeUndefined();
    expect(r.request.years).toBeUndefined();
    expect(r.dropped).toEqual([{ phrase, reason: 'not_supported' }]);
  });

  it.each([
    ...["I don't want new movies", "I don't want anything new", 'avoid new films', 'anything but new films', 'not the latest films', 'something new to me'],
    ...['a film set during 1944', 'the war of 1944', 'for my son born in 2015', 'Death Race 2000 tonight'],
  ])('sets no bound the text does not ask for: "%s"', async (text) => {
    expect(await bound(text)).toBeNull();
  });

  it('still reads a wish next to such words', async () => {
    for (const text of ['why not a new comedy', 'something new to watch']) expect(await bound(text)).toEqual(NEW);
    for (const text of ['comedies 2012', 'the best films of 2012']) expect(await bound(text)).toEqual(year(2012));
  });

  it('keeps a decade and drops "new" or a year next to it', async () => {
    const r = await read('new 80s comedy');
    expect(r).toMatchObject({ rest: '80s comedy', request: { years: { from: 1980, to: 1989 } }, dropped: [{ phrase: 'new', reason: 'conflict', with: '80s' }] });
    expect(r.recency).toBeUndefined();
    expect(await bound('an 80s comedy from 1985')).toEqual({ from: 1980, to: 1989 });
  });
});
