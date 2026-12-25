import { publicRoute } from '../../../../../../server/public/route.ts';
import { handlePublicSearch } from '../../../../../../server/public/search.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = publicRoute('search', handlePublicSearch);
