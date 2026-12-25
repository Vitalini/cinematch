import { search } from '../../../../../../server/public/search.ts';
import { publicRoute } from '../../../../../../server/public/route.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const { GET, OPTIONS } = publicRoute('GET', search);
