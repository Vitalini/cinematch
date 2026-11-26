import { z } from 'zod';
import { TITLE_KINDS } from '../../db/schema.ts';
import { adminRoute, json, parseOr400, readJson } from './http.ts';
import { overview } from './overview.ts';
import { deleteTitle, listQuery, listTitles, patchBody, patchTitle, titleDetail } from './titles.ts';

type TitleParams = { kind: string; id: string };
const titleKey = z.object({ kind: z.enum(TITLE_KINDS), id: z.string().regex(/^Q\d{1,12}$/) });

/** `GET /api/admin/overview`. */
export const overviewRoute = adminRoute(async ({ rt }) => json(await overview(rt)));

/** `GET /api/admin/titles?q=&kind=&hidden=&missingPlot=&missingAxes=&edited=&added=&sort=&page=`. */
export const listTitlesRoute = adminRoute(async ({ rt, req }) => {
  const params = Object.fromEntries(new URL(req.url).searchParams);
  return json(await listTitles(rt, parseOr400(listQuery, params)));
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
