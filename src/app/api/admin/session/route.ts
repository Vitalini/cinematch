import { handleLogin, handleLogout } from '../../../../server/admin/session.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = handleLogin;
export const DELETE = handleLogout;
