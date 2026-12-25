import { recommend } from '../../../../../server/public/recommend.ts';
import { publicRoute } from '../../../../../server/public/route.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const { POST, OPTIONS } = publicRoute('POST', recommend);
