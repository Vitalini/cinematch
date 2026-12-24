import { adminRoute, json, parseOr400, readJson } from './http.ts';
import { forgetAnswers } from '../runtime.ts';
import { exportMarks, importMarks, readMarks } from './marks-io.ts';
import { deleteProfile, listProfiles, profileKey, renameBody, renameProfile, resetMarks, useProfile } from './profiles.ts';

type ProfileParams = { id: string };
export const listProfilesRoute = adminRoute(async ({ rt }) => json({ profiles: await listProfiles(rt.db) }));
export const createProfileRoute = adminRoute(async ({ rt, req }) => json(await importMarks(rt.db, null, await readMarks(req)), 201));
export const renameProfileRoute = adminRoute<ProfileParams>(async ({ rt, req, params }) => {
  const { id } = parseOr400(profileKey, params);
  return json({ profile: await renameProfile(rt.db, id, await readJson(req, renameBody)) });
});
export const deleteProfileRoute = adminRoute<ProfileParams>(async ({ rt, params }) => {
  const { id } = parseOr400(profileKey, params);
  const deleted = await deleteProfile(rt.db, id);
  forgetAnswers(rt, id);
  return json(deleted);
});
export const exportMarksRoute = adminRoute<ProfileParams>(async ({ rt, params }) => {
  const { id } = parseOr400(profileKey, params);
  return json(await exportMarks(rt.db, id), 200, { 'content-disposition': `attachment; filename="cinematch-profile-${id}.json"` });
});
export const importMarksRoute = adminRoute<ProfileParams>(async ({ rt, req, params }) => {
  const { id } = parseOr400(profileKey, params);
  return json(await importMarks(rt.db, id, await readMarks(req)));
});
export const resetMarksRoute = adminRoute<ProfileParams>(async ({ rt, params }) => {
  const { id } = parseOr400(profileKey, params);
  const reset = await resetMarks(rt.db, id);
  forgetAnswers(rt, id);
  return json(reset);
});
export const useProfileRoute = adminRoute<ProfileParams>(async ({ rt, params }) => {
  const { id } = parseOr400(profileKey, params);
  return json({ profileId: id }, 200, { 'set-cookie': await useProfile(rt.db, id, rt.cookieSecret) });
});
