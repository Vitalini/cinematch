import { deleteProfileRoute, renameProfileRoute } from '../../../../../server/admin/profiles-api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = renameProfileRoute;
export const DELETE = deleteProfileRoute;
