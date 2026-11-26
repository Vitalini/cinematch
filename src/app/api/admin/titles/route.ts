import { addTitleRoute, listTitlesRoute } from '../../../../server/admin/titles-api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = listTitlesRoute;
export const POST = addTitleRoute;
