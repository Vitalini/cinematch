import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { film, profile, profileTaste, reaction, recommendationLog, tvSeries, tvSeriesWatch } from '../../../db/schema.ts';
import { getRuntime, tapKey, type Runtime } from '../../runtime.ts';
import { COOKIE_NAME, readCookie, verifyProfileId } from '../../session.ts';
import { t } from '../../../i18n/index.ts';
import { setAccessConfig } from '../http.ts';
import { PEER_HEADER, peerStamp } from '../peer.ts';
import { deleteProfile, listProfiles, renameProfile, resetMarks } from '../profiles.ts';
import * as routes from '../profiles-api.ts';

vi.mock('../../runtime.ts', async (original) => ({ ...await original<typeof import('../../runtime.ts')>(), getRuntime: vi.fn() }));
const SECRET = 'test-secret-test-secret-test-secret';
const answered: Runtime['answered'] = new Map();
const taps: Runtime['taps'] = new Map();
let h: DbHandle;
let id: string;
beforeAll(async () => {
  h = await openDb('memory:');
  await h.db.insert(film).values([{ id: 'Q1', title: 'One' }, { id: 'Q2', title: 'Two' }]);
  await h.db.insert(tvSeries).values({ id: 'Q3', title: 'Series' });
  vi.mocked(getRuntime).mockResolvedValue({ db: h.db, cookieSecret: SECRET, answered, taps } as unknown as Runtime);
});
afterAll(async () => { setAccessConfig(null); await h.close(); });
beforeEach(async () => {
  await h.db.delete(recommendationLog);
  await h.db.delete(profile);
  id = (await h.db.insert(profile).values({ label: 'Original' }).returning())[0]!.id;
  setAccessConfig({ token: null, local: true, secret: SECRET });
});

