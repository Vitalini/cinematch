import { deleteTitleRoute, patchTitleRoute, titleDetailRoute } from '../../../../../../server/admin/titles-api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = titleDetailRoute;
export const PATCH = patchTitleRoute;
export const DELETE = deleteTitleRoute;
