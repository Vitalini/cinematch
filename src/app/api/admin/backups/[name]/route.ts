import { deleteBackupRoute, downloadBackupRoute } from '../../../../../server/admin/jobs-api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = downloadBackupRoute;
export const DELETE = deleteBackupRoute;
