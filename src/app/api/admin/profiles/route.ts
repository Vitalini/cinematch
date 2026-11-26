import { createProfileRoute, listProfilesRoute } from '../../../../server/admin/profiles-api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = listProfilesRoute;
export const POST = createProfileRoute;
