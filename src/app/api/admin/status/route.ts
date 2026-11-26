import { handleStatus } from '../../../../server/admin/session.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = handleStatus;
