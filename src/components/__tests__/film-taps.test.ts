import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { t } from '../../i18n/index.ts';
import { newProfile, profileIdOf } from '../../server/__tests__/profiles.ts';
import { handleReactionDelete, handleReactionPost } from '../../server/api.ts';
import { createPgSource } from '../../server/candidates.ts';
import { titleStates } from '../../server/reactions.ts';
import { createRuntime, type Runtime } from '../../server/runtime.ts';
import type * as ApiClient from '../api-client.ts';
import { filmTaps, marksOf, NO_MARKS, type FilmMarks } from '../film-taps.ts';
import type * as Visitor from '../visitor.ts';
import type { CardMessage } from '../InlineMessage.tsx';
import { createSaveQueue } from '../save-queue.ts';

/** The network between the taps and the real handlers: `lose` drops the next request, or only its answer. */
const net = vi.hoisted(() => ({ lose: [] as Array<'request' | 'answer' | null>, send: null as unknown as (method: string, body: object) => Promise<unknown> }));
vi.mock('../api-client.ts', async (original) => ({
  ...(await original<typeof ApiClient>()),
  api: async (_path: string, { method, body }: { method: string; body: object }) => {
    const lost = net.lose.shift();
    if (lost === 'request') throw new Error('offline');
    const answer = await net.send(method, body);
    if (lost === 'answer') throw new Error('offline');
    return answer;
  },
}));
// The summary goes to the page of the browser, which a test has not.
vi.mock('../visitor.ts', async (original) => ({ ...(await original<typeof Visitor>()), rememberSummary: () => {} }));

let h: DbHandle;
let rt: Runtime;
beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: () => Promise.reject(new Error('no request here reads text')) });
}, 60_000);
afterAll(() => h.close());
beforeEach(() => void (net.lose = []));

const FILM = { id: byTitle('Primer'), title: 'Primer' };
const LOVED = { rating: { kind: 'love', rating: null }, onList: false } as const;
const OK = { rating: { kind: 'seen', rating: null }, onList: false } as const;

/** One screen with one film, and the marks the server holds. */
async function screen() {
  const cookie = await newProfile(rt);
  net.send = async (method, body) => {
    const request = new Request('http://localhost/api/v1/reactions', { method, headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
    const res = await (method === 'POST' ? handleReactionPost : handleReactionDelete)(rt, request);
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  };
  let shown: FilmMarks | undefined;
  const said: CardMessage[] = [];
  const queue = createSaveQueue<FilmMarks>((_, v) => (shown = v));
  const taps = filmTaps({ queue, standing: new Map() }, (_, initial) => shown ?? initial, { say: (m) => said.push(m) });
  return {
    said,
    last: () => said.at(-1)!,
    tap: (mark: Parameters<typeof taps.mark>[1], text = 'saved') => taps.mark(FILM, mark, { text }),
    /** What the film shows; the server must hold the same. */
    marks: async () => {
      await queue.settled();
      expect(shown ?? NO_MARKS).toEqual(marksOf((await titleStates(h.db, profileIdOf(cookie), [FILM.id])).get(FILM.id)!));
      return shown ?? NO_MARKS;
    },
    /** Another screen changes the film. */
    elsewhere: (method: string, body: object) => net.send(method, { filmId: FILM.id, ...body }),
  };
}

describe('the taps on a film', () => {
  it('a rating sent again after its answer was lost is one rating, and Undo leaves none', async () => {
    const s = await screen();
    net.lose = ['answer'];
    await s.tap({ kind: 'love' });
    expect(s.last()).toMatchObject({ tone: 'error' });
    s.last().onRetry!();
    expect(await s.marks()).toEqual(LOVED);
    s.last().onUndo!();
    expect(await s.marks()).toEqual(NO_MARKS);
  });

  it('a "Seen it" sent again after its answer was lost says so, with an Undo', async () => {
    const s = await screen();
    net.lose = ['answer'];
    await s.tap({ kind: 'watched' });
    s.last().onRetry!();
    expect(await s.marks()).toMatchObject({ rating: { kind: 'watched' } });
    expect(s.last()).toMatchObject({ text: 'saved', onUndo: expect.any(Function) });
  });

  it('a tap that clears a rating that was not saved leaves the older rating', async () => {
    const s = await screen();
    await s.tap({ kind: 'seen' });
    net.lose = ['request'];
    await Promise.all([s.tap({ kind: 'love' }), s.tap({ list: 'history' })]);
    expect(await s.marks()).toEqual(OK);
  });

  it('Undo shows the rating that was saved before, not the one that failed', async () => {
    const s = await screen();
    await s.tap({ kind: 'seen' });
    net.lose = ['request'];
    await Promise.all([s.tap({ kind: 'love' }), s.tap({ kind: 'dislike' })]);
    s.last().onUndo!();
    expect(await s.marks()).toEqual(OK);
  });

  it('a list mark set while a rating is on its way comes after it, and Undo of a cleared rating keeps it', async () => {
    const s = await screen();
    await Promise.all([s.tap({ kind: 'love' }), s.tap({ kind: 'watchlist' })]);
    const both = { ...LOVED, onList: true };
    expect(await s.marks()).toEqual(both);
    await s.tap({ list: 'history' });
    expect(await s.marks()).toEqual({ ...NO_MARKS, onList: true });
    s.last().onUndo!();
    expect(await s.marks()).toEqual(both);
  });

  it('a tap made while an Undo is on its way has an Undo that works, and the first Undo works once', async () => {
    const s = await screen();
    await s.tap({ kind: 'seen' });
    const { onUndo } = s.last();
    onUndo!();
    onUndo!();
    await s.tap({ kind: 'love' });
    expect(await s.marks()).toEqual(LOVED);
    onUndo!();
    expect(await s.marks()).toEqual(LOVED);
    s.last().onUndo!();
    expect(await s.marks()).toEqual(NO_MARKS);
  });

  it('the Undo of a rating takes back that rating, also when the film was put on the list since', async () => {
    const s = await screen();
    await Promise.all([s.tap({ kind: 'love' }, 'loved'), s.tap({ kind: 'watchlist' })]);
    const undo = s.said.find((m) => m.text === 'loved')!.onUndo!;
    undo();
    expect(await s.marks()).toEqual({ ...NO_MARKS, onList: true });
    undo();
    expect(await s.marks()).toEqual({ ...NO_MARKS, onList: true });
  });

  it('Undo of a rating over "Seen it" offers the Undo of the "Seen it"', async () => {
    const s = await screen();
    await s.tap({ kind: 'watched' }, 'seen');
    await s.tap({ kind: 'love' });
    s.last().onUndo!();
    expect(await s.marks()).toMatchObject({ rating: { kind: 'watched' } });
    expect(s.last()).toMatchObject({ text: 'seen' });
    s.last().onUndo!();
    expect(await s.marks()).toEqual(NO_MARKS);
    expect(s.last()).toMatchObject({ text: t.actions.undoneOnly });
  });

  it('shows the marks that the server has, also those made on another screen', async () => {
    const s = await screen();
    await s.elsewhere('POST', { kind: 'love' });
    await s.tap({ kind: 'watchlist' });
    expect(await s.marks()).toEqual({ ...LOVED, onList: true });
    await s.elsewhere('DELETE', { list: 'watchlist' });
    const before = s.said.length;
    await s.tap({ kind: 'watched' });
    expect(await s.marks()).toEqual(LOVED);
    expect(s.said).toHaveLength(before);
  });
});
