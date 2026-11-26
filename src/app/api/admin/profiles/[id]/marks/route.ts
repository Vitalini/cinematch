import { exportMarksRoute, importMarksRoute, resetMarksRoute } from '../../../../../../server/admin/profiles-api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = exportMarksRoute;
export const POST = importMarksRoute;
export const DELETE = resetMarksRoute;
