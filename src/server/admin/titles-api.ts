import { z } from 'zod';
import { TITLE_KINDS } from '../../db/schema.ts';
import { addBody, addTitle, lookup, lookupQuery, previewQuery, previewTitle } from './add-title.ts';
import { adminRoute, json, parseOr400, readJson } from './http.ts';
import { ensureJobKinds } from './jobs-api.ts';
import { overview } from './overview.ts';
import { deleteTitle, listQuery, listTitles, patchBody, patchTitle, titleDetail } from './titles.ts';

type TitleParams = { kind: string; id: string };
const titleKey = z.object({ kind: z.enum(TITLE_KINDS), id: z.string().regex(/^Q\d{1,12}$/) });

/** `GET /api/admin/overview`. */
export const overviewRoute = adminRoute(async ({ rt }) => json(await overview(rt)));

/** `GET /api/admin/titles?q=&kind=&hidden=&missingPlot=&missingAxes=&edited=&added=&sort=&page=`. */
export const listTitlesRoute = adminRoute(async ({ rt, req }) => {
  return json(await listTitles(rt, parseOr400(listQuery, searchParams(req))));
});

export const titleDetailRoute = adminRoute<TitleParams>(async ({ rt, params }) => {
  const { kind, id } = parseOr400(titleKey, params);
  return json(await titleDetail(rt.db, kind, id));
});

export const patchTitleRoute = adminRoute<TitleParams>(async ({ rt, req, params }) => {
  const { kind, id } = parseOr400(titleKey, params);
  return json(await patchTitle(rt, kind, id, await readJson(req, patchBody)));
});

export const deleteTitleRoute = adminRoute<TitleParams>(async ({ rt, params }) => {
  const { kind, id } = parseOr400(titleKey, params);
  return json(await deleteTitle(rt, kind, id));
});

const searchParams = (req: Request) => Object.fromEntries(new URL(req.url).searchParams);

/** `GET /api/admin/titles/lookup?q=` (name search), `?qid=` or `?url=` (an English Wikipedia URL). */
export const lookupRoute = adminRoute(async ({ req }) => json(await lookup(parseOr400(lookupQuery, searchParams(req)))));

/** `GET /api/admin/titles/preview?qid=`: the facts adding would store, with warnings. */
export const previewRoute = adminRoute(async ({ rt, req }) => json(await previewTitle(rt, parseOr400(previewQuery, searchParams(req)).qid)));

/** `POST /api/admin/titles` `{ qid, input }`: starts the `add-title` job, 202 with the job. */
export const addTitleRoute = adminRoute(async ({ rt, req }) => {
  ensureJobKinds();
  return json({ job: await addTitle(rt, await readJson(req, addBody)) }, 202);
});
