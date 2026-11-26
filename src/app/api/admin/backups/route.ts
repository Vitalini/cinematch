import { createBackupRoute, listBackupsRoute } from '../../../../server/admin/jobs-api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = listBackupsRoute;
export const POST = createBackupRoute;
