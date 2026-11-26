import { listJobsRoute, startJobRoute } from '../../../../server/admin/jobs-api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = listJobsRoute;
export const POST = startJobRoute;
