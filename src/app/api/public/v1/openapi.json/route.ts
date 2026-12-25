import { openapi } from '../../../../../server/public/openapi.ts';
import { publicRoute } from '../../../../../server/public/route.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const { GET, OPTIONS } = publicRoute('GET', openapi);