async function seed() {
  await h.db.insert(reaction).values([
    { profileId: id, filmId: 'Q1', kind: 'seen', rating: 4, createdAt: new Date('2020-01-01') },
    { profileId: id, filmId: 'Q1', kind: 'watchlist', createdAt: new Date('2021-01-01') },
    { profileId: id, filmId: 'Q2', kind: 'love' },
  ]);
  await h.db.insert(tvSeriesWatch).values({ profileId: id, seriesId: 'Q3', rating: 8 });
  await h.db.insert(profileTaste).values({ profileId: id, nRated: 1 });
  await h.db.insert(recommendationLog).values({ profileId: id, request: {}, engineVersion: 'test', weights: {}, filmIds: [] });
}
const request = (method: string, body?: unknown, headers: Record<string, string> = {}) => new Request('http://localhost:4310/api/admin/profiles', {
  method, headers: { host: 'localhost:4310', [PEER_HEADER]: peerStamp('127.0.0.1'), origin: 'http://localhost:4310', 'content-type': 'application/json', ...headers },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const ctx = () => ({ params: Promise.resolve({ id }) });
const emptyCtx = () => ({ params: Promise.resolve({}) });
const guardedRoutes = () => [
  (req: Request) => routes.listProfilesRoute(req, emptyCtx()),
  (req: Request) => routes.createProfileRoute(req, emptyCtx()),
  ...[routes.renameProfileRoute, routes.deleteProfileRoute, routes.exportMarksRoute, routes.importMarksRoute, routes.resetMarksRoute, routes.useProfileRoute]
    .map((route) => (req: Request) => route(req, ctx())),
];

describe('admin profiles', () => {
  it('counts latest film marks, rated films and series marks, including an empty profile', async () => {
    await seed();
    await h.db.insert(profile).values({});
    const rows = await listProfiles(h.db);
    expect(rows.find((p) => p.id === id)).toMatchObject({ label: 'Original', filmMarks: 2, ratings: 2, seriesMarks: 1 });
    expect(rows.find((p) => p.id !== id)).toMatchObject({ label: null, filmMarks: 0, ratings: 0, seriesMarks: 0 });
    expect(rows[0]!.createdAt).toMatch(/Z$/);
    expect(rows[0]!.lastSeenAt).toMatch(/Z$/);
  });

  it('shows an age band from the year of birth, and never the year', async () => {
    const years = [2016, 2012, 2008, 2007, null];
    const ids = await Promise.all(years.map(async (birthYear) => (await h.db.insert(profile).values({ birthYear }).returning())[0]!.id));
    const rows = await listProfiles(h.db, 2026);
    const bands = ids.map((pid) => rows.find((r) => r.id === pid)!.ageBand);
    expect(bands).toEqual(['under_13', 'teen', 'teen', 'adult', null]);
    expect(bands.map((b) => (b ? t.admin.profiles.ageBands[b] : t.admin.profiles.noAge))).toEqual(['Under 13', '13–17', '13–17', 'Adult', '—']);
    for (const row of rows) expect(row).not.toHaveProperty('birthYear');
    expect(await renameProfile(h.db, ids[0]!, { label: 'Kid' })).not.toHaveProperty('birthYear');
    expect(JSON.stringify(await (await routes.listProfilesRoute(request('GET'), emptyCtx())).json())).not.toMatch(/birth|[:"](2016|2012|2008|2007)\b/);
  });

  it('shows only whether the "About you" answers are filled', async () => {
    const answers = { watchWith: ['partner' as const], lovedGenres: ['comedy' as const], neverGenres: ['horror' as const], eras: ['1990s_2000s' as const], intensity: 'gentle' as const };
    await h.db.update(profile).set({ about: answers }).where(eq(profile.id, id));
    const empty = (await h.db.insert(profile).values({}).returning())[0]!.id;
    const rows = await listProfiles(h.db);
    expect(rows.find((r) => r.id === id)).toMatchObject({ aboutFilled: true });
    expect(rows.find((r) => r.id === empty)).toMatchObject({ aboutFilled: false });
    for (const row of rows) expect(row).not.toHaveProperty('about');
    expect(JSON.stringify(await (await routes.listProfilesRoute(request('GET'), emptyCtx())).json())).not.toMatch(/partner|comedy|horror|1990s|gentle/);
  });

  it('trims a rename, accepts 60 characters and refuses blank or 61 characters', async () => {
    expect(await renameProfile(h.db, id, { label: '  New name  ' })).toMatchObject({ label: 'New name' });
    await renameProfile(h.db, id, { label: 'x'.repeat(60) });
    for (const label of ['', '   ', 'x'.repeat(61)]) await expect(renameProfile(h.db, id, { label })).rejects.toMatchObject({ status: 400, code: 'invalid_request' });
  });

  it('resets all marks, taste and the request log but keeps the profile', async () => {
    await seed();
    await h.db.update(profile).set({ birthYear: 2016, about: { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: 'gentle' } }).where(eq(profile.id, id));
    expect(await resetMarks(h.db, id)).toEqual({ reset: true });
    expect(await h.db.select().from(profile)).toMatchObject([{ id, birthYear: null, about: null }]);
    expect(await h.db.select().from(reaction)).toHaveLength(0);
    expect(await h.db.select().from(tvSeriesWatch)).toHaveLength(0);
    expect(await h.db.select().from(profileTaste)).toHaveLength(0);
    expect(await h.db.select().from(recommendationLog)).toHaveLength(0);
  });

  it('deletes the profile, marks, taste and request log without changing another profile', async () => {
    await seed();
    const other = (await h.db.insert(profile).values({}).returning())[0]!;
    await h.db.insert(recommendationLog).values({ profileId: other.id, request: {}, engineVersion: 'test', weights: {}, filmIds: [] });
    expect(await deleteProfile(h.db, id)).toEqual({ deleted: true });
    expect(await h.db.select().from(profile).where(eq(profile.id, id))).toHaveLength(0);
    expect(await h.db.select().from(reaction)).toHaveLength(0);
    expect(await h.db.select().from(tvSeriesWatch)).toHaveLength(0);
    expect(await h.db.select().from(profileTaste)).toHaveLength(0);
    expect(await h.db.select().from(recommendationLog)).toMatchObject([{ profileId: other.id }]);
  });

  it('sets a signed device cookie for an existing profile', async () => {
    const res = await routes.useProfileRoute(request('POST', {}), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profileId: id });
    const cookie = res.headers.get('set-cookie');
    expect(verifyProfileId(readCookie(cookie, COOKIE_NAME), SECRET)).toBe(id);
    expect(cookie).toContain('HttpOnly; SameSite=Lax');
  });

  it('returns structured 400 and 404 errors for invalid or absent profile ids', async () => {
    const invalid = await routes.renameProfileRoute(request('PATCH', { label: 'Name' }), { params: Promise.resolve({ id: 'bad' }) });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: 'invalid_request' } });
    await deleteProfile(h.db, id);
    for (const route of [routes.renameProfileRoute, routes.deleteProfileRoute, routes.resetMarksRoute, routes.exportMarksRoute, routes.useProfileRoute]) {
      const res = await route(request('PATCH', { label: 'Name' }), ctx());
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code: 'not_found' } });
    }
  });

  it('guards every route when admin is off or token authentication is missing', async () => {
    for (const route of guardedRoutes()) {
      const off = await route(request('POST', {}, { [PEER_HEADER]: peerStamp('10.0.0.1') }));
      expect(off.status).toBe(404);
    }
    setAccessConfig({ token: 'admin-token-long-enough-for-tests', local: false, secret: SECRET });
    for (const route of guardedRoutes()) expect((await route(request('POST', {}))).status).toBe(401);
  });

  it('guards cross-origin and non-JSON mutations', async () => {
    for (const route of guardedRoutes()) {
      expect((await route(request('POST', {}, { origin: 'https://evil.example' }))).status).toBe(403);
      expect((await route(request('POST', {}, { 'content-type': 'text/plain' }))).status).toBe(415);
    }
  });

  it('lists, renames, exports, imports into a new profile and resets through the routes', async () => {
    await seed();
    expect((await (await routes.listProfilesRoute(request('GET'), emptyCtx())).json()).profiles).toHaveLength(1);
    expect((await routes.renameProfileRoute(request('PATCH', { label: 'Renamed' }), ctx())).status).toBe(200);
    const download = await routes.exportMarksRoute(request('GET'), ctx());
    expect(download.headers.get('content-disposition')).toContain(`cinematch-profile-${id}.json`);
    const file = await download.json();
    const created = await routes.createProfileRoute(request('POST', file), emptyCtx());
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ imported: 4, unknown: 0 });
    for (const [requestId, profileId] of [['mine', id], ['other', 'someone else']] as const) answered.set(requestId, { profileId, request: {}, today: '2026-12-24', filmIds: [] } as never);
    for (const profileId of [id, 'someone else']) taps.set(tapKey(profileId, 'tap'), { filmId: 'Q1', added: 1, removed: [] });
    expect((await routes.resetMarksRoute(request('DELETE', {}), ctx())).status).toBe(200);
    expect([...answered.keys()]).toEqual(['other']);
    expect([...taps.keys()]).toEqual([tapKey('someone else', 'tap')]);
    expect(await (await routes.importMarksRoute(request('POST', file), ctx())).json()).toMatchObject({ profileId: id, imported: 4 });
  });
});
