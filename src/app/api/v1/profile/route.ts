import { handleProfile, handleProfileDelete, handleProfilePatch, route } from '../../../../server/api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(handleProfile);
export const PATCH = route(handleProfilePatch);
export const DELETE = route(handleProfileDelete);
