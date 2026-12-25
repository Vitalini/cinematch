import { similar } from '../../../../../server/public/similar.ts';
import { publicRoute } from '../../../../../server/public/route.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const { POST, OPTIONS } = publicRoute('POST', similar);
