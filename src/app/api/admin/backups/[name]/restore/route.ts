import { restoreBackupRoute } from '../../../../../../server/admin/jobs-api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = restoreBackupRoute;
