import { handleRecommend, route } from '../../../../server/api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route(handleRecommend);
